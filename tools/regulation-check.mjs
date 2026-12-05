// Finds the newest Champions VGC regulation that Pokémon Showdown has a format for, and records the
// day we first saw it in state/regulation.json. The daily workflow commits that file when it changes.

import fs from 'node:fs';
import path from 'node:path';
import {ROOT, readJson} from './lib.mjs';

const FORMATS_URL = 'https://raw.githubusercontent.com/smogon/pokemon-showdown/master/config/formats.ts';
const STATE = path.join(ROOT, 'state', 'regulation.json');

const res = await fetch(FORMATS_URL);
if (!res.ok) throw new Error(`Could not fetch Showdown formats: HTTP ${res.status}`);
const text = await res.text();

const found = [...text.matchAll(/name:\s*"(\[Gen 9 Champions\] VGC (\d{4}) Reg ([A-Z])-([A-Z]))"/g)]
  .map(([, name, year, a, b]) => ({name, key: `${year}${a}${b}`, regulation: `${a}-${b}`}));
if (!found.length) {
  throw new Error('No "[Gen 9 Champions] VGC <year> Reg X-Y" format found on Showdown. Its naming may have changed.');
}
found.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
const latest = found[found.length - 1];

const state = readJson(STATE);
if (state.regulation === latest.regulation) {
  console.log(`Regulation unchanged: Reg ${state.regulation} (since ${state.since})`);
} else {
  const next = {
    regulation: latest.regulation,
    since: new Date().toISOString().slice(0, 10),
    showdownFormat: latest.name,
    // The regulation it replaces, as it really was (a new series like N-A can't be guessed from its name,
    // and the previous VGC format can be from another year).
    previous: state.regulation,
    previousShowdownFormat: state.showdownFormat,
  };
  fs.writeFileSync(STATE, JSON.stringify(next, null, 2) + '\n');
  console.log(`NEW REGULATION: Reg ${state.regulation} -> Reg ${next.regulation} (first seen ${next.since})`);
}
