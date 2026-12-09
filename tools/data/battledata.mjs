// In-game ranked battle data from Pokémon Champions Battle Data (championsbattledata.com, a daily
// mirror of the game's own Ranked Battle Data). The fastest source after a new regulation: the
// in-game season (M9 = Reg M-D) has data from its first day, for Doubles (VGC) and Singles (BSS),
// including natures and Stat Point spreads, which Smogon only publishes after the month ends.
//
// What it has per Pokémon: top moves / held items / abilities / natures / exact SP spreads (each
// with %), teammates, and its position on the in-game usage ranking. What it doesn't have: a usage
// % (only the position), and natures paired with spreads (two separate lists).
//
// Terms (championsbattledata.com/api-rules): use is allowed with the attribution "Battle data
// provided by Pokémon Champions Battle Data" + a link (shown in the site header); no mirroring:
// we fetch 3 small files a day and only keep the derived lists of the latest day.

import fs from 'node:fs';
import path from 'node:path';

const SITE = 'https://championsbattledata.com/data/meta/';
const MIRROR = 'https://raw.githubusercontent.com/Gheist23/pokemonbattledata/main/data/meta/';
const USER_AGENT = 'champions-calc (personal damage calculator; one fetch per day)';
const TIMEOUT = 30000;
const MIN_POKEMON = 50;      // a format file with fewer is broken
const THIN_FIRST_DAY = 150;  // a new season's first file can be thin (fewer Pokémon ranked yet)
const MAX_AGE_DAYS = 7;      // older data = the site stopped updating: don't use it
const CACHE_DAYS = 3;        // how long the last good lists may stand in when the site is down
const CACHE_VERSION = 2;     // bump when the cached lists change shape
// state/regulation.json's "since" is the day our daily check first saw the new Showdown format,
// which can be a day or two after the in-game change: accept a season that started a little earlier.
// (Seasons last about 4 weeks, so last regulation's season is still well before this.)
const SINCE_SLACK_DAYS = 6;
const FORMATS = ['Doubles', 'Singles']; // the site's names are ours too
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const STAT_NAME = {HP: 'hp', Attack: 'atk', Defense: 'def', 'Sp. Atk': 'spa', 'Sp. Def': 'spd', Speed: 'spe'};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
/** "08_12_2026" -> "2026-12-08" */
const isoDate = d => d.split('_').reverse().join('-');
const daysOld = iso => (Date.now() - Date.parse(iso)) / 86400000;

async function getJson(url, strictType) {
  const res = await fetch(url, {headers: {'User-Agent': USER_AGENT}, signal: AbortSignal.timeout(TIMEOUT)});
  // The site answers a missing file with an HTML page (sometimes with 200), so check its type too.
  // GitHub serves the mirror as text/plain, with a real 404 for missing files.
  if (!res.ok || (strictType && !/json/.test(res.headers.get('content-type') || ''))) throw new Error(`${url}: HTTP ${res.status}`);
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`${url}: not JSON`);
  }
}

/** The site first, then its GitHub mirror (the same files). validate(json) throws if a file is unusable. */
async function getMeta(file, validate = () => {}) {
  try {
    const json = await getJson(SITE + file, true);
    validate(json);
    return json;
  } catch (err) {
    await sleep(1000);
    const json = await getJson(MIRROR + file, false);
    validate(json);
    return json;
  }
}

// ---- Natures and spreads (two separate lists in this data) ----

const SPEED_CLASS = n => (!n.plus || n.plus === n.minus ? '=' : n.plus === 'spe' ? '+' : n.minus === 'spe' ? '-' : '=');
/** Up to this many points in a stat are leftovers (the 2 in 32/32/2), not an investment. */
const LEFTOVER = 4;
const NEUTRAL = {nature: 'Serious', pct: 0, plus: null, minus: null};

/** Whether a nature suits a spread: it raises a stat the spread invests in and lowers one it doesn't. */
export function natureFits(n, sps) {
  if (!n.plus || n.plus === n.minus) return true;
  return sps[n.plus] > LEFTOVER && (sps[n.minus] || 0) <= LEFTOVER;
}

/** The natures (from this Pokémon's list, most common first) that suit a spread; neutral ones if none do. */
function fittingNatures(sps, natureRows) {
  const fits = natureRows.filter(n => natureFits(n, sps));
  if (fits.length) return fits;
  const neutral = natureRows.filter(n => !n.plus || n.plus === n.minus);
  return neutral.length ? neutral : [NEUTRAL];
}

/** Smogon-style rows [["Nature:hp/atk/def/spa/spd/spe", pct]]: each spread with its most common fitting nature. */
export function pairSpreads(spreadData, natureRows) {
  return spreadData.map(({sps, pct}) => [`${fittingNatures(sps, natureRows)[0].nature}:${STATS.map(s => sps[s]).join('/')}`, pct]);
}

