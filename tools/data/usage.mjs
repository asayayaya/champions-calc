// Builds the "Usage Composite" set for every Pokémon with meaningful usage, per format:
// the most common item, ability, 4 moves, and nature + SP spread.
//
// Sources (SPEC.md):
//   - Pikalytics (daily, current regulation, top 50): item / ability / moves / usage %.
//     It has no spreads, and no BSS data for every regulation.
//   - Smogon monthly ladder stats (chaos JSON, 1630+, or 1500+ when 1630 is thin): everything,
//     including nature + SP spreads; used for spreads and for anything Pikalytics lacks.
//   - While the current regulation has no data for a Pokémon, the previous regulation's set is
//     used if it's still legal, marked with `regulation` = previous.

const PIKALYTICS = 'https://www.pikalytics.com/ai/pokedex/';
const SMOGON = 'https://www.smogon.com/stats/';
const USER_AGENT = 'champions-calc (personal damage calculator; one fetch per day)';
const MIN_USAGE = 1; // percent
const MIN_BATTLES_1630 = 3000;
const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, as = 'text') {
  const res = await fetch(url, {headers: {'User-Agent': USER_AGENT}});
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return as === 'json' ? res.json() : res.text();
}

// ---------- Pikalytics ----------

function parseBulletList(md, heading) {
  const start = md.indexOf(`## ${heading}`);
  if (start < 0) return [];
  const rows = [];
  for (const line of md.slice(start).split('\n').slice(1)) {
    if (line.startsWith('## ')) break;
    const m = /^- \*\*(.+?)\*\*: ([\d.]+|undefined)%/.exec(line);
    // Pikalytics prints "undefined%" when a Mega forme has only one possible ability/item.
    if (m) rows.push([m[1], m[2] === 'undefined' ? 100 : Number(m[2])]);
  }
  return rows;
}

async function fetchPikalytics(formatId) {
  const index = await get(PIKALYTICS + formatId);
  if (!index) return null;
  const updated = /\*\*Data Updated\*\*: (\S+)/.exec(index)?.[1] || null;
  const species = [...index.matchAll(/^\| \d+ \| \*\*(.+?)\*\* \| ([\d.]+)% \|/gm)]
    .map(([, name, usage]) => ({name, usage: Number(usage)}));
  if (!species.length) throw new Error(`Pikalytics ${formatId}: usage table not found (page layout changed?)`);

  const pokemon = {};
  for (const {name, usage} of species) {
    if (usage < MIN_USAGE) continue;
    await sleep(400);
    const md = await get(`${PIKALYTICS}${formatId}/${encodeURIComponent(name)}`);
    if (!md) continue;
    pokemon[name] = {
      usage,
      moves: parseBulletList(md, 'Common Moves'),
      abilities: parseBulletList(md, 'Common Abilities'),
      items: parseBulletList(md, 'Common Items'),
    };
  }
  return {source: {name: 'Pikalytics', format: formatId, updated}, pokemon};
}

// ---------- Smogon ----------

function recentMonths(count) {
  const months = [];
  const d = new Date();
  for (let i = 1; i <= count; i++) {
    const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1));
    months.push(m.toISOString().slice(0, 7));
  }
  return months;
}

// Memoized: the real-set builder (realsets.mjs) reuses the same stats for its SP estimates.
const smogonCache = new Map();
export function fetchSmogon(formatId, dex) {
  if (!smogonCache.has(formatId)) smogonCache.set(formatId, fetchSmogonUncached(formatId, dex));
  return smogonCache.get(formatId);
}

