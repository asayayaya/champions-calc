// Real Doubles sets from tournament open team sheets (Limitless, play.limitlesstcg.com public API).
//
// Rules (SPEC.md):
//   - tournaments of the current regulation with at least 32 players in the last 30 days;
//     every player's team counts, not just the top cut
//   - same item + ability + 4 moves (any order) = the same set; nature = its most common one
//   - up to 3 sets per Pokémon (each used by at least 2 teams)
//   - team sheets have no Stat Points: the most common in-game ranked spread that suits the set's
//     nature (raises a stat the spread invests in), else the most common Smogon ladder spread with
//     the same nature, is used, marked as an estimate
//   - until the current regulation has 100 teams, the previous regulation's sets are used (labelled)
//
// Limitless doesn't tag every tournament with its regulation (many current ones say "CUSTOM"), so a
// tournament counts as the current regulation if its format says so, or its name says so, or (when
// neither says anything) at least 10% of its teams use something only legal since this regulation.

import fs from 'node:fs';
import path from 'node:path';
import {fetchSmogon, parseSpread} from './usage.mjs';
import {natureFits} from './battledata.mjs';

const API = 'https://play.limitlesstcg.com/api';
const MIN_PLAYERS = 32;
const WINDOW_DAYS = 30;
const MIN_TEAMS_CURRENT = 100;
const MIN_SET_TEAMS = 2;
const SETS_PER_POKEMON = 3;
const MAX_TOURNAMENTS = 80;
const MAX_PREVIOUS_TEAMS = 1500;
const NEW_CONTENT_SHARE = 0.1;
const CACHE_AFTER_DAYS = 3; // standings of tournaments older than this don't change any more

const sleep = ms => new Promise(r => setTimeout(r, ms));
const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

