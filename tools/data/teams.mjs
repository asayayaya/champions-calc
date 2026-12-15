// The team library: whole VGC teams collected from the web, for the Teams page and the calc's
// "Find team" (SPEC.md). VGC only: no public source has whole BSS teams.
//
// Sources:
//   - Limitless tournaments (limitless.mjs): every player's open team sheet, with placing and record.
//     Sheets have no Stat Points: they are estimated like the tournament sets' (flagged).
//   - The VGCPastes Repository (a community Google Sheet of top-player and content-creator teams):
//     one tab per regulation ("Champions M-D"), each row with a PokePaste (full sets with SPs), the
//     in-game Team ID (rental code), event, placing, and source / video links.
// Pastes never change, so each is downloaded once and cached in data-cache/pastes/.

import fs from 'node:fs';
import path from 'node:path';
import {makeResolver, normalize, toID} from './limitless.mjs';
import {spreadEstimator} from './realsets.mjs';

const SHEET = '1axlwmzPA49rYkqXh7zHvAtSP-TKbM0ijGYBPRflLSWw';
const SHEET_URL = `https://docs.google.com/spreadsheets/d/${SHEET}/`;
const USER_AGENT = 'champions-calc (personal damage calculator; one fetch per day)';
const MAX_NEW_PASTES = 300; // per run; the rest come the next days (pastes are cached forever)
const PASTE_DELAY = 800;
const PASTE_TIME_BUDGET = 8 * 60 * 1000; // per run: the daily update shouldn't wait longer on pastes
const DEDUPE_DAYS = 7;
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_LABEL = {hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe', sp: 'spe',
  'sp. atk': 'spa', 'sp. def': 'spd', spatk: 'spa', spdef: 'spd'};

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, as = 'text') {
  const res = await fetch(url, {headers: {'User-Agent': USER_AGENT}, signal: AbortSignal.timeout(30000), redirect: 'follow'});
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return as === 'json' ? res.json() : res.text();
}

/** RFC 4180-ish CSV: quoted fields may hold commas, quotes ("") and line breaks. */
export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// ---- Sets ----

/** A team-builder set as a compact row: [species, item, ability, nature, [6 SPs] | null, [4 moves]]. */
function packSet(set) {
  const moves = [...set.moves, '', '', '', ''].slice(0, 4);
  return [set.species, set.item || '', set.ability || '', set.nature || 'Hardy', set.sps ? STATS.map(s => set.sps[s] || 0) : null, moves];
}

/** Old EV numbers (0-252) -> Stat Points, the way the Smogon calc converts them (as text.js does). */
const evToSp = ev => (ev === 4 ? 1 : Math.ceil(ev / 8));

/**
 * Showdown / PokePaste text -> sets in our naming, or null with the reason when any Pokémon isn't
 * legal in Doubles now (species, item or a move). The EVs line holds Stat Points (Champions pastes).
 */
