// Patch notes: what each Champions regulation added and changed, worked out from Pokémon Showdown's
// data.
//
// A snapshot is what was legal in a regulation and how it worked: Pokémon (with their stats,
// abilities and moves), Mega Evolutions, items, moves and abilities. Past regulations' snapshots are
// kept in state/regulations/<REG>.json, taken from Showdown as it was on the regulation's last day
// (tools/regulation-snapshot.mjs for the ones before this existed; update.mjs keeps later ones). The
// current regulation's is today's. A regulation's notes are the difference from the one before it.

import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../lib.mjs';
import {buildDex, describe} from './legality.mjs';

export const SNAPSHOT_DIR = path.join(ROOT, 'state', 'regulations');
const INFO_FILE = path.join(SNAPSHOT_DIR, 'info.json');
// What a move's balance can change in (chances: of its secondary effects, e.g. Rock Slide's flinch).
const MOVE_FIELDS = ['type', 'category', 'bp', 'acc', 'pp', 'priority', 'target', 'chances', 'critRatio', 'multihit', 'drain', 'recoil', 'heal'];
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

// ---- Snapshots ----

/** PP as the game shows it: Champions gives every move with PP Ups (base / 5 + 1) * 4 (12 for 10). */
const gamePp = move => (move.noPPBoosts ? move.pp : (move.pp / 5 + 1) * 4);

/** A regulation's snapshot, from buildDex's result (dex) and Showdown's data for the format (simDex). */
export function snapshotOf(dex, simDex, meta) {
  // Only what a legal Pokémon can use: Showdown lists every move and ability it knows.
  const usableMoves = new Set(Object.values(dex.species).flatMap(s => s.moves));
  const usableAbilities = new Set([...Object.values(dex.species).flatMap(s => s.abilities), ...Object.values(dex.formes).map(f => f.ability)]);
  const moves = {};
  for (const [name, m] of Object.entries(dex.moves)) {
    if (!usableMoves.has(name)) continue;
    const move = simDex.moves.get(name);
    const secondaries = move.secondaries || (move.secondary ? [move.secondary] : []);
    moves[name] = {
      type: m.type, category: m.category, bp: m.bp, acc: m.acc, pp: gamePp(move), priority: move.priority, target: move.target,
      chances: secondaries.length ? secondaries.map(s => s.chance ?? 100) : null, critRatio: move.critRatio || 1,
      multihit: move.multihit || null, drain: move.drain || null, recoil: move.recoil || null, heal: move.heal || null,
      ...describe(simDex, 'Moves', move),
    };
  }
  const abilities = Object.fromEntries(Object.keys(dex.abilities).filter(name => usableAbilities.has(name))
    .map(name => [name, describe(simDex, 'Abilities', simDex.abilities.get(name))]));
  const items = Object.fromEntries(Object.entries(dex.items).map(([name, item]) => [name, {
    formats: item.formats, ...describe(simDex, 'Items', simDex.items.get(name)), ...(item.megaStone ? {megaStone: item.megaStone} : {}),
  }]));
  const species = Object.fromEntries(Object.entries(dex.species).map(([name, s]) => [name, {
    formats: s.formats, types: s.types, stats: s.stats, abilities: s.abilities, moves: [...s.moves].sort(), sprite: s.sprite,
    ...(s.megas ? {megas: s.megas} : {}),
  }]));
  const formes = Object.fromEntries(Object.entries(dex.formes).map(([name, f]) => [name, {
    base: f.base, item: f.item, types: f.types, stats: f.stats, ability: f.ability, sprite: f.sprite,
  }]));
  return {version: 1, ...meta, formats: dex.formats, species, formes, items, moves, abilities};
}

export function readSnapshots() {
  if (!fs.existsSync(SNAPSHOT_DIR)) return [];
  return fs.readdirSync(SNAPSHOT_DIR)
    .filter(f => /^[A-Z]+-[A-Z]+\.json$/.test(f))
    .map(f => JSON.parse(fs.readFileSync(path.join(SNAPSHOT_DIR, f), 'utf8')));
}

