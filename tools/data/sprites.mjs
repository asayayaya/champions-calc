// Reference pictures for the calc's team preview screenshot import: a small shape + colour
// descriptor (web/tb/shot/preview.js describeRender) of Pokémon HOME's 3D render of every legal
// Pokémon. Team previews in Champions use the same models from the same angle.
// Source: PokéAPI's sprite repository (sprites/pokemon/other/home/<id>.png).
//
// Descriptors are cached per render in data-cache/sprites/ (the daily workflow keeps that folder),
// so a day only downloads Pokémon that are new to the regulation.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {describeRender} from '../../web/tb/shot/preview.js';

const CSV = 'https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon.csv';
const RENDER = id => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/${id}.png`;
const toID = text => String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const TIME_BUDGET = 5 * 60 * 1000; // downloading new renders: give up after this and use what we have
const FETCH_TIMEOUT = 20000;
// Where Showdown's default forme isn't PokéAPI's default form.
const POKEAPI_NAME = {Maushold: 'maushold-family-of-three', 'Maushold-Four': 'maushold-family-of-four'};

/** A descriptor as describeRender makes it (anything else in the cache is treated as missing). */
const valid = d => !!d && typeof d.grid === 'string' && d.grid.length === 256 && Array.isArray(d.hist) &&
  d.hist.length === 15 && typeof d.aspect === 'number';

/** Minimal PNG decoder (8-bit RGBA / RGB / palette, not interlaced: what the HOME renders use). */
export function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let pos = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0, palette = null, trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('ascii', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0); height = body.readUInt32BE(4);
      depth = body[8]; type = body[9]; interlace = body[12];
    } else if (kind === 'PLTE') palette = body;
    else if (kind === 'tRNS') trns = body;
    else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  const channels = {6: 4, 2: 3, 3: 1, 4: 2, 0: 1}[type];
  if (depth !== 8 || interlace || !channels) throw new Error(`unsupported PNG (depth ${depth}, type ${type})`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[y * stride + x - channels] : 0;
      const b = y ? px[(y - 1) * stride + x] : 0;
      const c = x >= channels && y ? px[(y - 1) * stride + x - channels] : 0;
      let v = line[x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * stride + x] = v & 255;
    }
  }
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (type === 6) { rgba.set(px.subarray(i * 4, i * 4 + 4), i * 4); continue; }
    if (type === 2) {
      rgba.set(px.subarray(i * 3, i * 3 + 3), i * 4);
      // tRNS for RGB: one colour (16-bit samples) that is transparent
      const keyed = trns && trns.length >= 6 && px[i * 3] === trns.readUInt16BE(0) &&
        px[i * 3 + 1] === trns.readUInt16BE(2) && px[i * 3 + 2] === trns.readUInt16BE(4);
      rgba[i * 4 + 3] = keyed ? 0 : 255;
      continue;
    }
    if (type === 3) {
      const k = px[i];
      rgba[i * 4] = palette[k * 3]; rgba[i * 4 + 1] = palette[k * 3 + 1]; rgba[i * 4 + 2] = palette[k * 3 + 2];
      rgba[i * 4 + 3] = trns && k < trns.length ? trns[k] : 255;
      continue;
    }
    const g = px[i * channels];
    rgba[i * 4] = rgba[i * 4 + 1] = rgba[i * 4 + 2] = g;
    const keyed = type === 0 && trns && trns.length >= 2 && g === trns.readUInt16BE(0);
    rgba[i * 4 + 3] = type === 4 ? px[i * 2 + 1] : keyed ? 0 : 255;
  }
  return {width, height, rgba};
}

/** PokéAPI's pokemon id for one of our species / formes (its default form when there's no exact one). */
function idFinder(rows) {
  const byName = Object.fromEntries(rows.map(r => [toID(r.identifier), r]));
  return (name, num) => {
    if (POKEAPI_NAME[name] && byName[toID(POKEAPI_NAME[name])]) return byName[toID(POKEAPI_NAME[name])].id;
    const id = toID(name);
    if (byName[id]) return byName[id].id;
    const prefixed = rows.filter(r => Number(r.species_id) === num && toID(r.identifier).startsWith(id));
    if (prefixed.length) return (prefixed.find(r => r.is_default === '1') || prefixed[0]).id;
    const fallback = rows.find(r => Number(r.species_id) === num && r.is_default === '1');
    return fallback ? fallback.id : String(num);
  };
}

export async function buildSprites(dex, cacheDir) {
  const res = await fetch(CSV, {signal: AbortSignal.timeout(FETCH_TIMEOUT)});
  if (!res.ok) throw new Error(`pokemon.csv: HTTP ${res.status}`);
  const [head, ...lines] = (await res.text()).trim().split(/\r?\n/);
  const keys = head.split(',');
  const rows = lines.map(l => Object.fromEntries(l.split(',').map((v, i) => [keys[i], v])));
  const findId = idFinder(rows);
  fs.mkdirSync(cacheDir, {recursive: true});
  const out = {};
  let fetched = 0;
  const failed = [];
  const deadline = Date.now() + TIME_BUDGET;
  const cached = file => {
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      return valid(d) ? d : null;
    } catch (err) {
      return null; // missing, empty or broken: download again
    }
  };
  for (const [name, s] of Object.entries(dex.species)) {
    const id = findId(name, s.num);
    const file = path.join(cacheDir, `${id}.json`);
    let d = cached(file);
    if (!d) {
      if (Date.now() > deadline) {
        failed.push(`${name} (${id}): out of time`);
        continue;
      }
      try {
        const png = await fetch(RENDER(id), {signal: AbortSignal.timeout(FETCH_TIMEOUT)});
        if (!png.ok) throw new Error(`HTTP ${png.status}`);
        const {width, height, rgba} = decodePng(Buffer.from(await png.arrayBuffer()));
        d = describeRender(width, height, rgba);
        if (!valid(d)) throw new Error('empty picture');
        // Write to a temporary file first, so a crash never leaves a half-written cache entry.
        fs.writeFileSync(`${file}.tmp`, JSON.stringify(d));
        fs.renameSync(`${file}.tmp`, file);
        fetched++;
      } catch (err) {
        failed.push(`${name} (${id}): ${err.message}`);
        continue;
      }
    }
    out[name] = d;
  }
  console.log(`Sprite descriptors: ${Object.keys(out).length} (${fetched} new)` +
    (failed.length ? `; missing ${failed.length}: ${failed.slice(0, 8).join(', ')}` : ''));
  if (Object.keys(out).length < Object.keys(dex.species).length * 0.9) {
    throw new Error(`only ${Object.keys(out).length} of ${Object.keys(dex.species).length} renders`);
  }
  return out;
}
