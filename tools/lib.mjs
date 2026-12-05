import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const UPSTREAM = path.join(ROOT, 'upstream');
export const SITE = path.join(ROOT, 'site');

export function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Replace exactly as expected, or fail the build loudly so an upstream layout change gets noticed. */
export function mustReplace(text, pattern, replacement, label) {
  if (!pattern.test(text)) {
    throw new Error(`transform "${label}": pattern not found. Upstream HTML probably changed.`);
  }
  pattern.lastIndex = 0;
  return text.replace(pattern, replacement);
}