/**
 * Speed groups for the Speed Tiers page, [[nature, speSP, share]] most common first (the same shape
 * as usage.mjs speedGroups). Each spread's share is split over the Speed effect of the natures that
 * suit it, in proportion to how common those natures are, so a 32-Speed spread used with both Jolly
 * and Adamant shows up as both a +Spe and a neutral-Speed row.
 */
export function speedRows(spreadData, natureRows, n = 6) {
  const groups = new Map();
  for (const {sps, pct} of spreadData) {
    const fits = fittingNatures(sps, natureRows);
    const total = fits.reduce((t, nat) => t + nat.pct, 0);
    for (const nat of fits) {
      const key = `${SPEED_CLASS(nat)}${sps.spe}`;
      const g = groups.get(key) || {nature: nat.nature, spe: sps.spe, share: 0, best: 0};
      const share = total ? pct * nat.pct / total : pct / fits.length;
      g.share += share;
      if (share > g.best) Object.assign(g, {nature: nat.nature, best: share});
      groups.set(key, g);
    }
  }
  return [...groups.values()].sort((a, b) => b.share - a.share).slice(0, n)
    .map(g => [g.nature, g.spe, Math.round(g.share * 10) / 10]);
}

/** Spreads that fit an attacking side ('atk' or 'spa'): at least as many points there as in the other one. */
export function spreadsForSide(spreadData, side) {
  const other = side === 'atk' ? 'spa' : 'atk';
  return spreadData.filter(({sps}) => sps[side] >= sps[other]);
}

function makeResolver(ourDex, aliases) {
  const byId = kind => Object.fromEntries(Object.keys(ourDex[kind]).map(n => [toID(n), n]));
  const species = {...byId('species'), ...byId('formes')};
  const lookup = {moves: byId('moves'), items: byId('items'), abilities: byId('abilities')};
  return {
    species: name => species[toID(name)] || species[toID(aliases[name])] || null,
    name: (kind, name) => lookup[kind][toID(name)] || null,
  };
}

/**
 * One Pokémon's lists in the shape usage.mjs uses: [[name, pct]] for moves / items / abilities, and
 * its ranking position; plus the raw spreads [{sps, pct}] and natures [{nature, pct, plus, minus}],
 * kept apart (usage.mjs pairs them with pairSpreads / speedRows, after narrowing Mega formes).
 */
function toLists(raw, resolve, natures) {
  const list = (rows, kind) => (rows || []).map(([name, pct]) => [resolve.name(kind, name), pct]).filter(([n]) => n);
  const natureRows = (raw.stat_alignment || [])
    .map(([nature, pct, plus, minus]) => ({nature, pct, plus: STAT_NAME[plus] || null, minus: STAT_NAME[minus] || null}))
    .filter(n => natures[n.nature]);
  const spreadData = [];
  for (const row of raw.stat_points || []) {
    const [pct, ...values] = row;
    const sps = Object.fromEntries(STATS.map((s, i) => [s, values[i]]));
    if (STATS.some(s => !Number.isInteger(sps[s]) || sps[s] < 0 || sps[s] > 32)) continue;
    if (STATS.reduce((t, s) => t + sps[s], 0) > 66) continue;
    spreadData.push({sps, pct});
  }
  return {
    usage: null,
    rank: raw.position,
    moves: list(raw.move, 'moves'),
    items: list(raw.held_item, 'items'),
    abilities: list(raw.ability, 'abilities'),
    spreadData,
    natureRows,
  };
}

/** Which season and day to use, or null. Returns {season, date} (date as the site writes it). */
function pickDay(index, info) {
  const [newest, before] = index.seasons || [];
  if (!newest?.dates?.length) return null;
  const start = isoDate(newest.dates[newest.dates.length - 1]);
  const earliest = new Date(Date.parse(info.since) - SINCE_SLACK_DAYS * 86400000).toISOString().slice(0, 10);
  // A season that began before this regulation is last regulation's data (the new season isn't
  // up yet, e.g. a few hours after a regulation change): leave it, previous data comes from Smogon.
  if (start < earliest) {
    if (daysOld(start) <= 21) {
      console.warn(`WARNING: in-game season ${newest.season} started ${start}, before Reg ${info.regulation} (${info.since}): not used`);
    }
    return null;
  }
  if (daysOld(isoDate(newest.dates[0])) > MAX_AGE_DAYS) return null;
  const pick = {season: newest.season, date: newest.dates[0], thin: newest.dates.length === 1};
  // A new in-game season inside the same regulation starts thin; the previous season's last day
  // (same regulation) may be the better data then. Decided after loading (see fetchBattleData).
  if (pick.thin && before?.dates?.length && isoDate(before.dates[before.dates.length - 1]) >= earliest &&
    daysOld(isoDate(before.dates[0])) <= MAX_AGE_DAYS) {
    pick.fallback = {season: before.season, date: before.dates[0]};
  }
  return pick;
}

