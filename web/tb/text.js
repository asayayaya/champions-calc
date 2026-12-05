// Showdown / PokePaste team text, Champions flavour: the "EVs:" line holds Stat Points (0-32),
// exactly like Pokémon Showdown's own Champions export.

import {STATS, STAT_LABEL, canonical, dex, resolveSpecies} from './data.js';
import {emptySet, emptySps} from './store.js';

const LABEL_TO_STAT = Object.fromEntries(Object.entries(STAT_LABEL).map(([s, l]) => [l.toLowerCase(), s]));

export function exportSet(set) {
  const lines = [];
  let first = set.nickname && set.nickname !== set.species ? `${set.nickname} (${set.species})` : set.species;
  if (set.item) first += ` @ ${set.item}`;
  lines.push(first);
  if (set.ability) lines.push(`Ability: ${set.ability}`);
  const sps = STATS.filter(s => set.sps[s]).map(s => `${set.sps[s]} ${STAT_LABEL[s]}`);
  if (sps.length) lines.push(`EVs: ${sps.join(' / ')}`);
  if (set.nature) lines.push(`${set.nature} Nature`);
  for (const move of set.moves) if (move) lines.push(`- ${move}`);
  return lines.join('\n');
}

export function exportTeam(team) {
  return team.slots.map(exportSet).join('\n\n') + '\n';
}

/** Old EV values (0-252) -> Stat Points, the same way the Smogon calc converts them. */
function evToSp(ev) {
  return ev === 4 ? 1 : Math.ceil(ev / 8);
}

function parseSet(block, warnings) {
  const lines = block.split('\n').map(l => l.trim()).filter(Boolean);
  if (!lines.length) return null;
  const set = emptySet();
  set.nature = '';

  // "Nickname (Species) (F) @ Item" with every part but Species optional
  let [head, item] = lines[0].split(/\s+@\s+/);
  head = head.replace(/\s+\((M|F)\)$/, '').trim();
  const named = /^(.*?)\s*\(([^()]+)\)$/.exec(head);
  const speciesText = named ? named[2] : head;
  const resolved = resolveSpecies(speciesText);
  if (resolved) {
    set.species = resolved.species;
    // A Mega forme written as the species: hold its Mega Stone instead.
    if (resolved.forme && !item) item = dex.formes[resolved.forme].item;
  } else {
    set.species = speciesText;
    warnings.push(`${speciesText} is not in Pokémon Champions.`);
  }
  if (named) set.nickname = named[1];
  if (item) set.item = canonical('items', item) || item;

  let evs = null;
  let moveIndex = 0;
  for (const line of lines.slice(1)) {
    let m;
    if ((m = /^Ability:\s*(.+)$/i.exec(line))) {
      set.ability = canonical('abilities', m[1]) || m[1];
    } else if ((m = /^EVs:\s*(.+)$/i.exec(line))) {
      evs = emptySps();
      for (const part of m[1].split('/')) {
        const pm = /^\s*(\d+)\s+([A-Za-z]+)\s*$/.exec(part);
        const stat = pm && LABEL_TO_STAT[pm[2].toLowerCase()];
        if (stat) evs[stat] = Number(pm[1]);
      }
    } else if ((m = /^(\w+)\s+Nature$/i.exec(line))) {
      set.nature = canonical('natures', m[1]) || m[1];
    } else if ((m = /^[-~]\s*(.+)$/.exec(line))) {
      if (moveIndex < 4) set.moves[moveIndex++] = canonical('moves', m[1]) || m[1];
    }
    // Level, IVs, Tera Type, Shiny, Happiness...: not used in Champions, ignored.
  }
  if (evs) {
    if (STATS.some(s => evs[s] > 32)) {
      for (const s of STATS) evs[s] = evToSp(evs[s]);
      warnings.push(`${set.species}: converted EVs to Stat Points.`);
    }
    set.sps = evs;
  }
  if (!set.nature) set.nature = 'Hardy';
  return set;
}

/** Parses one or more sets. Returns {sets, warnings}. */
export function parseTeam(text) {
  const warnings = [];
  const blocks = String(text).replace(/\r\n?/g, '\n').split(/\n\s*\n/);
  const sets = blocks.map(b => parseSet(b, warnings)).filter(Boolean);
  if (sets.length > 6) warnings.push(`Only the first 6 of ${sets.length} Pokémon were kept.`);
  return {sets: sets.slice(0, 6), warnings};
}

// ---- PokePaste ----

export function pokepasteId(url) {
  const m = /pokepast\.es\/([0-9a-f]{8,})/i.exec(String(url));
  return m ? m[1] : null;
}

export async function fetchPokepaste(url) {
  const id = pokepasteId(url);
  if (!id) throw new Error('That is not a pokepast.es link.');
  const res = await fetch(`https://pokepast.es/${id}/json`);
  if (!res.ok) throw new Error(`PokePaste returned HTTP ${res.status}.`);
  return res.json(); // {title, author, notes, paste}
}

/** Opens pokepast.es in a new tab with this team already pasted (their site creates the link). */
export function exportToPokepaste(team) {
  const form = document.createElement('form');
  form.method = 'POST';
  form.action = 'https://pokepast.es/create';
  form.target = '_blank';
  const fields = {paste: exportTeam(team), title: team.name, author: '', notes: team.notes || ''};
  for (const [name, value] of Object.entries(fields)) {
    const input = document.createElement('textarea');
    input.name = name;
    input.value = value;
    form.appendChild(input);
  }
  form.style.display = 'none';
  document.body.appendChild(form);
  form.submit();
  form.remove();
}
