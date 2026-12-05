// Checks run on the freshly built site before it is deployed. Any failure stops the deploy, so the
// previous (working) version stays live and GitHub emails the repo owner about the failed run.
//
// Env: LIVE_STATUS_URL (optional) - status.json of the currently deployed site, to compare against.

import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {SITE, UPSTREAM, readJson} from './lib.mjs';
import {SCRIPTS} from './transform.mjs';

const failures = [];
function check(ok, message) {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${message}`);
  if (!ok) failures.push(message);
}

// --- The page itself
const index = fs.readFileSync(path.join(SITE, 'index.html'), 'utf8');
for (const file of [...SCRIPTS, 'ext.css']) {
  check(index.includes(`./ext/${file}?`), `index.html loads ext/${file}`);
}
check(index.includes('window.EXT_STATUS = {'), 'index.html embeds the build status');
check(!index.includes('googletagmanager'), 'index.html has no analytics tag');
check(index.includes('calc/mechanics/champions.js'), 'index.html loads the Champions mechanics');
check(fs.existsSync(path.join(SITE, 'js', 'data', 'sets', 'champions.js')), 'Champions sets file exists');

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

// --- Compare with the live site, if there is one: a sudden big drop means broken data upstream
const statusFile = path.join(SITE, 'ext', 'status.json');
const status = readJson(statusFile);
status.counts = {species: speciesCount, moves: moveCount, items: itemCount};
if (process.env.LIVE_STATUS_URL) {
  try {
    const res = await fetch(process.env.LIVE_STATUS_URL);
    if (res.ok) {
      const live = await res.json();
      for (const key of ['species', 'moves', 'items']) {
        const before = live.counts?.[key];
        if (before) {
          check(status.counts[key] >= before * 0.85, `${key}: ${before} live -> ${status.counts[key]} now (max 15% drop)`);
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
