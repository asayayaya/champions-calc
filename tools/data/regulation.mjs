// Turns state/regulation.json into the Showdown format IDs we need.

import path from 'node:path';
import {ROOT, readJson} from '../lib.mjs';

export const toID = text => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '');

/** e.g. M-D -> M-C. Returns null when there is no obvious previous regulation (e.g. N-A). */
export function previousRegulation(regulation) {
  const [series, letter] = regulation.split('-');
  if (!letter || letter === 'A') return null;
  return `${series}-${String.fromCharCode(letter.charCodeAt(0) - 1)}`;
}

function formatIds(regulation, vgcYear) {
  const reg = toID(regulation);
  return {
    Doubles: `gen9championsvgc${vgcYear}reg${reg}`,
    Singles: `gen9championsbssreg${reg}`,
  };
}

export function regulationInfo() {
  const state = readJson(path.join(ROOT, 'state', 'regulation.json'));
  const vgcYear = /VGC (\d{4})/.exec(state.showdownFormat)?.[1] || '2026';
  const previous = previousRegulation(state.regulation);
  return {
    regulation: state.regulation,
    since: state.since,
    formats: formatIds(state.regulation, vgcYear),
    previous,
    previousFormats: previous ? formatIds(previous, vgcYear) : null,
  };
}
