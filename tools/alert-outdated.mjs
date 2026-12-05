// Last step of the daily workflow, after deploying. Fails the run (which makes GitHub email the repo
// owner) while a new regulation is live on Showdown but upstream's calc engine hasn't changed since.
// The site itself shows the same warning as a yellow banner.

import path from 'node:path';
import {SITE, readJson} from './lib.mjs';

const status = readJson(path.join(SITE, 'ext', 'status.json'));
if (status.engineMayBeOutdated) {
  const days = Math.floor((Date.now() - Date.parse(status.regulationSince)) / 86400000);
  console.error(
    `Reg ${status.regulation} appeared on Showdown ${days} day(s) ago (${status.regulationSince}), but the ` +
    `smogon calc engine was last changed ${status.engineUpdatedAt.slice(0, 10)}. Damage numbers may not ` +
    `reflect the new regulation's balance changes yet.` +
    (days > 7 ? ' It has been over 7 days: consider asking Claude to patch the mechanics manually.' : '')
  );
  process.exit(1);
}
console.log(`Calc engine is current for Reg ${status.regulation}.`);