export function writeSnapshot(snapshot) {
  fs.mkdirSync(SNAPSHOT_DIR, {recursive: true});
  const file = path.join(SNAPSHOT_DIR, `${snapshot.regulation}.json`);
  fs.writeFileSync(file, JSON.stringify(snapshot) + '\n');
  return file;
}

/**
 * After a regulation change, keeps the regulation that just ended (state/regulations/<previous>.json):
 * yesterday's snapshot of it (the daily workflow caches it), or else Showdown's format for it if
 * Showdown still has one (marked approximate: Showdown may already run it with the new data).
 * Returns the file written, or null.
 */
export function keepPreviousRegulation({info, sim, cacheFile}) {
  if (!info.previous || fs.existsSync(path.join(SNAPSHOT_DIR, `${info.previous}.json`))) return null;
  let snapshot = null;
  try {
    const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
    if (cached.regulation === info.previous) snapshot = cached;
  } catch (err) { /* no cached snapshot */ }
  if (!snapshot && info.previousFormats) {
    try {
      const {dex, simDex} = buildDex(sim, info.previousFormats);
      // It began when the newest regulation kept before it ended.
      const before = readSnapshots().filter(x => x.end && x.end <= info.since).sort((a, b) => a.end.localeCompare(b.end)).at(-1);
      snapshot = snapshotOf(dex, simDex, {regulation: info.previous, start: before?.end || null, previous: before?.regulation || null,
        approximate: true, takenAt: new Date().toISOString()});
    } catch (err) {
      console.warn(`WARNING: no data for Reg ${info.previous} on Showdown: ${err.message}`);
    }
  }
  if (!snapshot) {
    console.warn(`WARNING: Reg ${info.previous} could not be kept; the patch notes for Reg ${info.regulation} will be incomplete.`);
    return null;
  }
  snapshot.end = info.since;
  const file = writeSnapshot(snapshot);
  console.log(`Patch notes: kept Reg ${info.previous}${snapshot.approximate ? ' (approximate: from Showdown\'s format)' : ''}`);
  return file;
}

// ---- Differences ----

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sortByName = list => list.sort((a, b) => a.name.localeCompare(b.name));

/**
 * The short description, if it changed: {from, to} or null. Text missing on either side doesn't count
 * (some Showdown versions have none); the long ones aren't compared, Showdown rewords them often.
 */
function textChange(a, b) {
  if (!a.desc || !b.desc || wording(a.desc) === wording(b.desc)) return null;
  return {from: a.desc, to: b.desc};
}

/**
 * Text without what Showdown rewords over time: "1.5x" / "1.5×", "X*50" / "X × 50", spacing, and the
 * weather names ("Sunny Day" / "Sun", "Rain Dance" / "Rain").
 */
const wording = text => text.toLowerCase().replace(/sunny day/g, 'sun').replace(/rain dance/g, 'rain')
  .replace(/[×*]/g, 'x').replace(/\s+/g, '');

/** Keys in b and not a, in a and not b, in both. */
function keyDiff(a, b) {
  return {
    added: Object.keys(b).filter(k => !(k in a)),
    removed: Object.keys(a).filter(k => !(k in b)),
    both: Object.keys(b).filter(k => k in a),
  };
}

const statChanges = (a, b) => {
  const stats = STATS.filter(s => a[s] !== b[s]);
  return stats.length ? Object.fromEntries(stats.map(s => [s, {from: a[s], to: b[s]}])) : null;
};

/** {move: [Pokémon]} as a sorted list [{name, pokemon}]. */
const byMove = map => sortByName([...map].map(([name, pokemon]) => ({name, pokemon: pokemon.sort()})));

/**
 * What changed from one regulation's snapshot (prev) to the next (cur): what was added and removed,
 * changes to moves / abilities / items / Pokémon / Megas, and movepool changes by move (Pokémon that
 * learn a move now or no longer; a move new to the game lists its learners itself).
 */