export function parsePaste(text, resolve, ourDex) {
  const sets = [];
  for (const block of String(text).replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    let [head, itemText] = lines[0].split(/\s+@\s+/);
    head = head.replace(/\s+\((M|F)\)$/, '').trim();
    const named = /^(.*?)\s*\(([^()]+)\)$/.exec(head);
    const name = resolve.species(named ? named[2] : head);
    if (!name) return {error: `unknown Pokémon ${named ? named[2] : head}`};
    const forme = ourDex.formes[name];
    const base = forme ? forme.base : name;
    const species = ourDex.species[base];
    if (!species?.formats.includes('Doubles')) return {error: `${base} not legal`};
    let item = itemText ? resolve.item(itemText) : (forme ? forme.item : '');
    if (item === null || (item && !ourDex.items[item]?.formats.includes('Doubles'))) return {error: `item ${itemText} not legal`};
    const set = {species: base, item, ability: '', nature: 'Hardy', sps: null, moves: []};
    for (const line of lines.slice(1)) {
      let m;
      if ((m = /^Ability:\s*(.+)$/i.exec(line))) {
        set.ability = resolve.ability(m[1]) || '';
      } else if ((m = /^EVs:\s*(.+)$/i.exec(line))) {
        const sps = Object.fromEntries(STATS.map(s => [s, 0]));
        for (const part of m[1].split('/')) {
          const pm = /^\s*(\d+)\s+(.+?)\s*$/.exec(part);
          const stat = pm && STAT_LABEL[pm[2].toLowerCase()];
          if (stat) sps[stat] = Number(pm[1]);
        }
        if (STATS.some(s => sps[s] > 32)) for (const s of STATS) sps[s] = evToSp(sps[s]);
        set.sps = sps;
      } else if ((m = /^(\w+)\s+Nature$/i.exec(line))) {
        if (ourDex.natures[m[1][0].toUpperCase() + m[1].slice(1).toLowerCase()]) {
          set.nature = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
        }
      } else if ((m = /^[-~]\s*(.+)$/.exec(line))) {
        const move = resolve.move(m[1].replace(/\s*\[.*\]$/, ''));
        if (!move || !species.moves.includes(move)) return {error: `${base} can't learn ${m[1]}`};
        if (set.moves.length < 4 && !set.moves.includes(move)) set.moves.push(move);
      }
    }
    if (!species.abilities.includes(set.ability)) set.ability = species.abilities[0];
    if (!set.moves.length) return {error: `${base} has no moves`};
    sets.push(set);
  }
  if (!sets.length) return {error: 'no Pokémon'};
  return {sets: sets.slice(0, 6)};
}

// ---- Limitless ----

async function limitlessTeams({tournaments, sim, ourDex, info, battleData}) {
  const resolve = makeResolver(ourDex);
  const out = [];
  let dropped = 0;
  for (const [bucket, regulation] of [['current', info.regulation], ['previous', info.previous]]) {
    if (!tournaments[bucket].length) continue;
    const estimate = await spreadEstimator({sim, ourDex, info, battleData, current: bucket === 'current'});
    for (const {tournament, rows} of tournaments[bucket]) {
      for (const row of rows) {
        const mons = row.decklist.map(mon => normalize(mon, resolve, ourDex));
        if (!mons.length || mons.some(m => !m)) {
          dropped++;
          continue;
        }
        const sets = mons.map(m => {
          const base = ourDex.formes[m.forme]?.base || m.forme;
          const species = ourDex.species[base];
          const nature = ourDex.natures[m.nature] ? m.nature : 'Hardy';
          const spread = estimate(m.forme, nature, m.moves);
          return {species: base, item: m.item, ability: species.abilities.includes(m.ability) ? m.ability : species.abilities[0],
            nature, sps: spread?.sps || null, moves: m.moves};
        });
        out.push({
          id: `L:${tournament.id}:${row.player || row.name}`,
          source: 'tournament',
          regulation,
          player: row.name || row.player,
          playerId: row.player || null,
          country: row.country || null,
          event: {name: tournament.name, date: tournament.date.slice(0, 10), players: tournament.players, url: tournament.url},
          placing: Number.isInteger(row.placing) ? row.placing : null,
          record: row.record ? [row.record.wins, row.record.losses, row.record.ties] : null,
          date: tournament.date.slice(0, 10),
          spsEstimated: true,
          links: {limitless: row.player ? `${tournament.url}/player/${encodeURIComponent(row.player)}/teamlist` : `${tournament.url}/standings`},
          sets,
        });
      }
    }
  }
  return {teams: out, dropped};
}

// ---- VGCPastes ----

/** The sheet's tabs as {name: gid}, from its public "htmlview" page. */
async function sheetTabs() {
  const html = await get(`${SHEET_URL}htmlview`);
  const tabs = {};
  // The page's script lists them: {name: "Champions M-D", pageUrl: "…", gid: "1931060032", …}
  for (const m of html.matchAll(/\{name: "((?:[^"\\]|\\.)*)", pageUrl: "[^"]*", gid: "(\d+)"/g)) {
    tabs[JSON.parse(`"${m[1]}"`).trim()] = m[2];
  }
  if (!Object.keys(tabs).length) throw new Error('VGCPastes: no tabs found (page layout changed?)');
  return tabs;
}

