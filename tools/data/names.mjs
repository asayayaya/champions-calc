// Official names in every language Pokémon Champions supports, for the team builder's screenshot
// import (it reads names off in-game screenshots and has to map them back to English).
// Source: PokéAPI's CSV tables (github.com/PokeAPI/pokeapi, data/v2/csv).
//
// One file per game language, only for what is legal now:
//   {species: {localName: nationalDexNumber}, moves|abilities|items: {localName: EnglishName}}
// Species map to a number because in-game names don't show the forme (Rotom-Wash is just "Rotom").

const CSV = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv';

// Our language code -> PokéAPI language ids (ja: kana and kanji; es: Spain and Latin America)
export const NAME_LANGS = {
  en: [9], ja: [1, 11], ko: [3], 'zh-Hans': [12], 'zh-Hant': [4], fr: [5], de: [6], es: [7, 14], it: [8],
};
const ENGLISH = 9;

const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

function parseCsv(text) {
  const rows = [];
  for (const line of text.replace(/\r/g, '').split('\n')) {
    if (!line) continue;
    const cells = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (quoted && line[i + 1] === '"') { cell += '"'; i++; } else quoted = !quoted;
      } else if (ch === ',' && !quoted) {
        cells.push(cell);
        cell = '';
      } else {
        cell += ch;
      }
    }
    cells.push(cell);
    rows.push(cells);
  }
  const [head, ...body] = rows;
  return body.map(r => Object.fromEntries(head.map((k, i) => [k, r[i]])));
}

async function table(name) {
  const res = await fetch(`${CSV}/${name}.csv`, {headers: {'User-Agent': 'champions-calc (daily data update)'}});
  if (!res.ok) throw new Error(`${name}.csv: HTTP ${res.status}`);
  return parseCsv(await res.text());
}

/** {id: {languageId: name}} from a *_names table. */
function namesById(rows, idKey) {
  const out = {};
  for (const r of rows) (out[r[idKey]] ||= {})[r.local_language_id] = r.name;
  return out;
}

/** Our English name -> PokéAPI id, by English name first, then by identifier (e.g. Leek = "leek"). */
function idsByEnglish(names, list) {
  const out = {};
  for (const r of list || []) out[toID(r.identifier)] = r.id;
  for (const [id, byLang] of Object.entries(names)) if (byLang[ENGLISH]) out[toID(byLang[ENGLISH])] = id;
  return out;
}

export async function buildNames(dex) {
  const [speciesNames, moves, moveNames, abilities, abilityNames, items, itemNames] = await Promise.all([
    table('pokemon_species_names'), table('moves'), table('move_names'), table('abilities'),
    table('ability_names'), table('items'), table('item_names'),
  ]);
  const species = namesById(speciesNames, 'pokemon_species_id');
  const kinds = {
    moves: {names: namesById(moveNames, 'move_id'), list: moves},
    abilities: {names: namesById(abilityNames, 'ability_id'), list: abilities},
    items: {names: namesById(itemNames, 'item_id'), list: items},
  };
  for (const kind of Object.values(kinds)) kind.ids = idsByEnglish(kind.names, kind.list);

  const out = {};
  const missing = new Set();
  for (const [lang, ids] of Object.entries(NAME_LANGS)) {
    const file = {species: {}, moves: {}, abilities: {}, items: {}};
    for (const num of new Set(Object.values(dex.species).map(s => s.num))) {
      for (const id of ids) {
        const name = species[num]?.[id];
        if (name) file.species[name] = num;
      }
    }
    for (const [kind, {names, ids: byEnglish}] of Object.entries(kinds)) {
      for (const english of Object.keys(dex[kind])) {
        const id = byEnglish[toID(english)];
        let found = false;
        for (const langId of ids) {
          const name = id && names[id]?.[langId];
          if (name) { file[kind][name] = english; found = true; }
        }
        // English is the one language we can always fall back on (Showdown's own names).
        if (lang === 'en' && !found) file[kind][english] = english;
        if (!found && lang !== 'en') missing.add(`${english} (${lang})`);
      }
    }
    out[lang] = file;
  }
  // A PokéAPI change (renamed column, partial file) shouldn't replace good names with empty ones:
  // fail instead, so the daily update keeps the previous copy.
  const nums = new Set(Object.values(dex.species).map(s => s.num)).size;
  for (const [lang, file] of Object.entries(out)) {
    const coverage = {
      species: new Set(Object.values(file.species)).size / nums,
      moves: new Set(Object.values(file.moves)).size / Object.keys(dex.moves).length,
      abilities: new Set(Object.values(file.abilities)).size / Object.keys(dex.abilities).length,
      items: new Set(Object.values(file.items)).size / Object.keys(dex.items).length,
    };
    const low = Object.entries(coverage).filter(([, share]) => share < 0.9);
    if (low.length) {
      throw new Error(`PokéAPI names look broken for ${lang}: ` +
        low.map(([kind, share]) => `${kind} ${Math.round(share * 100)}%`).join(', '));
    }
  }
  if (missing.size) {
    console.log(`Names without a translation (${missing.size}): ${[...missing].slice(0, 15).join(', ')}` +
      (missing.size > 15 ? ', …' : ''));
  }
  return out;
}