export function parseSpread(spread) {
  const m = /^(\w+):(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/.exec(spread || '');
  if (!m) return null;
  return {nature: m[1], sps: Object.fromEntries(STATS.map((s, i) => [s, Number(m[i + 2])]))};
}

async function fetchSmogonUncached(formatId, dex) {
  for (const month of recentMonths(4)) {
    let cutoff = 1630;
    let chaos = await get(`${SMOGON}${month}/chaos/${formatId}-1630.json`, 'json');
    if (!chaos) continue;
    if (chaos.info['number of battles'] < MIN_BATTLES_1630) {
      cutoff = 1500;
      chaos = (await get(`${SMOGON}${month}/chaos/${formatId}-1500.json`, 'json')) || chaos;
    }
    // Everything, even below MIN_USAGE: tournament sets still look up their spreads here. The cutoff
    // applies to which Pokémon get a Usage Composite set (buildUsage).
    const pokemon = {};
    for (const [name, d] of Object.entries(chaos.data)) {
      const usage = d.usage * 100;
      const count = Object.values(d.Abilities).reduce((a, b) => a + b, 0) || 1;
      const ranked = (weights, resolve) => Object.entries(weights)
        .map(([id, w]) => [resolve(id), (w / count) * 100])
        .filter(([n]) => n)
        .sort((a, b) => b[1] - a[1]);
      pokemon[name] = {
        usage,
        moves: ranked(d.Moves, id => dex.moves.get(id).exists && dex.moves.get(id).name),
        abilities: ranked(d.Abilities, id => dex.abilities.get(id).exists && dex.abilities.get(id).name),
        items: ranked(d.Items, id => dex.items.get(id).exists && dex.items.get(id).name),
        spreads: ranked(d.Spreads, id => id),
      };
    }
    return {
      source: {name: 'Smogon', format: formatId, month, cutoff, battles: chaos.info['number of battles']},
      pokemon,
    };
  }
  return null;
}

// ---------- Composite sets ----------

/** Legal facts for a Pokémon name as it appears in usage stats (may be a Mega forme). */
function legalInfo(name, ourDex, format) {
  const forme = ourDex.formes[name];
  const species = ourDex.species[forme ? forme.base : name];
  if (!species || !species.formats.includes(format)) return null;
  return {species, forme};
}

function composite(name, lists, spread, ourDex, format) {
  const legal = legalInfo(name, ourDex, format);
  if (!legal) return null;
  const {species, forme} = legal;
  const learnable = new Set(species.moves);
  const moves = lists.moves.map(([m]) => m).filter(m => learnable.has(m)).slice(0, 4);
  const item = forme ? forme.item :
    lists.items.map(([i]) => i).find(i => ourDex.items[i]?.formats.includes(format) && !ourDex.items[i].megaStone) || '';
  const ability = forme ? forme.ability :
    lists.abilities.map(([a]) => a).find(a => species.abilities.includes(a)) || species.abilities[0];
  const set = {species: name, item, ability, moves};
  if (spread) Object.assign(set, spread);
  return set;
}

// Natures that raise / lower Speed (game data; everything else is neutral for Speed).
const SPEED_NATURE = {Timid: '+', Hasty: '+', Jolly: '+', Naive: '+', Brave: '-', Relaxed: '-', Quiet: '-', Sassy: '-'};

/** Every spread grouped by what decides Speed (nature's Speed effect + Speed SPs): [[nature, speSP, share]],
 *  most common first, with the group's most common nature. The Speed Tiers page turns these into Speeds. */
function speedGroups(spreadRows, n = 6) {
  const groups = new Map();
  for (const [spread, pct] of spreadRows) {
    const {nature, sps} = parseSpread(spread) || {};
    if (!nature) continue;
    const key = `${SPEED_NATURE[nature] || '='}${sps.spe}`;
    const group = groups.get(key) || {nature, spe: sps.spe, share: 0, best: 0};
    group.share += pct;
    if (pct > group.best) Object.assign(group, {nature, best: pct});
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => b.share - a.share).slice(0, n)
    .map(g => [g.nature, g.spe, Math.round(g.share * 10) / 10]);
}

const top = (rows, n) => rows.slice(0, n).map(([name, pct]) => [name, Math.round(pct * 10) / 10]);

// Pikalytics files Mega users under the base species (Charizard: 98.7% Charizardite Y), while Smogon
// and the calc list each Mega forme separately. Split them: one entry per Mega Stone held by at
// least 20% of that species, plus the base forme if at least 20% hold no Mega Stone.
const MEGA_SPLIT_MIN = 20;
function splitMegas(pokemon, ourDex) {
  const out = {};
  for (const [name, lists] of Object.entries(pokemon)) {
    let rest = 100;
    for (const [item, pct] of lists.items) {
      const forme = ourDex.items[item]?.megaStone?.[name];
      if (!forme || !ourDex.formes[forme]) continue;
      rest -= pct;
      if (pct >= MEGA_SPLIT_MIN) out[forme] = {...lists, usage: lists.usage * pct / 100};
    }
    if (rest >= MEGA_SPLIT_MIN) {
      out[name] = {
        ...lists,
        usage: lists.usage * rest / 100,
        items: lists.items.filter(([i]) => !ourDex.items[i]?.megaStone),
      };
    }
  }
  for (const [name, lists] of Object.entries(out)) if (lists.usage < MIN_USAGE) delete out[name];
  return out;
}

/** Pikalytics' lists, with Smogon's for any list Pikalytics came back without (e.g. its page changed). */
function mergeLists(name, pika, smogon) {
  if (!pika) return smogon;
  const out = {...pika};
  for (const key of ['moves', 'items', 'abilities']) {
    if (!pika[key]?.length && smogon?.[key]?.length) {
      console.warn(`WARNING: Pikalytics has no ${key} for ${name}; using Smogon's`);
      out[key] = smogon[key];
    }
  }
  return out;
}

export async function buildUsage(sim, ourDex, info) {
  const dex = sim.Dex.mod('champions');
  const result = {};

  for (const format of ['Doubles', 'Singles']) {
    const currentId = info.formats[format];
    const previousId = info.previousFormats?.[format];
    // Pikalytics has no official API; if it fails, fall back to Smogon instead of failing the update.
    let pika = null;
    try {
      pika = await fetchPikalytics(currentId);
    } catch (err) {
      console.warn(`WARNING: Pikalytics unavailable for ${currentId}, using Smogon only: ${err.message}`);
    }
    if (pika) pika.pokemon = splitMegas(pika.pokemon, ourDex);
    const current = await fetchSmogon(currentId, dex);
    const previous = previousId ? await fetchSmogon(previousId, dex) : null;

    const pokemon = {};
    const names = new Set([
      ...Object.keys(pika?.pokemon || {}),
      ...Object.entries(current?.pokemon || {}).filter(([, l]) => l.usage >= MIN_USAGE).map(([n]) => n),
    ]);
    for (const name of names) {
      const lists = mergeLists(name, pika?.pokemon[name], current?.pokemon[name]);
      const spreadRows = current?.pokemon[name]?.spreads || previous?.pokemon[name]?.spreads || [];
      const spreadFrom = current?.pokemon[name]?.spreads ? info.regulation :
        previous?.pokemon[name]?.spreads ? info.previous : null;
      const set = composite(name, lists, parseSpread(spreadRows[0]?.[0]), ourDex, format);
      if (!set) continue;
      pokemon[name] = {
        usage: Math.round(lists.usage * 100) / 100,
        regulation: info.regulation,
        source: pika?.pokemon[name] ? 'Pikalytics' : 'Smogon',
        spreadFrom,
        set,
        top: {moves: top(lists.moves, 10), items: top(lists.items, 6), abilities: top(lists.abilities, 3), spreads: top(spreadRows, 5),
          speeds: speedGroups(spreadRows)},
      };
    }
    // Gap: Pokémon with no current-regulation data yet keep last regulation's set, if still legal.
    for (const [name, lists] of Object.entries(previous?.pokemon || {})) {
      if (pokemon[name] || lists.usage < MIN_USAGE) continue;
      const set = composite(name, lists, parseSpread(lists.spreads[0]?.[0]), ourDex, format);
      if (!set) continue;
      pokemon[name] = {
        usage: Math.round(lists.usage * 100) / 100,
        regulation: info.previous,
        source: 'Smogon',
        spreadFrom: lists.spreads.length ? info.previous : null,
        set,
        top: {moves: top(lists.moves, 10), items: top(lists.items, 6), abilities: top(lists.abilities, 3), spreads: top(lists.spreads, 5),
          speeds: speedGroups(lists.spreads)},
      };
    }

    const sorted = Object.fromEntries(Object.entries(pokemon).sort((a, b) =>
      (a[1].regulation === info.regulation ? 0 : 1) - (b[1].regulation === info.regulation ? 0 : 1) ||
      b[1].usage - a[1].usage));
    result[format] = {
      format, formatId: currentId, regulation: info.regulation,
      sources: {pikalytics: pika?.source || null, smogon: current?.source || null, previous: previous?.source || null},
      pokemon: sorted,
    };
    console.log(`${format}: ${Object.keys(sorted).length} usage sets ` +
      `(Pikalytics ${pika ? Object.keys(pika.pokemon).length : 'n/a'}, ` +
      `Smogon ${current ? current.source.month : 'n/a'}, previous ${previous ? previous.source.month : 'n/a'})`);
  }
  return result;
}
