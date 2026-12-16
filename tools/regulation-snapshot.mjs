// Takes the snapshot of a past regulation for the patch notes (state/regulations/<REG>.json) from
// Pokémon Showdown as it was on a given commit: the regulation's last day, before the next one's data
// went in. Only needed for regulations that ended before the daily update kept them by itself.
//
//   node tools/regulation-snapshot.mjs <REG> <showdown commit> <start date> <end date>
//   node tools/regulation-snapshot.mjs M-B 81c39fb3f 2026-06-17 2026-09-09
//
// Uses its own checkout (./showdown-history, without file contents until needed) so ./showdown stays
// on the latest version.

import {execSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {ROOT} from './lib.mjs';
import {buildDex} from './data/legality.mjs';
import {snapshotOf, writeSnapshot} from './data/patchnotes.mjs';
import {formatIds} from './data/regulation.mjs';
import {SHOWDOWN_URL, run} from './data/showdown.mjs';

const [regulation, commit, start, end] = process.argv.slice(2);
if (!/^[A-Z]+-[A-Z]+$/.test(regulation || '') || !commit || !/^\d{4}-\d\d-\d\d$/.test(start || '') || !/^\d{4}-\d\d-\d\d$/.test(end || '')) {
  console.error('Usage: node tools/regulation-snapshot.mjs <REG> <showdown commit> <start YYYY-MM-DD> <end YYYY-MM-DD>');
  process.exit(1);
}

const DIR = path.join(ROOT, 'showdown-history');
if (!fs.existsSync(path.join(DIR, '.git'))) run(`git clone --filter=blob:none --no-checkout ${SHOWDOWN_URL} showdown-history`);
// File contents are downloaded on checkout; GitHub sometimes drops one of those requests.
for (let attempt = 1; ; attempt++) {
  try {
    run(`git -c advice.detachedHead=false checkout --force ${commit}`, DIR);
    break;
  } catch (err) {
    if (attempt === 3) throw err;
    console.log(`Checkout failed, retrying (${attempt})`);
  }
}
run('npm install --omit=dev --no-audit --no-fund', DIR);
run('node build', DIR);

const [hash, date] = execSync('git log -1 --format=%H%n%cI', {cwd: DIR, encoding: 'utf8'}).trim().split('\n');
const formatsFile = fs.readFileSync(path.join(DIR, 'config', 'formats.ts'), 'utf8');
const year = new RegExp(`\\[Gen 9 Champions\\] VGC (\\d{4}) Reg ${regulation}"`).exec(formatsFile)?.[1];
if (!year) throw new Error(`Showdown at ${commit} has no "[Gen 9 Champions] VGC <year> Reg ${regulation}" format`);

const sim = createRequire(import.meta.url)(path.join(DIR, 'dist', 'sim', 'index.js'));
const {dex, rejected, simDex} = buildDex(sim, formatIds(regulation, year));
if (rejected.length) console.log(`Not legal (${rejected.length}): ${rejected.slice(0, 10).join('; ')}`);
const snapshot = snapshotOf(dex, simDex, {
  regulation, start, end, showdown: {commit: hash, date: new Date(date).toISOString()}, takenAt: new Date().toISOString(),
});
const file = writeSnapshot(snapshot);
console.log(`Wrote ${path.relative(ROOT, file)}: ${Object.keys(snapshot.species).length} Pokémon, ` +
  `${Object.keys(snapshot.formes).length} Megas, ${Object.keys(snapshot.items).length} items, ${Object.keys(snapshot.moves).length} moves`);