async function getJson(url) {
  await sleep(700); // be gentle with a free API
  const res = await fetch(url, {headers: {'User-Agent': 'champions-calc (personal damage calculator; daily)'}});
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

async function listTournaments(since) {
  const all = [];
  for (let page = 1; page <= 10; page++) {
    const batch = await getJson(`${API}/tournaments?game=VGC&limit=100&page=${page}`);
    all.push(...batch);
    if (!batch.length || Date.parse(batch[batch.length - 1].date) < since) break;
  }
  return all.filter(t => Date.parse(t.date) >= since && t.players >= MIN_PLAYERS);
}

/** {teams, fetched}: fetched is false when it came from the cache (no request made). */
async function standings(t, cacheDir) {
  const file = path.join(cacheDir, `${t.id}.json`);
  if (fs.existsSync(file)) return {teams: JSON.parse(fs.readFileSync(file, 'utf8')), fetched: false};
  const data = await getJson(`${API}/tournaments/${t.id}/standings`);
  const teams = data.map(p => p.decklist).filter(d => Array.isArray(d) && d.length);
  if (Date.now() - Date.parse(t.date) > CACHE_AFTER_DAYS * 86400000) {
    fs.mkdirSync(cacheDir, {recursive: true});
    fs.writeFileSync(file, JSON.stringify(teams));
  }
  return {teams, fetched: true};
}

// Names that say the tournament isn't Pokémon Champions: Scarlet/Violet events, or an SV-style
// "Regulation I" (one letter; Champions regulations are like "M-D").
const NOT_CHAMPIONS = /\b(SV|S\/V|Scarlet|Violet)\b|\bReg(?:ulation)?\.?\s*[A-Z]\b(?!\s*-)/i;

/** 'current' | 'previous' | 'other' | null (unknown) from the tournament's format tag and name. */
function regulationFromLabels(t, current, previous, since) {
  const tagged = /^[A-Z]-[A-Z]$/.test(t.format || '') ? t.format : null;
  // Regulations named in the title, in the current series and the previous one's (they differ when
  // a new series starts: M-D -> N-A).
  const allSeries = [...new Set([current, previous].filter(Boolean).map(r => r.split('-')[0]))];
  const mentioned = allSeries.flatMap(series =>
    [...String(t.name).matchAll(new RegExp(`\\b${series}\\s*-?\\s*([A-Z])\\b`, 'gi'))]
      .map(m => `${series}-${m[1].toUpperCase()}`));
  // The name wins over the tag: Limitless has no tag for a brand-new regulation yet, so organisers
  // pick the previous one (Reg M-D events tagged "M-C"). A previous-regulation tag on an event after
  // the change, whose name doesn't say so, is treated as unknown (decided by the teams' content).
  if (mentioned.includes(current)) return 'current';
  if (tagged === previous && Date.parse(t.date) >= since && !mentioned.includes(previous)) return null;
  if (tagged) return tagged === current ? 'current' : tagged === previous ? 'previous' : 'other';
  if (previous && mentioned.includes(previous)) return 'previous';
  if (mentioned.length) return 'other';
  if (NOT_CHAMPIONS.test(String(t.name))) return 'other';
  return null;
}

function makeResolver(ourDex) {
  const byId = kind => Object.fromEntries(Object.keys(ourDex[kind]).map(n => [toID(n), n]));
  const species = {...byId('species'), ...byId('formes')};
  const items = byId('items');
  const moves = byId('moves');
  const abilities = byId('abilities');
  return {
    species: n => species[toID(n)] || null,
    item: n => (n ? items[toID(n)] || null : ''),
    move: n => moves[toID(n)] || null,
    ability: n => abilities[toID(n)] || null,
  };
}

/** One team-sheet Pokémon -> {battle forme, set} in our naming, or null if it isn't legal now. */
function normalize(mon, resolve, ourDex) {
  const name = resolve.species(mon.name || mon.id);
  if (!name) return null;
  const base = ourDex.formes[name] ? ourDex.formes[name].base : name;
  const species = ourDex.species[base];
  if (!species || !species.formats.includes('Doubles')) return null;
  const item = resolve.item(mon.item);
  if (item === null || (item && !ourDex.items[item]?.formats.includes('Doubles'))) return null;
  const moves = (mon.attacks || []).map(resolve.move);
  if (!moves.length || moves.some(m => !m || !species.moves.includes(m))) return null;
  const mega = item && ourDex.items[item].megaStone?.[base];
  const forme = mega && ourDex.formes[mega] ? mega : base;
  const ability = resolve.ability(mon.ability) || '';
  return {forme, item, ability, nature: mon.nature || '', moves};
}

function hasNewContent(team, newContent, resolve) {
  return team.some(mon => {
    const s = resolve.species(mon.name || mon.id);
    const base = s && (newContent.formes[s] || s);
    return (base && newContent.species.has(base)) || (mon.item && newContent.items.has(resolve.item(mon.item)));
  });
}

function aggregate(teams, resolve, ourDex) {
  const byForme = {};
  for (const team of teams) {
    for (const mon of team) {
      const n = normalize(mon, resolve, ourDex);
      if (!n) continue;
      const entry = byForme[n.forme] ||= {count: 0, sets: {}};
      entry.count++;
      const key = [n.item, n.ability, [...n.moves].sort().join('/')].join('|');
      const set = entry.sets[key] ||= {count: 0, natures: {}, item: n.item, ability: n.ability, moves: n.moves};
      set.count++;
      if (n.nature) set.natures[n.nature] = (set.natures[n.nature] || 0) + 1;
    }
  }
  return byForme;
}

/** 'atk' / 'spa' when a set only has physical / only special attacks, else null. */
function attackSide(moves, ourDex) {
  const cats = new Set(moves.map(m => ourDex.moves[m]?.category).filter(c => c && c !== 'Status'));
  return cats.size === 1 ? (cats.has('Physical') ? 'atk' : 'spa') : null;
}

/**
 * SPs for a set from its nature: the most common in-game spread that suits it (points in the stat
 * the nature raises, none in the one it lowers, and the set's attacking stat over the other one),
 * else the most common Smogon spread with that exact nature (this regulation's ladder, then last
 * regulation's). In-game lists are per species, so a Mega forme reads its species' list.
 */
function estimateSpread(forme, nature, moves, smogonSources, inGame, ourDex, natures) {
  const lists = inGame?.pokemon[forme] || inGame?.pokemon[ourDex.formes[forme]?.base];
  const n = natures[nature];
  const side = attackSide(moves, ourDex);
  const other = side === 'atk' ? 'spa' : 'atk';
  if (lists && n) {
    const match = lists.spreadData.find(({sps}) => natureFits(n, sps) && (!side || sps[side] >= sps[other]));
    if (match) return {sps: match.sps, from: inGame.regulation, source: 'in-game'};
  }
  for (const source of smogonSources) {
    const rows = source.data?.pokemon?.[forme]?.spreads;
    if (!rows) continue;
    const match = rows.map(([s]) => parseSpread(s)).find(p => p && p.nature === nature);
    if (match) return {sps: match.sps, from: source.regulation, source: 'smogon'};
  }
  return null;
}

export async function buildRealSets({sim, ourDex, prevDex, info, cacheDir, battleData = null}) {
  const resolve = makeResolver(ourDex);
  const since = Math.max(Date.now() - WINDOW_DAYS * 86400000, 0);
  const regSince = Date.parse(info.since);
  const tournaments = (await listTournaments(since)).sort((a, b) => Date.parse(b.date) - Date.parse(a.date));

  // What became legal with this regulation (for tournaments that don't say which one they use).
  const newContent = {species: new Set(), items: new Set(), formes: {}};
  if (prevDex) {
    for (const [n, s] of Object.entries(ourDex.species)) {
      if (s.formats.includes('Doubles') && !prevDex.species[n]?.formats.includes('Doubles')) newContent.species.add(n);
    }
    for (const n of Object.keys(ourDex.items)) if (!prevDex.items[n]) newContent.items.add(n);
    for (const [n, f] of Object.entries(ourDex.formes)) newContent.formes[n] = f.base;
  }

  const buckets = {current: {tournaments: [], teams: []}, previous: {tournaments: [], teams: []}};
  let fetched = 0; // network requests only: cached standings are free, so they always count
  for (const t of tournaments) {
    let reg = regulationFromLabels(t, info.regulation, info.previous, regSince);
    if (reg === 'other') continue;
    if (reg === null && Date.parse(t.date) < regSince) reg = 'previous';
    // The previous regulation is only a fallback: stop collecting it once either bucket is big enough.
    if (reg === 'previous' && (buckets.current.teams.length >= MIN_TEAMS_CURRENT * 3 ||
      buckets.previous.teams.length >= MAX_PREVIOUS_TEAMS)) continue;
    let teams;
    try {
      const cached = fs.existsSync(path.join(cacheDir, `${t.id}.json`));
      if (!cached && fetched >= MAX_TOURNAMENTS) continue;
      const result = await standings(t, cacheDir);
      teams = result.teams;
      if (result.fetched) fetched++;
    } catch (err) {
      console.warn(`  skipped ${t.name}: ${err.message}`);
      continue;
    }
    if (reg === null) {
      if (!newContent.species.size && !newContent.items.size) continue;
      const share = teams.filter(team => hasNewContent(team, newContent, resolve)).length / (teams.length || 1);
      reg = share >= NEW_CONTENT_SHARE ? 'current' : 'previous';
    }
    if (reg === 'previous' && !info.previous) continue;
    buckets[reg].tournaments.push({id: t.id, name: t.name, date: t.date, players: t.players});
    buckets[reg].teams.push(...teams);
  }

  const usePrevious = buckets.current.teams.length < MIN_TEAMS_CURRENT && buckets.previous.teams.length > 0;
  const chosen = usePrevious ? buckets.previous : buckets.current;
  const regulation = usePrevious ? info.previous : info.regulation;

  const dex = sim.Dex.mod('champions');
  const smogonSources = [
    {regulation: info.regulation, data: await fetchSmogon(info.formats.Doubles, dex)},
    info.previous ? {regulation: info.previous, data: await fetchSmogon(info.previousFormats.Doubles, dex)} : null,
  ].filter(Boolean);

  // In-game spreads are this regulation's: only for this regulation's sets.
  const inGame = battleData?.formats.Doubles && !usePrevious
    ? {pokemon: battleData.formats.Doubles.pokemon, regulation: info.regulation} : null;
  const natures = Object.fromEntries(dex.natures.all().map(n => [n.name, n]));
  const byForme = aggregate(chosen.teams, resolve, ourDex);
  const pokemon = {};
  for (const [forme, entry] of Object.entries(byForme)) {
    const sets = Object.values(entry.sets)
      .filter(s => s.count >= MIN_SET_TEAMS)
      .sort((a, b) => b.count - a.count)
      .slice(0, SETS_PER_POKEMON)
      .map((s, i) => {
        const nature = Object.entries(s.natures).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const spread = nature ? estimateSpread(forme, nature, s.moves, smogonSources, inGame, ourDex, natures) : null;
        const set = {species: forme, item: s.item, ability: s.ability, moves: s.moves, nature: nature || 'Hardy'};
        if (spread) set.sps = spread.sps;
        return {rank: i + 1, teams: s.count, share: Math.round((s.count / entry.count) * 1000) / 10,
          regulation, spreadFrom: spread ? spread.from : null, spreadSource: spread ? spread.source : null, set};
      });
    if (sets.length) pokemon[forme] = sets;
  }
  const result = {
    regulation,
    usingPrevious: usePrevious,
    tournaments: chosen.tournaments.length,
    teams: chosen.teams.length,
    tournamentList: chosen.tournaments,
    currentTeams: buckets.current.teams.length,
    windowDays: WINDOW_DAYS,
    minPlayers: MIN_PLAYERS,
    pokemon,
  };
  console.log(`Doubles real sets: ${Object.keys(pokemon).length} Pokémon from ${result.teams} teams in ` +
    `${result.tournaments} Reg ${regulation} tournaments (current regulation so far: ${result.currentTeams} teams)`);
  return result;
}
