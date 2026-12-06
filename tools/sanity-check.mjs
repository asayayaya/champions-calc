// Checks run on the freshly built site before it is deployed. Any failure stops the deploy, so the
// previous (working) version stays live and GitHub emails the repo owner about the failed run.
//
// Env: LIVE_STATUS_URL (optional) - status.json of the currently deployed site, to compare against.

import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {SITE, UPSTREAM, readJson} from './lib.mjs';
import {MODULES, SCRIPTS, TOOL_PAGES} from './transform.mjs';

const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

// --- The page itself
const index = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
for (const file of [...SCRIPTS, ...MODULES, 'ext.css']) {
  check(index.includes(`./ext/${file}?`), `index.html loads ext/${file}`);
}
check(index.includes('window.EXT_STATUS = {'), 'index.html embeds the build status');
check(!index.includes('googletagmanager'), 'index.html has no analytics tag');
check(index.includes('calc/mechanics/champions.js'), 'index.html loads the Champions mechanics');
check(fs.existsSync(path.join(SITE, 'js', 'data', 'sets', 'champions.js')), 'Champions sets file exists');

// --- Tool pages (Speed Tiers, Matchups)
for (const page of TOOL_PAGES) {
  const file = path.join(SITE, page.file);
  const html = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  check(html.includes(`./ext/${page.module}?`), `${page.file} loads ext/${page.module}`);
  if (page.engine) check(html.includes('./calc/index.js?') && html.includes('__createBinding'), `${page.file} loads the calc engine`);
}

// --- The engine: Champions is generation 0, stat points are passed as `evs`
const require = createRequire(import.meta.url);
const calc = require(path.join(UPSTREAM, 'calc', 'dist', 'index.js'));
const gen = calc.Generations.get(0);
const speciesCount = [...gen.species].length;
const moveCount = [...gen.moves].length;
const itemCount = [...gen.items].length;
check(speciesCount >= 100, `engine has ${speciesCount} Champions species`);
check(moveCount >= 100, `engine has ${moveCount} Champions moves`);
check(itemCount >= 20, `engine has ${itemCount} Champions items`);

let sampleDamage = null;
try {
  const attacker = new calc.Pokemon(gen, 'Garchomp', {nature: 'Jolly', evs: {atk: 32, spe: 32, hp: 2}});
  const defender = new calc.Pokemon(gen, 'Incineroar', {nature: 'Careful', evs: {hp: 32, spd: 32, def: 2}});
  const result = calc.calculate(gen, attacker, defender, new calc.Move(gen, 'Earthquake'),
    new calc.Field({gameType: 'Doubles'}));
  sampleDamage = result.range();
  check(attacker.stats.atk > 0 && attacker.level === 50, `Garchomp is level 50 with ${attacker.stats.atk} Atk`);
  check(sampleDamage[0] > 0 && sampleDamage[1] >= sampleDamage[0],
    `sample calc works: ${result.desc()}`);
} catch (err) {
  check(false, `sample calc threw: ${err.message}`);
}

// --- Our generated data: legality (Showdown) and Usage Composite sets (Pikalytics + Smogon)
const dexData = readJson(path.join(SITE, 'ext', 'data', 'dex.json'));
const usageData = readJson(path.join(SITE, 'ext', 'data', 'usage.json'));
const usageCounts = {};
for (const format of ['Doubles', 'Singles']) {
  const legal = Object.values(dexData.species).filter(s => s.formats.includes(format)).length;
  check(legal >= 150, `${format}: ${legal} legal species`);
  const sets = Object.entries(usageData.formats[format]?.pokemon || {});
  usageCounts[format] = sets.length;
  check(sets.length >= 20, `${format}: ${sets.length} Usage Composite sets`);
  const bad = sets.filter(([name, entry]) => {
    const forme = dexData.formes[name];
    const species = dexData.species[forme ? forme.base : name];
    if (!species || !species.formats.includes(format)) return true;
    if (!entry.set.moves.length || entry.set.moves.some(m => !species.moves.includes(m))) return true;
    return entry.set.item && !dexData.items[entry.set.item];
  }).map(([name]) => name);
  check(!bad.length, `${format}: every usage set is legal${bad.length ? ` (not: ${bad.join(', ')})` : ''}`);
}
check(index.includes('./ext/data/usage-sets.js?'), 'calc page loads our usage sets');

// --- Names for the screenshot import (one file per game language). Missing names only break that
// import, so this warns instead of stopping the deploy.
for (const lang of ['en', 'ja', 'ko', 'zh-Hans', 'zh-Hant', 'fr', 'de', 'es', 'it']) {
  const file = path.join(SITE, 'ext', 'data', 'names', `${lang}.json`);
  const names = fs.existsSync(file) ? readJson(file) : null;
  const ok = names && Object.keys(names.species).length > 100 && Object.keys(names.moves).length > 100;
  console.log(`${ok ? 'ok  ' : 'WARN'} screenshot import names for ${lang}`);
}
{
  const file = path.join(SITE, 'ext', 'data', 'sprites.json');
  const ok = fs.existsSync(file) && Object.keys(readJson(file)).length > 100;
  console.log(`${ok ? 'ok  ' : 'WARN'} picture descriptors for the team preview import`);
}

// Tournament sets are optional (Limitless may be down), but whatever is there must be legal.
const real = usageData.formats.Doubles?.real;
if (real) {
  const sets = Object.values(real.pokemon).flat();
  const bad = sets.filter(e => {
    const forme = dexData.formes[e.set.species];
    const species = dexData.species[forme ? forme.base : e.set.species];
    return !species || e.set.moves.some(m => !species.moves.includes(m)) || (e.set.item && !dexData.items[e.set.item]);
  }).map(e => `${e.set.species} #${e.rank}`);
  check(!bad.length, `Doubles: ${sets.length} tournament sets from ${real.teams} teams are legal${bad.length ? ` (not: ${bad.join(', ')})` : ''}`);
} else {
  console.log('(no tournament sets this run)');
}

// --- Compare with the live site, if there is one: a sudden big drop means broken data upstream
const statusFile = path.join(SITE, 'ext', 'status.json');
const status = readJson(statusFile);
status.counts = {species: speciesCount, moves: moveCount, items: itemCount,
  usageDoubles: usageCounts.Doubles, usageSingles: usageCounts.Singles};
if (process.env.LIVE_STATUS_URL) {
  try {
    const res = await fetch(process.env.LIVE_STATUS_URL);
    if (res.ok) {
      const live = await res.json();
      // Usage set counts legitimately move more (e.g. at a regulation change), so allow a bigger drop.
      const maxDrop = {species: 0.15, moves: 0.15, items: 0.15, usageDoubles: 0.5, usageSingles: 0.5};
      for (const [key, drop] of Object.entries(maxDrop)) {
        const before = live.counts?.[key];
        if (before) {
          check(status.counts[key] >= before * (1 - drop),
            `${key}: ${before} live -> ${status.counts[key]} now (max ${drop * 100}% drop)`);
        }
      }
    } else {
      console.log(`(no live status to compare against: HTTP ${res.status})`);
    }
  } catch (err) {
    console.log(`(no live status to compare against: ${err.message})`);
  }
}
fs.writeFileSync(statusFile, JSON.stringify(status, null, 2));

if (failures.length) {
  console.error(`\n${failures.length} sanity check(s) failed; not deploying.`);
  process.exit(1);
}
console.log('\nAll sanity checks passed.');
