// Shared data access for the team builder (and, later, the calc's team features):
// legality (dex.json) and usage sets (usage.json), generated daily by tools/data/update.mjs.

export const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
export const STAT_LABEL = {hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};

// Type colours (the usual in-game palette): move chips on the Teams page, the patch notes.
export const TYPE_COLOR = {
  Normal: '#9fa19f', Fire: '#e62829', Water: '#2980ef', Electric: '#fac000', Grass: '#3fa129', Ice: '#3dcef3',
  Fighting: '#ff8000', Poison: '#9141cb', Ground: '#915121', Flying: '#81b9ef', Psychic: '#ef4179', Bug: '#91a119',
  Rock: '#afa981', Ghost: '#704170', Dragon: '#5060e1', Dark: '#624d4e', Steel: '#60a1b8', Fairy: '#ef70ef',
};

export const MAX_STAT_SP = 32;
export const MAX_TOTAL_SP = 66;
export const FORMAT_LABEL = {Doubles: 'VGC', Singles: 'BSS'};

export const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export let dex = null;
export let usage = null;
const byId = {species: {}, items: {}, moves: {}, abilities: {}, natures: {}};

export async function loadData(base = './ext/data/') {
  const [d, u] = await Promise.all([
    fetch(base + 'dex.json').then(r => r.json()),
    fetch(base + 'usage.json').then(r => r.json()),
  ]);
  dex = d;
  usage = u;
  for (const name of Object.keys(dex.species)) byId.species[toID(name)] = name;
  for (const name of Object.keys(dex.formes)) byId.species[toID(name)] = name;
  for (const kind of ['items', 'moves', 'abilities', 'natures']) {
    for (const name of Object.keys(dex[kind])) byId[kind][toID(name)] = name;
  }
  return {dex, usage};
}

/** Canonical name for something the user typed or imported, or null if Champions doesn't have it. */
export function canonical(kind, name) {
  return byId[kind][toID(name)] || null;
}

/** A species or Mega forme name -> {species: team species, forme: Mega forme or null}. */
export function resolveSpecies(name) {
  const found = canonical('species', name);
  if (!found) return null;
  const forme = dex.formes[found];
  return forme ? {species: forme.base, forme: found} : {species: found, forme: null};
}

/** The battle forme a team slot turns into: its Mega forme if it holds its Mega Stone. */
export function battleForme(set) {
  const mega = set.item && dex.items[set.item]?.megaStone?.[set.species];
  return mega && dex.formes[mega] ? mega : set.species;
}

export function speciesInfo(name) {
  return dex.species[name] || null;
}

/** Sprite URLs to try in order: Showdown doesn't have every new Mega in every sprite set yet. */
export function spriteUrls(name) {
  const forme = dex.formes[name];
  const info = dex.species[name] || forme;
  const id = info ? info.sprite : toID(name);
  const base = 'https://play.pokemonshowdown.com/sprites/';
  const urls = [`${base}gen5/${id}.png`, `${base}ani/${id}.gif`];
  if (forme) urls.push(`${base}gen5/${dex.species[forme.base].sprite}.png`);
  return urls;
}

/** Level 50 stat in Champions: HP = base + SP + 75; others = floor(nature * (base + SP + 20)). */
export function calcStat(stat, base, sp, nature) {
  if (stat === 'hp') return base + sp + 75;
  const n = dex.natures[nature] || {};
  const mult = n.plus === stat ? 1.1 : n.minus === stat ? 0.9 : 1;
  return Math.floor((base + sp + 20) * mult);
}

export function natureLabel(name) {
  const n = dex.natures[name];
  if (!n || !n.plus) return name;
  return `${name} (+${STAT_LABEL[n.plus]}, -${STAT_LABEL[n.minus]})`;
}

/** Usage entries for a team species in a format: the species itself and its Mega formes. */
export function usageFor(species, format) {
  const pokemon = usage.formats[format]?.pokemon || {};
  return Object.entries(pokemon)
    .filter(([name]) => name === species || dex.formes[name]?.base === species)
    .map(([name, entry]) => ({name, ...entry}));
}

/** Tournament sets (Doubles) for a team species and its Mega formes, most used first. */
export function realFor(species, format) {
  const pokemon = usage.formats[format]?.real?.pokemon || {};
  return Object.entries(pokemon)
    .filter(([name]) => name === species || dex.formes[name]?.base === species)
    .flatMap(([name, entries]) => entries.map(entry => ({name, ...entry})))
    .sort((a, b) => b.teams - a.teams);
}

export function realInfo(format) {
  return usage.formats[format]?.real || null;
}

export function usageList(format) {
  return Object.entries(usage.formats[format]?.pokemon || {}).map(([name, entry]) => ({name, ...entry}));
}
