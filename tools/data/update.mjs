// Regenerates the data in ./data-cache from the network:
//   dex.json    what is legal in the current regulation (from Pokémon Showdown)
//   usage.json  Usage Composite sets per format (from Pikalytics + Smogon stats), plus real Doubles
//               sets from tournament team sheets (Limitless) under formats.Doubles.real
//   names/<lang>.json  official names per game language (PokéAPI), for the screenshot import
//   teams.json  the team library: whole VGC teams from Limitless and the VGCPastes Repository
//   sprites.json  picture descriptors of every legal Pokémon (PokéAPI's HOME renders), for the
//                 calc's team preview screenshot import
//   patch-notes.json  what each regulation added and changed (state/regulations/ keeps past ones)
// tools/build.mjs then copies it into the site. Run: npm run data [-- --offline]

import fs from 'node:fs';
import path from 'node:path';
import {ROOT} from '../lib.mjs';
import {buildDex} from './legality.mjs';
import {fetchBattleData, loadCachedBattleData} from './battledata.mjs';
import {buildNames} from './names.mjs';
import {buildSprites} from './sprites.mjs';
import {regulationInfo} from './regulation.mjs';
import {loadShowdown} from './showdown.mjs';
import {buildRealSets} from './realsets.mjs';
import {collectTournaments} from './limitless.mjs';
import {buildTeams} from './teams.mjs';
import {buildUsage} from './usage.mjs';
import {buildPatchNotes, keepPreviousRegulation, snapshotOf} from './patchnotes.mjs';

export const DATA_CACHE = path.join(ROOT, 'data-cache');

const offline = process.argv.includes('--offline');
const info = regulationInfo();
const showdown = loadShowdown({offline});
console.log(`Showdown @ ${showdown.commit.slice(0, 7)} (${showdown.date}); Reg ${info.regulation}`);

const {dex, rejected, simDex} = buildDex(showdown.sim, info.formats);
if (rejected.length) console.log(`Not legal (${rejected.length}):`, rejected.slice(0, 20).join('; '));
const generatedAt = new Date().toISOString();
const meta = {generatedAt, regulation: info.regulation, showdown: {commit: showdown.commit, date: showdown.date}};

// In-game ranked data (championsbattledata.com). Optional: without it, Pikalytics + Smogon only.
let battleData = null;
const battleDataCache = path.join(DATA_CACHE, 'battledata');
if (offline) {
  // Offline: the last downloaded copy for this regulation, however old, so local builds match CI.
  battleData = loadCachedBattleData({info, cacheDir: battleDataCache, maxDays: Infinity});
  console.log(battleData ? `Offline: in-game battle data from ${battleData.fetchedAt.slice(0, 10)}` :
    `WARNING: offline and no cached in-game battle data for Reg ${info.regulation}: Pikalytics + Smogon only`);
} else {
  try {
    battleData = await fetchBattleData({sim: showdown.sim, ourDex: dex, info, cacheDir: battleDataCache});
  } catch (err) {
    console.warn(`WARNING: in-game battle data failed: ${err.message}`);
  }
}
const usage = await buildUsage(showdown.sim, dex, info, battleData);

// Real Doubles sets from tournament team sheets. Optional: if Limitless is down, the site keeps
// working with Usage Composite sets only.
fs.mkdirSync(DATA_CACHE, {recursive: true});
let prevDex = null;
try {
  if (info.previousFormats) prevDex = buildDex(showdown.sim, {Doubles: info.previousFormats.Doubles}).dex;
} catch (err) {
  console.warn(`WARNING: no legality data for Reg ${info.previous}: ${err.message}`);
}
// Limitless tournaments (team sheets): for the tournament sets and the team library.
let tournaments = null;
try {
  tournaments = await collectTournaments({ourDex: dex, prevDex, info, cacheDir: path.join(DATA_CACHE, 'limitless')});
  usage.Doubles.real = await buildRealSets({sim: showdown.sim, ourDex: dex, info, battleData, tournaments});
} catch (err) {
  console.warn(`WARNING: tournament sets unavailable, using Usage Composite only: ${err.message}`);
  usage.Doubles.real = null;
}