export function diffSnapshots(prev, cur) {
  const species = keyDiff(prev.species, cur.species);
  const formes = keyDiff(prev.formes, cur.formes);
  const items = keyDiff(prev.items, cur.items);
  const moves = keyDiff(prev.moves, cur.moves);
  const abilities = keyDiff(prev.abilities, cur.abilities);
  const learners = (snapshot, move) => Object.entries(snapshot.species).filter(([, s]) => s.moves.includes(move)).map(([n]) => n).sort();

  const out = {
    added: {
      pokemon: sortByName(species.added.map(name => ({name, formats: cur.species[name].formats, sprite: cur.species[name].sprite}))),
      megas: sortByName(formes.added.map(name => ({name, base: cur.formes[name].base, item: cur.formes[name].item, sprite: cur.formes[name].sprite}))),
      items: sortByName(items.added.filter(name => !cur.items[name].megaStone).map(name => ({name, formats: cur.items[name].formats, desc: cur.items[name].desc}))),
      moves: sortByName(moves.added.map(name => ({name, ...pick(cur.moves[name], MOVE_FIELDS), desc: cur.moves[name].desc, learnedBy: learners(cur, name)}))),
      abilities: sortByName(abilities.added.map(name => ({name, desc: cur.abilities[name].desc}))),
    },
    removed: {
      pokemon: sortByName(species.removed.map(name => ({name, formats: prev.species[name].formats, sprite: prev.species[name].sprite}))),
      megas: sortByName(formes.removed.map(name => ({name, base: prev.formes[name].base, sprite: prev.formes[name].sprite}))),
      items: sortByName(items.removed.filter(name => !prev.items[name].megaStone).map(name => ({name}))),
      moves: sortByName(moves.removed.map(name => ({name, learnedBy: learners(prev, name)}))),
      abilities: sortByName(abilities.removed.map(name => ({name}))),
    },
    changed: {moves: [], abilities: [], items: [], pokemon: [], megas: []},
    movepools: {added: [], removed: []},
  };

  for (const name of moves.both) {
    const a = prev.moves[name], b = cur.moves[name];
    const fields = MOVE_FIELDS.filter(f => !same(a[f], b[f])).map(field => ({field, from: a[field], to: b[field]}));
    const text = textChange(a, b);
    if (fields.length || text) out.changed.moves.push({name, type: b.type, category: b.category, fields, ...(text ? {text} : {})});
  }
  for (const name of abilities.both) {
    const text = textChange(prev.abilities[name], cur.abilities[name]);
    if (text) out.changed.abilities.push({name, text});
  }
  for (const name of items.both) {
    const a = prev.items[name], b = cur.items[name];
    const text = textChange(a, b);
    const formats = same([...a.formats].sort(), [...b.formats].sort()) ? null : {from: a.formats, to: b.formats};
    if (text || formats) out.changed.items.push({name, ...(text ? {text} : {}), ...(formats ? {formats} : {})});
  }
  // Movepools: only moves in the game before and after (a new move lists its learners; a removed one
  // is gone for everyone), and only Pokémon in both regulations.
  const gained = new Map(), lost = new Map();
  const add = (map, move, pokemon) => (map.get(move) || map.set(move, []).get(move)).push(pokemon);
  for (const name of species.both) {
    const a = prev.species[name], b = cur.species[name];
    const change = {name, sprite: b.sprite};
    if (!same([...a.formats].sort(), [...b.formats].sort())) change.formats = {from: a.formats, to: b.formats};
    if (!same(a.types, b.types)) change.types = {from: a.types, to: b.types};
    const stats = statChanges(a.stats, b.stats);
    if (stats) change.stats = stats;
    const gainedAbilities = b.abilities.filter(x => !a.abilities.includes(x));
    const lostAbilities = a.abilities.filter(x => !b.abilities.includes(x));
    if (gainedAbilities.length || lostAbilities.length) change.abilities = {added: gainedAbilities, removed: lostAbilities};
    if (Object.keys(change).length > 2) out.changed.pokemon.push(change);
    const had = new Set(a.moves), has = new Set(b.moves);
    for (const move of b.moves) if (!had.has(move) && move in prev.moves) add(gained, move, name);
    for (const move of a.moves) if (!has.has(move) && move in cur.moves) add(lost, move, name);
  }
  out.movepools = {added: byMove(gained), removed: byMove(lost)};
  for (const name of formes.both) {
    const a = prev.formes[name], b = cur.formes[name];
    const change = {name, base: b.base, sprite: b.sprite};
    if (!same(a.types, b.types)) change.types = {from: a.types, to: b.types};
    const stats = statChanges(a.stats, b.stats);
    if (stats) change.stats = stats;
    if (a.ability !== b.ability) change.ability = {from: a.ability, to: b.ability};
    if (Object.keys(change).length > 3) out.changed.megas.push(change);
  }
  for (const list of Object.values(out.changed)) sortByName(list);
  return out;
}