/** "Top 8" / "1st" / "Champion" / "Finalist" -> a number for sorting and filtering, or null. */
export function placingFromText(text) {
  const t = String(text || '').trim();
  let m;
  if ((m = /\btop\s*(\d+)/i.exec(t))) return Number(m[1]);
  if ((m = /\b(\d+)\s*(st|nd|rd|th)\b/i.exec(t))) return Number(m[1]);
  if (/champion|winner|\bwon\b/i.test(t)) return 1;
  if (/finalist|runner[- ]?up/i.test(t)) return 2;
  return null;
}

/** "12 Dec 2026" -> "2026-12-12" (null if it doesn't read as a date). */
function isoDate(text) {
  const time = Date.parse(`${String(text || '').trim()} UTC`);
  return Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10);
}

const cell = text => {
  const t = String(text || '').trim();
  return !t || t === '-' || /^none$/i.test(t) ? '' : t;
};

/** Rows of one regulation's tab: {code, title, player, owner, paste, teamId, date, event, rank, source, video}. */
async function pastesRows(gid) {
  const rows = parseCsv(await get(`${SHEET_URL}export?format=csv&gid=${gid}`));
  const headerAt = rows.findIndex(r => r[0]?.trim() === 'Team ID');
  if (headerAt < 0) throw new Error('VGCPastes: header row not found');
  const header = rows[headerAt].map(h => h.trim().toLowerCase());
  const col = prefix => header.findIndex(h => h.startsWith(prefix));
  const c = {
    code: 0, title: col('team description'), player: col('full name'), paste: col('pokepaste'),
    teamId: col('replica code'), date: col('date shared'), event: col('tournament'), rank: col('rank'),
    source: col('link to source'), video: col('report'), owner: col('owner'),
  };
  if ([c.paste, c.title].some(i => i < 0)) throw new Error('VGCPastes: expected columns missing');
  return rows.slice(headerAt + 1)
    .filter(r => /^[A-Z]+\d+$/.test(r[0]?.trim() || '') && /pokepast\.es\/[0-9a-f]+/i.test(r[c.paste] || ''))
    .map(r => ({
      code: r[0].trim(), title: cell(r[c.title]), player: cell(r[c.player]), owner: cell(r[c.owner]),
      paste: r[c.paste].trim(), teamId: /^[A-Z0-9]{10}$/.test(cell(r[c.teamId])) ? cell(r[c.teamId]) : '',
      date: isoDate(r[c.date]), event: cell(r[c.event]), rank: cell(r[c.rank]),
      source: /^https?:/.test(cell(r[c.source])) ? cell(r[c.source]) : '',
      video: /^https?:/.test(cell(r[c.video])) ? cell(r[c.video]) : '',
    }));
}

