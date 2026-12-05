// Builds the site:
//   1. fetch the latest smogon/damage-calc master into ./upstream
//   2. install + build it with its own build script (produces upstream/dist)
//   3. optionally run the engine's unit tests
//   4. copy upstream/dist to ./site
//   5. apply our extensions (tools/transform.mjs) and write site/ext/status.json
//      (what was built, from which upstream commit, for which regulation)
//
// Flags:
//   --offline       don't fetch upstream; build whatever is checked out in ./upstream
//   --skip-install  don't run `npm install` in ./upstream (faster local rebuilds)
//   --test          run the calc engine's jest tests before deploying

import {execSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT, UPSTREAM, SITE, readJson} from './lib.mjs';
import {transformSite} from './transform.mjs';

const UPSTREAM_URL = 'https://github.com/smogon/damage-calc.git';
const args = new Set(process.argv.slice(2));

function run(cmd, cwd = ROOT) {
  console.log(`\n$ ${cmd}   (in ${path.relative(ROOT, cwd) || '.'})`);
  execSync(cmd, {cwd, stdio: 'inherit'});
}

function git(cmd) {
  return execSync(`git ${cmd}`, {cwd: UPSTREAM, encoding: 'utf8'}).trim();
}

// 1. Fetch upstream
if (!fs.existsSync(path.join(UPSTREAM, '.git'))) {
  // blob:none keeps the full commit history (needed for "engine last updated") but downloads file
  // contents lazily, so the clone stays small.
  run(`git clone --filter=blob:none ${UPSTREAM_URL} upstream`);
} else if (!args.has('--offline')) {
  run(`git fetch ${UPSTREAM_URL} master`, UPSTREAM);
  // upstream's build script rewrites some files in place, so force the checkout
  run('git checkout --force --detach FETCH_HEAD', UPSTREAM);
}

// 2. Install + build
if (!args.has('--skip-install')) {
  run('npm install --no-audit --no-fund', UPSTREAM);
}
run('node build', UPSTREAM);

// 3. Engine tests
if (args.has('--test')) {
  run('npx jest --silent', path.join(UPSTREAM, 'calc'));
}

// 4. Copy + transform
fs.rmSync(SITE, {recursive: true, force: true});
fs.cpSync(path.join(UPSTREAM, 'dist'), SITE, {recursive: true});

// 5. Status (also embedded in the page, so our scripts know the regulation before the calc loads)
const toUtc = iso => new Date(iso).toISOString();
const [commit, commitDate] = git('log -1 --format=%H%n%cI').split('\n');
const engineUpdatedAt = toUtc(git('log -1 --format=%cI -- calc/src'));
const reg = readJson(path.join(ROOT, 'state', 'regulation.json'));
const status = {
  builtAt: new Date().toISOString(),
  regulation: reg.regulation,
  regulationSince: reg.since,
  upstream: {commit, date: toUtc(commitDate)},
  engineUpdatedAt,
  // If the regulation changed after the engine's last change, upstream probably hasn't caught up yet.
  engineMayBeOutdated: engineUpdatedAt.slice(0, 10) < reg.since,
};
transformSite(SITE, status);
fs.writeFileSync(path.join(SITE, 'ext', 'status.json'), JSON.stringify(status, null, 2));
console.log('\nBuilt site/ from upstream', commit.slice(0, 7), status);
