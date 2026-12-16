// Fetches and builds the latest Pokémon Showdown master into ./showdown, and loads its simulator.
// We use Showdown (not the npm package, which lags months behind) as the source of truth for what
// is legal in each Champions format: species, moves each species can learn, items and abilities.

import {execSync} from 'node:child_process';
import fs from 'node:fs';
import {createRequire} from 'node:module';
import path from 'node:path';
import {ROOT} from '../lib.mjs';

export const SHOWDOWN_URL = 'https://github.com/smogon/pokemon-showdown.git';
export const SHOWDOWN = path.join(ROOT, 'showdown');

export function run(cmd, cwd = ROOT) {
  console.log(`$ ${cmd}   (in ${path.relative(ROOT, cwd) || '.'})`);
  execSync(cmd, {cwd, stdio: 'inherit'});
}

export function loadShowdown({offline = false} = {}) {
  if (!fs.existsSync(path.join(SHOWDOWN, '.git'))) {
    run(`git clone --depth 1 ${SHOWDOWN_URL} showdown`);
  } else if (!offline) {
    run(`git fetch --depth 1 ${SHOWDOWN_URL} master`, SHOWDOWN);
    run('git checkout --force --detach FETCH_HEAD', SHOWDOWN);
  }
  if (!offline || !fs.existsSync(path.join(SHOWDOWN, 'node_modules'))) {
    run('npm install --omit=dev --no-audit --no-fund', SHOWDOWN);
  }
  if (!offline || !fs.existsSync(path.join(SHOWDOWN, 'dist', 'sim', 'index.js'))) {
    run('node build', SHOWDOWN);
  }
  const commit = execSync('git log -1 --format=%H%n%cI', {cwd: SHOWDOWN, encoding: 'utf8'}).trim().split('\n');
  const sim = createRequire(import.meta.url)(path.join(SHOWDOWN, 'dist', 'sim', 'index.js'));
  return {sim, commit: commit[0], date: new Date(commit[1]).toISOString()};
}
