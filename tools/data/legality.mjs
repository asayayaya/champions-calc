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
      acc: move.accuracy === true ? null : move.accuracy, desc: move.shortDesc || move.desc || '',
    };
  }

  for (const item of dex.items.all()) {
    if (item.isNonstandard) continue;
    const formats = Object.entries(validators)
      .filter(([, v]) => !v.ruleTable.isBanned('item:' + item.id))
      .map(([f]) => f);
    if (!formats.length) continue;
    out.items[item.name] = {desc: item.shortDesc || item.desc || '', formats};
    if (item.megaStone) out.items[item.name].megaStone = Object.values(item.megaStone)[0];
  }

  for (const ability of dex.abilities.all()) {
    if (ability.isNonstandard || !ability.exists || ability.num <= 0) continue;
    out.abilities[ability.name] = {desc: ability.shortDesc || ability.desc || ''};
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
    };
    if (species.requiredItem) entry.requiredItem = species.requiredItem;

    // Mega Evolutions: battle-only formes reached by holding a legal Mega Stone.
    for (const formeName of species.otherFormes || []) {
      const forme = dex.species.get(formeName);
      if (!forme.isMega || !forme.requiredItem || !out.items[forme.requiredItem]) continue;
      out.formes[forme.name] = {
        base: species.name, item: forme.requiredItem, types: forme.types, stats: stats(forme),
        ability: forme.abilities[0], sprite: forme.spriteid,
      };
      (entry.megas ||= []).push(forme.name);
    }
    out.species[species.name] = entry;
  }

  return {dex: out, rejected};
}