const pick = (obj, keys) => Object.fromEntries(keys.map(k => [k, obj[k]]));

/** How many Pokémon (per format), Megas and items a regulation allows. */
function roster(snapshot) {
  const count = format => Object.values(snapshot.species).filter(s => s.formats.includes(format)).length;
  return {
    Doubles: count('Doubles'), Singles: count('Singles'), megas: Object.keys(snapshot.formes).length,
    items: Object.values(snapshot.items).filter(i => !i.megaStone).length,
  };
}

// ---- The notes ----

/**
 * Every regulation, newest first: {regulation, start, end, version, links, current, roster, changes}.
 * The first one has no changes, only its roster (pokemon / megas / items, by name). A regulation whose
 * previous one wasn't kept has `missing: <that regulation>` instead of changes: comparing it with an
 * older one would show two regulations' changes as one.
 */
export function buildPatchNotes({current, info}) {
  const curated = fs.existsSync(INFO_FILE) ? JSON.parse(fs.readFileSync(INFO_FILE, 'utf8')) : {};
  const snapshots = readSnapshots().filter(s => s.regulation !== current.regulation);
  const startOf = s => s.start || curated[s.regulation]?.start || '';
  // When a start isn't known, the end still puts it in order (every kept regulation has one).
  const when = s => startOf(s) || s.end || curated[s.regulation]?.end || '';
  snapshots.sort((a, b) => when(a).localeCompare(when(b)) || a.regulation.localeCompare(b.regulation));
  const all = [...snapshots, current];
  const regulations = all.map((snapshot, i) => {
    const known = curated[snapshot.regulation] || {};
    const entry = {
      regulation: snapshot.regulation,
      start: known.start || snapshot.start || null,
      end: known.end || snapshot.end || (all[i + 1] ? startOf(all[i + 1]) || null : null),
      version: known.version || null,
      links: known.links || [],
      current: snapshot === current,
      approximate: !!snapshot.approximate,
      roster: roster(snapshot),
    };
    if (i === 0) {
      entry.first = {
        pokemon: Object.entries(snapshot.species).map(([name, s]) => ({name, formats: s.formats, sprite: s.sprite})),
        megas: Object.entries(snapshot.formes).map(([name, f]) => ({name, base: f.base, item: f.item, sprite: f.sprite})),
        items: Object.entries(snapshot.items).filter(([, it]) => !it.megaStone).map(([name, it]) => ({name, formats: it.formats, desc: it.desc})),
      };
      for (const list of Object.values(entry.first)) sortByName(list);
    } else if (snapshot.previous && snapshot.previous !== all[i - 1].regulation) {
      entry.missing = snapshot.previous;
    } else {
      entry.changes = diffSnapshots(all[i - 1], snapshot);
    }
    return entry;
  });
  return {regulation: info.regulation, regulations: regulations.reverse()};
}
