// What is wrong with a set or team under the current regulation. Problems are warnings only:
// nothing here stops you from saving (SPEC.md).

import {FORMAT_LABEL, MAX_STAT_SP, MAX_TOTAL_SP, STATS, STAT_LABEL, dex} from './data.js';

/** The Mega forme this set turns into (it holds its own Mega Stone), or null. */
export function megaForme(set) {
  const stone = set.item && dex.items[set.item];
  const forme = stone && stone.megaStone && dex.formes[stone.megaStone];
  return forme && forme.base === set.species ? forme : null;
}

/**
 * Abilities a set may list. Holding its Mega Stone, it may also list the Mega's ability, as
 * Pokémon Showdown's Champions validator allows (and as most Champions pastes are written).
 */
export function allowedAbilities(set) {
  const species = dex.species[set.species];
  if (!species) return [];
  const forme = megaForme(set);
  return forme && !species.abilities.includes(forme.ability) ? [...species.abilities, forme.ability] : species.abilities;
}

/** @returns {{field: string, message: string}[]} */
export function setIssues(set, format) {
  const issues = [];
  if (!set.species) return issues;
  const add = (field, message) => issues.push({field, message});
  const reg = `Reg ${dex.regulation} ${FORMAT_LABEL[format]}`;

  const species = dex.species[set.species];
  if (!species) add('species', `${set.species} is not available in Pokémon Champions.`);
  else if (!species.formats.includes(format)) add('species', `${set.species} is not legal in ${reg}.`);

  if (species && set.ability && !allowedAbilities(set).includes(set.ability)) {
    add('ability', `${set.species} can't have ${set.ability}.`);
  }
  if (!set.ability) add('ability', 'No ability chosen.');

  if (set.item) {
    const item = dex.items[set.item];
    if (!item) add('item', `${set.item} is not available in Pokémon Champions.`);
    else if (!item.formats.includes(format)) add('item', `${set.item} is not legal in ${reg}.`);
    else if (item.megaStone && dex.formes[item.megaStone]?.base !== set.species) {
      add('item', `${set.species} can't use ${set.item}.`);
    }
  }

  const moves = set.moves.filter(Boolean);
  if (!moves.length) add('moves', 'No moves chosen.');
  const seen = new Set();
  set.moves.forEach((move, i) => {
    if (!move) return;
    if (!dex.moves[move]) add(`move${i}`, `${move} is not available in Pokémon Champions.`);
    else if (species && !species.moves.includes(move)) add(`move${i}`, `${set.species} can't learn ${move}.`);
    if (seen.has(move)) add(`move${i}`, `${move} is listed twice.`);
    seen.add(move);
  });

  if (!dex.natures[set.nature]) add('nature', `${set.nature} is not a nature.`);

  let total = 0;
  for (const stat of STATS) {
    const sp = set.sps[stat] || 0;
    total += sp;
    if (sp > MAX_STAT_SP || sp < 0) add(`sp-${stat}`, `${STAT_LABEL[stat]} has ${sp} SPs (0–${MAX_STAT_SP} allowed).`);
  }
  if (total > MAX_TOTAL_SP) add('sp-total', `${total} SPs in total (${MAX_TOTAL_SP} allowed).`);
  return issues;
}

/** Team-wide rules: Species Clause, Item Clause, 6 Pokémon. */
export function teamIssues(team) {
  const issues = [];
  const species = {};
  const items = {};
  team.slots.forEach(set => {
    if (!set.species) return;
    const num = dex.species[set.species]?.num ?? set.species;
    (species[num] ||= []).push(set.species);
    if (set.item) (items[set.item] ||= []).push(set.species);
  });
  for (const names of Object.values(species)) {
    if (names.length > 1) issues.push(`Species Clause: ${names.join(' and ')} are the same Pokémon.`);
  }
  for (const [item, names] of Object.entries(items)) {
    if (names.length > 1) issues.push(`Item Clause: ${names.join(' and ')} both hold ${item}.`);
  }
  if (team.slots.length > 6) issues.push(`A team has at most 6 Pokémon (this one has ${team.slots.length}).`);
  return issues;
}

export function teamHasProblems(team) {
  return teamIssues(team).length > 0 || team.slots.some(set => setIssues(set, team.format).length > 0);
}
