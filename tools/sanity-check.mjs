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
  // Sets with a measured usage % (Pikalytics / Smogon): the in-game data only has a ranking, and
  // comes and goes with its site, so the drop check below only counts these.
  usageCounts[`${format}Measured`] = sets.filter(([, entry]) => entry.usage != null).length;
  check(sets.length >= 20, `${format}: ${sets.length} Usage Composite sets`);
  const bad = sets.filter(([name, entry]) => {
    const forme = dexData.formes[name];
    const species = dexData.species[forme ? forme.base : name];
    if (!species || !species.formats.includes(format)) return true;
    if (!entry.set.moves.length || entry.set.moves.some(m => !species.moves.includes(m))) return true;
    // Stat Points within the rules (32 per stat, 66 in all), whichever source they came from
    const sps = Object.values(entry.set.sps || {});
    if (sps.some(v => v > 32) || sps.reduce((a, b) => a + b, 0) > 66) return true;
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

// The team library is optional (its sources may be down), but every team in it must be legal now.
{
  const file = path.join(SITE, 'ext', 'data', 'teams.json');
  if (!fs.existsSync(file)) {
    console.log('WARN no team library (teams.json)');
  } else {
    const library = readJson(file);
    // The Team Builder's rules (web/tb/legality.js): Species and Item Clause, Mega Stones on their own
    // Pokémon (whose Mega's ability is then allowed), learnable moves without repeats, SP limits.
    const megaOf = (name, item) => {
      const mega = item && dexData.items[item]?.megaStone?.[name];
      return mega && dexData.formes[mega] ? dexData.formes[mega] : null;
    };
    const teamBad = sets => {
      if (sets.length < 1 || sets.length > 6) return true;
      const nums = sets.map(([name]) => dexData.species[name]?.num);
      const items = sets.map(([, item]) => item).filter(Boolean);
      if (new Set(nums).size !== nums.length || new Set(items).size !== items.length) return true;
      return sets.some(([name, item, ability, nature, sps, moves, estimated]) => {
        // The 7th element, when there, marks estimated SPs: only 1, and only on a set with SPs.
        if (estimated !== undefined && (estimated !== 1 || !sps)) return true;
        const species = dexData.species[name];
        if (!species || !species.formats.includes('Doubles') || !dexData.natures[nature]) return true;
        const mega = megaOf(name, item);
        if (!species.abilities.includes(ability) && mega?.ability !== ability) return true;
        if (item && (!dexData.items[item] || (dexData.items[item].megaStone && !mega))) return true;
        if (sps && (sps.some(v => v < 0 || v > 32) || sps.reduce((x, y) => x + y, 0) > 66)) return true;
        const list = moves.filter(Boolean);
        return !list.length || new Set(list).size !== list.length || list.some(m => !species.moves.includes(m));
      });
    };
    const bad = library.teams.filter(t => (typeof t.event === 'string' && !library.events?.[t.event]) || teamBad(t.sets)).map(t => t.id);
    console.log(`${library.teams.length >= 50 ? 'ok  ' : 'WARN'} team library: ${library.teams.length} teams`);
    check(!bad.length, `team library: every team is legal${bad.length ? ` (not: ${bad.slice(0, 10).join(', ')})` : ''}`);
  }
}

// The patch notes are optional too, but when there they must be for this regulation, newest first,
// with every regulation but the first compared with the one before it.
{
  const file = path.join(SITE, 'ext', 'data', 'patch-notes.json');
  if (!fs.existsSync(file)) {
    console.log('WARN no patch notes (patch-notes.json)');
  } else {
    const notes = readJson(file);
    const regs = notes.regulations || [];
    const ok = regs[0]?.regulation === dexData.regulation && regs[0].current &&
      regs.every((r, i) => (i === regs.length - 1 ? r.first : r.changes || r.missing) && r.roster?.Doubles > 0);
    check(ok, `patch notes: ${regs.map(r => r.regulation).join(', ') || 'none'}`);
    // A regulation whose previous one wasn't kept has no changes listed (see patchnotes.mjs).
    for (const r of regs.filter(r => r.missing)) {
      console.log(`WARN patch notes: Reg ${r.regulation} has no changes (Reg ${r.missing} wasn't kept)`);
    }
  }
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
  usageDoubles: usageCounts.Doubles, usageSingles: usageCounts.Singles,
  usageDoublesMeasured: usageCounts.DoublesMeasured, usageSinglesMeasured: usageCounts.SinglesMeasured,
  usageInGame: !!(usageData.formats.Doubles?.sources?.battleData || usageData.formats.Singles?.sources?.battleData)};
if (process.env.LIVE_STATUS_URL) {
  try {
    const res = await fetch(process.env.LIVE_STATUS_URL);
    if (res.ok) {
      const live = await res.json();
      // Usage set counts legitimately move more, so allow a bigger drop; and none at all is checked
      // across a regulation change (the new regulation starts with little data).
      // Which usage count: the total when this run has the in-game data (it stands in for a source
      // that is down); without it, only the sets with a measured usage %, and only where the live
      // site had a meaningful number of them.
      const maxDrop = {species: 0.15, moves: 0.15, items: 0.15};
      if (live.regulation !== status.regulation) {
        console.log(`(usage counts not compared: Reg ${live.regulation} live -> Reg ${status.regulation} now)`);
      } else if (status.counts.usageInGame) {
        Object.assign(maxDrop, {usageDoubles: 0.5, usageSingles: 0.5});
      } else {
        for (const format of ['Doubles', 'Singles']) {
          // A live site from before the in-game data counted only measured sets in its totals.
          const key = `usage${format}Measured`;
          if (live.counts && live.counts[key] == null && live.counts.usageInGame == null) live.counts[key] = live.counts[`usage${format}`];
          if (live.counts?.[key] >= 20) maxDrop[key] = 0.5;
        }
      }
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