async function vgcPastesTeams({ourDex, info, pasteDir}) {
  const tabs = await sheetTabs();
  const resolve = makeResolver(ourDex);
  const out = [];
  const used = [];
  let dropped = 0, fetched = 0, waiting = 0;
  const deadline = Date.now() + PASTE_TIME_BUDGET;
  fs.mkdirSync(pasteDir, {recursive: true});
  for (const regulation of [info.regulation, info.previous].filter(Boolean)) {
    const name = `Champions ${regulation}`;
    if (!tabs[name]) continue;
    const rows = await pastesRows(tabs[name]);
    used.push({tab: name, gid: tabs[name], rows: rows.length});
    for (const row of rows) {
      const id = /pokepast\.es\/([0-9a-f]+)/i.exec(row.paste)[1];
      const file = path.join(pasteDir, `${id}.json`);
      let paste = null;
      try {
        paste = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (err) {
        if (fetched >= MAX_NEW_PASTES || Date.now() > deadline) {
          waiting++;
          continue;
        }
        try {
          await sleep(PASTE_DELAY);
          fetched++;
          paste = await get(`https://pokepast.es/${id}/json`, 'json');
          fs.writeFileSync(file, JSON.stringify({paste: paste.paste, title: paste.title || '', notes: paste.notes || ''}));
        } catch (e) {
          console.warn(`  paste ${id} (${row.code}): ${e.message}`);
          continue;
        }
      }
      const parsed = parsePaste(paste.paste, resolve, ourDex);
      if (parsed.error) {
        dropped++;
        continue;
      }
      out.push({
        id: `P:${row.code}`,
        source: 'pastes',
        regulation,
        title: row.title || null,
        player: row.player || row.owner || null,
        owner: row.owner && row.owner !== row.player ? row.owner : null,
        event: row.event ? {name: row.event, date: row.date, players: null, url: null} : null,
        placing: placingFromText(row.rank),
        rank: row.rank || null,
        date: row.date,
        teamId: row.teamId || null,
        spsEstimated: parsed.sets.some(s => !s.sps),
        links: {paste: `https://pokepast.es/${id}`, ...(row.source ? {source: row.source} : {}), ...(row.video ? {video: row.video} : {})},
        sets: parsed.sets,
      });
    }
  }
  if (waiting) console.log(`  VGCPastes: ${waiting} pastes left for the next runs`);
  return {teams: out, dropped, tabs: used, fetched};
}

// ---- Together ----

/** Same player and the same six Pokémon within a week: one team (the paste keeps its real SPs). */
function dedupe(pastes, tournament) {
  const key = (name, sets) => `${toID(name)}|${sets.map(s => s.species).sort().join(',')}`;
  const byKey = new Map();
  for (const t of tournament) {
    for (const name of [t.player, t.playerId]) if (name) byKey.set(key(name, t.sets), t);
  }
  const merged = new Set();
  for (const p of pastes) {
    for (const name of [p.player, p.owner]) {
      const t = name && byKey.get(key(name, p.sets));
      if (!t || merged.has(t) || !p.date || Math.abs(Date.parse(p.date) - Date.parse(t.date)) > DEDUPE_DAYS * 86400000) continue;
      merged.add(t);
      p.event ||= t.event;
      p.placing ??= t.placing;
      p.record ||= t.record;
      p.links.limitless = t.links.limitless;
      break;
    }
  }
  return [...pastes, ...tournament.filter(t => !merged.has(t))];
}

/**
 * The library: {generatedAt, regulation, previous, sources, events, teams}. Each team's sets are packed
 * (packSet); a Limitless team's event is an id into events. Either source may fail on its own; the
 * result says which ones worked.
 */
export async function buildTeams({sim, ourDex, info, tournaments, battleData, pasteDir}) {
  const sources = {};
  let tournament = [];
  let pastes = [];
  if (tournaments) {
    const r = await limitlessTeams({tournaments, sim, ourDex, info, battleData});
    tournament = r.teams;
    sources.limitless = {name: 'Limitless', url: 'https://play.limitlesstcg.com/', teams: r.teams.length, dropped: r.dropped,
      tournaments: tournaments.current.length + tournaments.previous.length};
  }
  try {
    const r = await vgcPastesTeams({ourDex, info, pasteDir});
    pastes = r.teams;
    sources.vgcpastes = {name: 'VGCPastes Repository', url: `${SHEET_URL}edit`, teams: r.teams.length, dropped: r.dropped, tabs: r.tabs};
  } catch (err) {
    console.warn(`WARNING: VGCPastes unavailable: ${err.message}`);
  }
  // Compact: Limitless events listed once (teams refer to them by id), team-list links derived in
  // the browser from the event and the player, sets packed into rows.
  const events = {};
  const teams = dedupe(pastes, tournament).map(t => {
    const out = {...t, sets: t.sets.map(packSet)};
    const id = /\/tournament\/([0-9a-f]+)$/.exec(t.event?.url || '')?.[1];
    if (id) {
      events[id] = t.event;
      out.event = id;
    }
    if (t.source === 'tournament' && t.playerId) {
      const {limitless, ...links} = t.links;
      out.links = links;
    }
    return out;
  });
  console.log(`Team library: ${teams.length} teams (Limitless ${tournament.length}, VGCPastes ${pastes.length}, ` +
    `merged ${tournament.length + pastes.length - teams.length})`);
  return {generatedAt: new Date().toISOString(), format: 'Doubles', regulation: info.regulation, previous: info.previous || null,
    sources, events, teams};
}
