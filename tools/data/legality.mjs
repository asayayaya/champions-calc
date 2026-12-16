// Builds dex.json: everything the team builder needs to know about what is legal in the current
// Champions formats, generated with Pokémon Showdown's own team validator.

const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];

function testSet(species, ability, move, item = '') {
  return {
    name: species.name, species: species.name, item: species.requiredItem || item, ability,
    moves: [move], nature: 'Hardy', gender: '', level: 50,
    evs: {hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0},
    ivs: {hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31},
  };
}

/**
 * A move's, item's or ability's description: {desc (short), long}. Showdown keeps them in its text data
 * (with the Champions wording where it differs); older versions had them on the entry itself.
 */
export function describe(dex, table, entry) {
  let text = null;
  try {
    text = dex.loadTextData?.()[table]?.[entry.id] || null;
  } catch (err) { /* no text data in this version */ }
  const mod = text && (text[dex.currentMod] || text.champions);
  const short = entry.shortDesc || mod?.shortDesc || text?.shortDesc || '';
  const long = entry.desc || mod?.desc || text?.desc || '';
  return {desc: short || long, long: long && long !== short ? long : ''};
}

function stats(species) {
  return Object.fromEntries(STATS.map(s => [s, species.baseStats[s]]));
}

export function buildDex(sim, formatIds) {
  const {TeamValidator} = sim;
  const validators = Object.fromEntries(
    Object.entries(formatIds).map(([format, id]) => [format, TeamValidator.get(id)])
  );
  const anyValidator = Object.values(validators)[0];
  const dex = anyValidator.dex;

  const out = {
    formats: Object.fromEntries(Object.entries(validators).map(([f, v]) => [f, {id: v.format.id, name: v.format.name}])),
    natures: {},
    moves: {},
    items: {},
    abilities: {},
    species: {},
    formes: {},
  };

  for (const nature of dex.natures.all()) {
    out.natures[nature.name] = {plus: nature.plus || null, minus: nature.minus || null};
  }

  const legalMoves = dex.moves.all().filter(m => !m.isNonstandard && m.id !== 'struggle');
  for (const move of legalMoves) {
    out.moves[move.name] = {
      type: move.type, category: move.category, bp: move.basePower,
      acc: move.accuracy === true ? null : move.accuracy, desc: describe(dex, 'Moves', move).desc,
    };
  }

  for (const item of dex.items.all()) {
    if (item.isNonstandard) continue;
    const formats = Object.entries(validators)
      .filter(([, v]) => !v.ruleTable.isBanned('item:' + item.id))
      .map(([f]) => f);
    if (!formats.length) continue;
    out.items[item.name] = {desc: describe(dex, 'Items', item).desc, formats};
    // {base species: Mega forme}; one stone can serve several formes (Tatsugirinite: all three Tatsugiri).
    // (Older Showdown versions store one forme name, with the species in megaEvolves.)
    if (item.megaStone) out.items[item.name].megaStone = typeof item.megaStone === 'string' ? {[item.megaEvolves]: item.megaStone} : {...item.megaStone};
  }

  for (const ability of dex.abilities.all()) {
    if (ability.isNonstandard || !ability.exists || ability.num <= 0) continue;
    out.abilities[ability.name] = {desc: describe(dex, 'Abilities', ability).desc};
  }

  const rejected = [];
  for (const species of dex.species.all()) {
    if (species.isNonstandard || species.battleOnly) continue;
    const abilities = Object.values(species.abilities).filter(a => out.abilities[a]);
    if (!abilities.length) continue;
    const moves = legalMoves.filter(m => !anyValidator.checkCanLearn(m, species)).map(m => m.name);
    if (!moves.length) continue;

    const formats = [];
    for (const [format, v] of Object.entries(validators)) {
      const problems = v.validateSet(testSet(species, abilities[0], moves[0]), {});
      if (problems) rejected.push(`${species.name} (${format}): ${problems[0]}`);
      else formats.push(format);
    }
    if (!formats.length) continue;

    const entry = {
      num: species.num, types: species.types, stats: stats(species), abilities, moves,
      sprite: species.spriteid, formats,
      // 'M' / 'F' (one gender only), 'N' (genderless) or 'MF': the screenshot import checks the gender icon.
      gender: species.gender || 'MF',
    };
    if (species.requiredItem) entry.requiredItem = species.requiredItem;

    out.species[species.name] = entry;
  }

  // Mega Evolutions: battle-only formes reached by holding a legal Mega Stone, taken from the stones
  // (a forme's own otherFormes misses e.g. Floette-Eternal -> Floette-Mega).
  for (const [itemName, item] of Object.entries(out.items)) {
    for (const [baseName, megaName] of Object.entries(item.megaStone || {})) {
      const forme = dex.species.get(megaName);
      const entry = out.species[baseName];
      if (!entry || !forme.exists || !forme.isMega) continue;
      out.formes[forme.name] = {
        base: baseName, item: itemName, types: forme.types, stats: stats(forme),
        ability: forme.abilities[0], sprite: forme.spriteid,
      };
      (entry.megas ||= []).push(forme.name);
    }
  }

  // simDex: Showdown's own data for the format (the patch notes read more fields from it).
  return {dex: out, rejected, simDex: dex};
}