// The team library (Teams page, calc "Find team"): Limitless teams + the VGCPastes Repository.
// Optional: on failure the previous teams.json stays (the workflow caches it).
if (!offline) {
  try {
    const library = await buildTeams({sim: showdown.sim, ourDex: dex, info, tournaments, battleData,
      pasteDir: path.join(DATA_CACHE, 'pastes')});
    if (library.teams.length) fs.writeFileSync(path.join(DATA_CACHE, 'teams.json'), JSON.stringify({...meta, ...library}));
  } catch (err) {
    const file = path.join(DATA_CACHE, 'teams.json');
    let previous = null;
    try {
      previous = JSON.parse(fs.readFileSync(file, 'utf8')).regulation;
    } catch (e) { /* none */ }
    // Yesterday's library is only kept for the same regulation: after a change its teams may not be
    // legal any more (and would be shown as the new regulation's).
    if (previous && previous !== info.regulation) fs.rmSync(file, {force: true});
    console.warn(`WARNING: team library unavailable (${err.message}); ` +
      (previous === info.regulation ? 'keeping the previous copy.' : 'the Teams page will be empty today.'));
  }
}

// Names for the screenshot import. Optional too: if PokéAPI is down, keep the previous copy (the
// daily workflow caches data-cache/names between runs).
const namesDir = path.join(DATA_CACHE, 'names');
if (!offline) {
  try {
    const names = await buildNames(dex);
    fs.mkdirSync(namesDir, {recursive: true});
    for (const [lang, file] of Object.entries(names)) {
      fs.writeFileSync(path.join(namesDir, `${lang}.json`), JSON.stringify(file));
    }
  } catch (err) {
    console.warn(`WARNING: names unavailable (${err.message}); ` +
      (fs.existsSync(namesDir) ? 'keeping the previous copy.' : 'the screenshot import will not work.'));
  }
}

// Picture descriptors for the team preview import. Optional as well: keep the previous file if
// PokéAPI's sprites can't be fetched (the workflow caches it).
if (!offline) {
  try {
    const sprites = await buildSprites(dex, path.join(DATA_CACHE, 'sprites'));
    fs.writeFileSync(path.join(DATA_CACHE, 'sprites.json'), JSON.stringify(sprites));
  } catch (err) {
    console.warn(`WARNING: sprite descriptors unavailable (${err.message}); ` +
      (fs.existsSync(path.join(DATA_CACHE, 'sprites.json')) ? 'keeping the previous copy.' : 'the team preview import will not work.'));
  }
}

// Patch notes: each regulation against the one before. Today's snapshot is cached by the workflow, so
// after a regulation change the one that ended is kept from it (state/regulations/, which the workflow
// commits). Optional: on failure the previous copy stays (the workflow caches it), if it is for this regulation.
const snapshotCache = path.join(DATA_CACHE, 'regulation-snapshot.json');
try {
  keepPreviousRegulation({info, sim: showdown.sim, cacheFile: snapshotCache});
  const snapshot = snapshotOf(dex, simDex, {regulation: info.regulation, previous: info.previous || null, start: info.since,
    showdown: meta.showdown, takenAt: generatedAt});
  fs.writeFileSync(snapshotCache, JSON.stringify(snapshot));
  const notes = buildPatchNotes({current: snapshot, info});
  fs.writeFileSync(path.join(DATA_CACHE, 'patch-notes.json'), JSON.stringify({...meta, ...notes}));
  console.log(`Patch notes: ${notes.regulations.map(r => r.regulation).join(', ')}`);
} catch (err) {
  const file = path.join(DATA_CACHE, 'patch-notes.json');
  let previous = null;
  try {
    previous = JSON.parse(fs.readFileSync(file, 'utf8')).regulation;
  } catch (e) { /* none */ }
  if (previous && previous !== info.regulation) fs.rmSync(file, {force: true});
  console.warn(`WARNING: patch notes unavailable (${err.message}); ` +
    (previous === info.regulation ? 'keeping the previous copy.' : 'the Patch notes page will be empty today.'));
}

fs.writeFileSync(path.join(DATA_CACHE, 'dex.json'), JSON.stringify({...meta, ...dex}));
fs.writeFileSync(path.join(DATA_CACHE, 'usage.json'), JSON.stringify({...meta, formats: usage}));
console.log(`Wrote data-cache/: ${Object.keys(dex.species).length} species, ` +
  Object.entries(usage).map(([f, u]) => `${f} ${Object.keys(u.pokemon).length} usage sets`).join(', '));