async function loadDay(season, date) {
  const out = {};
  for (const format of FORMATS) {
    await sleep(1000);
    out[format] = await getMeta(`${season}/${date}/${format}.json`, json => {
      const count = Object.keys(json?.pokemon || {}).length;
      if (json?.season !== season || json?.format !== format || count < MIN_POKEMON) {
        throw new Error(`${season}/${date}/${format}.json looks wrong (${count} Pokémon)`);
      }
    });
  }
  return out;
}

/**
 * The in-game data for the current regulation, as usage lists per format, or null.
 * {source: {name, season, date, generatedAt, regulation, stale?}, formats: {Doubles: {pokemon}, Singles: {pokemon}}}
 * Never throws for network trouble: falls back to the last good lists (up to CACHE_DAYS old) or null.
 */
/**
 * The last good lists (data-cache/battledata/last.json) if they are for this regulation and at most
 * maxDays old, else null. Used when the site is down, and by offline runs (any age).
 */
export function loadCachedBattleData({info, cacheDir, maxDays = CACHE_DAYS}) {
  try {
    const cached = JSON.parse(fs.readFileSync(path.join(cacheDir, 'last.json'), 'utf8'));
    // Both when it was fetched and the day its data is from count (the site may have been stale already).
    if (cached.version === CACHE_VERSION && cached.source.regulation === info.regulation &&
      daysOld(cached.fetchedAt) <= maxDays && (maxDays === Infinity || daysOld(cached.source.date) <= MAX_AGE_DAYS)) {
      return {source: {...cached.source, stale: true}, formats: cached.formats, fetchedAt: cached.fetchedAt};
    }
  } catch (err) { /* no usable copy */ }
  return null;
}

export async function fetchBattleData({sim, ourDex, info, cacheDir}) {
  const cacheFile = path.join(cacheDir, 'last.json');
  const fromCache = reason => {
    const cached = loadCachedBattleData({info, cacheDir});
    console.warn(`WARNING: in-game battle data unavailable (${reason})` +
      (cached ? `; using the copy from ${cached.fetchedAt.slice(0, 10)}` : ''));
    return cached;
  };
  let index;
  try {
    index = await getMeta('index.json');
  } catch (err) {
    return fromCache(err.message);
  }
  const day = pickDay(index, info);
  if (!day) {
    console.log('In-game battle data: nothing for this regulation yet');
    return null;
  }
  let files;
  let used = day;
  try {
    try {
      files = await loadDay(day.season, day.date);
    } catch (err) {
      // A brand-new season's first file can be too thin to pass the checks: try the season before.
      if (!day.fallback) throw err;
      files = await loadDay(day.fallback.season, day.fallback.date);
      used = day.fallback;
    }
    if (used === day && day.fallback && FORMATS.some(f => Object.keys(files[f].pokemon).length < THIN_FIRST_DAY)) {
      try {
        files = await loadDay(day.fallback.season, day.fallback.date);
        used = day.fallback;
      } catch (err) { /* keep the thin new season */ }
    }
  } catch (err) {
    return fromCache(err.message);
  }

  const natures = Object.fromEntries(sim.Dex.natures.all().map(n => [n.name, n]));
  const resolve = makeResolver(ourDex, index.aliases || {});
  const formats = {};
  const unresolved = new Set();
  for (const format of FORMATS) {
    const pokemon = {};
    for (const [name, raw] of Object.entries(files[format].pokemon)) {
      const ours = resolve.species(name);
      if (!ours) {
        unresolved.add(name);
        continue;
      }
      pokemon[ours] = toLists(raw, resolve, natures);
    }
    formats[format] = {pokemon};
  }
  if (unresolved.size) {
    console.log(`In-game battle data: ${unresolved.size} names not in Champions here (e.g. ${[...unresolved].slice(0, 5).join(', ')})`);
  }
  const source = {
    name: 'Pokémon Champions Battle Data', url: 'https://championsbattledata.com/',
    season: used.season, date: isoDate(used.date), generatedAt: files.Doubles.generatedAt || null,
    regulation: info.regulation,
  };
  // Keep only the derived lists of the latest day, for a day or two when the site is down.
  try {
    fs.mkdirSync(cacheDir, {recursive: true});
    fs.writeFileSync(`${cacheFile}.tmp`, JSON.stringify({version: CACHE_VERSION, fetchedAt: new Date().toISOString(), source, formats}));
    fs.renameSync(`${cacheFile}.tmp`, cacheFile);
  } catch (err) {
    console.warn(`WARNING: could not cache the in-game battle data: ${err.message}`);
  }
  console.log(`In-game battle data: ${used.season} ${source.date}, ` +
    FORMATS.map(f => `${f} ${Object.keys(formats[f].pokemon).length}`).join(', '));
  return {source, formats};
}
