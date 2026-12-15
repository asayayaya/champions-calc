// Limitless (play.limitlesstcg.com public API): VGC tournaments and their players' open team sheets.
// Shared by the tournament sets (realsets.mjs) and the team library (teams.mjs).
//
// Which tournaments (SPEC.md): at least 32 players, in the last 30 days, of the current regulation
// (or the previous one, as a fallback while the current one is thin). Limitless doesn't tag every
// tournament with its regulation (many current ones say "CUSTOM"), so a tournament counts as the
// current regulation if its name says so, or its tag does, or (when neither says anything) at least
// 10% of its teams use something only legal since this regulation.

import fs from 'node:fs';
import path from 'node:path';

const API = 'https://play.limitlesstcg.com/api';
export const SITE = 'https://play.limitlesstcg.com';
export const MIN_PLAYERS = 32;
export const WINDOW_DAYS = 30;
const MIN_TEAMS_CURRENT = 100;
const MAX_TOURNAMENTS = 80;
const MAX_PREVIOUS_TEAMS = 1500;
const NEW_CONTENT_SHARE = 0.1;
const CACHE_AFTER_DAYS = 3; // standings of tournaments older than this don't change any more
const CACHE_VERSION = 2;    // 2: whole standings rows (player, placing, record, team), not just teams

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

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

/** A cached standings file in the current shape, or null (missing, broken or the old teams-only shape). */
function readCache(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data?.version === CACHE_VERSION && Array.isArray(data.rows) ? data.rows : null;
  } catch (err) {
    return null;
  }
}

/** Standings rows {name, player, country, placing, record, decklist} (players with a team sheet only). */
async function standings(t, cacheDir) {
  const file = path.join(cacheDir, `${t.id}.json`);
  const cached = readCache(file);
  if (cached) return {rows: cached, fetched: false};
  const data = await getJson(`${API}/tournaments/${t.id}/standings`);
  const rows = data
    .filter(p => Array.isArray(p.decklist) && p.decklist.length)
    .map(p => ({name: p.name, player: p.player, country: p.country || null, placing: p.placing ?? null,
      record: p.record || null, decklist: p.decklist}));
  if (Date.now() - Date.parse(t.date) > CACHE_AFTER_DAYS * 86400000) {
    fs.mkdirSync(cacheDir, {recursive: true});
    fs.writeFileSync(file, JSON.stringify({version: CACHE_VERSION, rows}));
  }
  return {rows, fetched: true};
}

// Names that say the tournament isn't Pokémon Champions: Scarlet/Violet events, or an SV-style
// "Regulation I" (one letter; Champions regulations are like "M-D").
const NOT_CHAMPIONS = /\b(SV|S\/V|Scarlet|Violet)\b|\bReg(?:ulation)?\.?\s*[A-Z]\b(?!\s*-)/i;

/** 'current' | 'previous' | 'other' | null (unknown) from the tournament's format tag and name. */
export function regulationFromLabels(t, current, previous, since) {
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

export function makeResolver(ourDex) {
  const byId = kind => Object.fromEntries(Object.keys(ourDex[kind]).map(n => [toID(n), n]));
  const species = {...byId('species'), ...byId('formes')};
  const items = byId('items');
  const moves = byId('moves');
  const abilities = byId('abilities');
  // Mega Stones by their species, for spellings that differ from Showdown's (Limitless writes
  // "Staraptorite" / "Golisopodite" for Staraptite / Golisopite): longest species name first.
  const stones = Object.entries(ourDex.items).flatMap(([name, it]) => Object.keys(it.megaStone || {}).map(sp => [toID(sp), name]))
    .sort((a, b) => b[0].length - a[0].length);
  const item = n => {
    const id = toID(n);
    if (items[id]) return items[id];
    if (!/ite[xyz]?$/.test(id)) return null;
    const suffix = /ite([xyz]?)$/.exec(id)[1];
    const found = stones.find(([sp, name]) => id.startsWith(sp) && toID(name).endsWith(`ite${suffix}`));
    return found ? found[1] : null;
  };
  return {
    species: n => species[toID(n)] || null,
    item: n => (n ? item(n) : ''),
    move: n => moves[toID(n)] || null,
    ability: n => abilities[toID(n)] || null,
  };
}

/**
 * A team-sheet Pokémon's species in our naming. Its id is Showdown-style ("ninetales-alola",
 * "indeedee-f"); its name is the game's ("Alolan Ninetales", "Indeedee ♀"), so the id comes first.
 */
export function sheetSpecies(mon, resolve, ourDex = null) {
  const name = resolve.species(mon.id) || resolve.species(mon.name);
  const base = name && (ourDex?.formes[name]?.base || name);
  // Not a legal species as written, but holding a Mega Stone: the stone says which one it is
  // (Limitless lists Floette-Eternal holding Floettite as plain "floette").
  if (ourDex && !ourDex.species[base]?.formats.includes('Doubles')) {
    const item = resolve.item(mon.item);
    const id = toID(mon.id || mon.name);
    const holder = item && Object.keys(ourDex.items[item]?.megaStone || {}).find(sp => toID(sp).startsWith(id));
    if (holder) return holder;
  }
  return name;
}

/** One team-sheet Pokémon -> {battle forme, set} in our naming, or null if it isn't legal now. */
export function normalize(mon, resolve, ourDex) {
  const name = sheetSpecies(mon, resolve, ourDex);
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
    const s = sheetSpecies(mon, resolve);
    const base = s && (newContent.formes[s] || s);
    return (base && newContent.species.has(base)) || (mon.item && newContent.items.has(resolve.item(mon.item)));
  });
}

/**
 * This regulation's (and, while it is thin, the previous regulation's) tournaments with their
 * standings: {current: [{tournament, rows}], previous: [...]}, newest first.
 * tournament: {id, name, date, players, url}. Network trouble with one tournament skips it.
 */
export async function collectTournaments({ourDex, prevDex, info, cacheDir}) {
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

  const out = {current: [], previous: []};
  const teamCount = reg => out[reg].reduce((n, x) => n + x.rows.length, 0);
  let fetched = 0; // network requests only: cached standings are free, so they always count
  for (const t of tournaments) {
    let reg = regulationFromLabels(t, info.regulation, info.previous, regSince);
    if (reg === 'other') continue;
    if (reg === null && Date.parse(t.date) < regSince) reg = 'previous';
    // The previous regulation is only a fallback: stop collecting it once either bucket is big enough.
    if (reg === 'previous' && (teamCount('current') >= MIN_TEAMS_CURRENT * 3 || teamCount('previous') >= MAX_PREVIOUS_TEAMS)) continue;
    let rows;
    try {
      if (!readCache(path.join(cacheDir, `${t.id}.json`)) && fetched >= MAX_TOURNAMENTS) continue;
      const result = await standings(t, cacheDir);
      rows = result.rows;
      if (result.fetched) fetched++;
    } catch (err) {
      console.warn(`  skipped ${t.name}: ${err.message}`);
      continue;
    }
    if (reg === null) {
      if (!newContent.species.size && !newContent.items.size) continue;
      const share = rows.filter(r => hasNewContent(r.decklist, newContent, resolve)).length / (rows.length || 1);
      reg = share >= NEW_CONTENT_SHARE ? 'current' : 'previous';
    }
    if (reg === 'previous' && !info.previous) continue;
    out[reg].push({
      tournament: {id: t.id, name: t.name, date: t.date, players: t.players, url: `${SITE}/tournament/${t.id}`},
      rows,
    });
  }
  return out;
}

export const MIN_TEAMS_FOR_CURRENT = MIN_TEAMS_CURRENT;
