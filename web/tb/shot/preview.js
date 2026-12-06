// Reading the opponent's team off a team preview screenshot (the six crimson panels shown before a
// battle: each has the Pokémon's picture, its type icons and its gender, but no names).
//
// The Pokémon is worked out from:
//   1. its types: the icons' colours (the same in every game language), which usually leave 1-3
//      Pokémon legal in the format;
//   2. its gender (rules out genderless Pokémon and the wrong gender forme);
//   3. its picture compared with Pokémon HOME's 3D render of each candidate (same models, same
//      angle): shape on a 16x16 grid plus a colour histogram. The renders' descriptors are made by
//      the daily data update (tools/data/sprites.mjs) with describe() below.
//
// Images are {width, height, data} with RGBA bytes (canvas ImageData). Pure functions only.

export const TYPE_COLORS = {
  // Measured from in-game type icons (Pokémon Champions); Poison is the one estimated.
  Bug: [146, 165, 45], Dark: [79, 64, 72], Dragon: [95, 102, 210], Electric: [244, 195, 30],
  Fairy: [225, 130, 230], Fighting: [240, 132, 45], Fire: [228, 50, 50], Flying: [152, 194, 249],
  Ghost: [110, 68, 118], Grass: [85, 163, 60], Ground: [142, 86, 50], Ice: [116, 224, 251],
  Normal: [160, 159, 164], Poison: [160, 80, 200], Psychic: [222, 76, 127], Rock: [175, 168, 140],
  Steel: [110, 158, 188], Water: [48, 127, 233],
};

const PANEL_RATIO = 2.6;

const isCrimson = (r, g, b) => r >= 70 && g <= 35 && b <= 90 && r > 1.6 * b && r - g > 60;

/** [start, end) runs where test(values[i]) holds, joining runs closer than joinGap. */
function runs(values, test, minLen, joinGap = 0) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && test(values[i]);
    if (on && start < 0) start = i;
    if (!on && start >= 0) { out.push([start, i]); start = -1; }
  }
  const merged = [];
  for (const r of out) {
    const last = merged[merged.length - 1];
    if (last && r[0] - last[1] <= joinGap) last[1] = r[1];
    else merged.push([...r]);
  }
  return merged.filter(([a, b]) => b - a >= minLen);
}

/**
 * Columns of crimson panels (one column per team shown), each a list of panels {x, y, w, h} top
 * to bottom. Only columns of 2+ panels count.
 */
export function findPreviewPanels(img) {
  const {width: W, height: H, data} = img;
  const crimson = (x, y) => {
    const i = (y * W + x) * 4;
    return isCrimson(data[i], data[i + 1], data[i + 2]);
  };
  const colFrac = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y < H; y++) if (crimson(x, y)) n++;
    colFrac[x] = n / H;
  }
  const columns = [];
  for (const [x0, x1] of runs(colFrac, v => v >= 0.25, W * 0.05, W * 0.01)) {
    const w = x1 - x0;
    const rowFrac = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      let n = 0;
      for (let x = x0; x < x1; x++) if (crimson(x, y)) n++;
      rowFrac[y] = n / w;
    }
    let bands = runs(rowFrac, v => v >= 0.35, 4, 2);
    const tallest = Math.max(0, ...bands.map(([a, b]) => b - a));
    bands = bands.filter(([a, b]) => b - a >= tallest * 0.7);
    // The type icons make the right end of the panels less red, so the column run stops short of
    // the panel's edge, and scanning for the edge can run into red in the background. Panels have a
    // fixed shape instead: 2.6 times as wide as they are tall.
    const heights = bands.map(([a, b]) => b - a).sort((a, b) => a - b);
    const right = Math.min(W, Math.max(x1, x0 + Math.round(PANEL_RATIO * heights[heights.length >> 1])));
    const panels = bands.map(([y0, y1]) => ({x: x0, y: y0, w: right - x0, h: y1 - y0}))
      .filter(p => p.w / p.h > 1.8 && p.w / p.h < 4);
    if (panels.length >= 2) columns.push(panels.slice(0, 6));
  }
  return columns;
}

function region(img, p, [rx0, rx1, ry0, ry1]) {
  return {
    x0: Math.max(0, Math.round(p.x + rx0 * p.w)), x1: Math.min(img.width, Math.round(p.x + rx1 * p.w)),
    y0: Math.max(0, Math.round(p.y + ry0 * p.h)), y1: Math.min(img.height, Math.round(p.y + ry1 * p.h)),
  };
}

const ICON_SLOTS = [[0.635, 0.80, 0.14, 0.50], [0.815, 0.98, 0.14, 0.50]];

/** The panel's types from its icons: [{type, distance}] (one or two). */
export function readTypes(img, p) {
  const {width: W, data} = img;
  const out = [];
  for (const slot of ICON_SLOTS) {
    const {x0, x1, y0, y1} = region(img, p, slot);
    const px = [];
    let total = 0;
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        total++;
        const i = (y * W + x) * 4;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        // The panel (its crimson is darker than the Fire icon's red) or shadow
        if ((isCrimson(r, g, b) && r < 170) || Math.max(r, g, b) < 60) continue;
        if (r > 215 && g > 215 && b > 215) continue; // the white symbol
        px.push([r, g, b]);
      }
    }
    if (!total || px.length < total * 0.35) continue; // no icon here
    const med = k => px.map(c => c[k]).sort((u, v) => u - v)[px.length >> 1];
    const color = [med(0), med(1), med(2)];
    let best = null;
    for (const [type, c] of Object.entries(TYPE_COLORS)) {
      const d = Math.hypot(color[0] - c[0], color[1] - c[1], color[2] - c[2]);
      if (!best || d < best.distance) best = {type, distance: d};
    }
    out.push(best);
  }
  return out;
}

/** 'M', 'F' or '' (genderless, or not seen) from the round icon under the types. */
export function readGender(img, p) {
  const {width: W, data} = img;
  const {x0, x1, y0, y1} = region(img, p, [0.6, 0.78, 0.56, 0.92]);
  let blue = 0, red = 0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      if (b > 150 && b > r + 60 && b > g + 30) blue++;
      else if (r > 190 && g < 60 && b < 90) red++; // brighter than the panel's crimson
    }
  }
  const area = (x1 - x0) * (y1 - y0);
  if (blue > area * 0.08 && blue > red) return 'M';
  if (red > area * 0.08) return 'F';
  return '';
}

// ---- Picture descriptors ----

const GRID = 16;
const HUES = 12;

/**
 * Shape and colour of a picture given as a foreground mask over RGBA pixels:
 * {aspect, grid: 256 coverage values 0..15, hist: HUES + 3 colour bins summing to 1}.
 */
function descriptor(width, height, rgba, isFg) {
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isFg(x, y)) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  if (x1 < 0) return null;
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  // Square box around the picture, so the grid keeps its proportions.
  const side = Math.max(w, h);
  const ox = x0 - (side - w) / 2, oy = y0 - (side - h) / 2;
  const cover = new Float32Array(GRID * GRID);
  const count = new Float32Array(GRID * GRID);
  const hist = new Float32Array(HUES + 3);
  let fg = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cell = Math.min(GRID - 1, Math.floor((y - oy) / side * GRID)) * GRID + Math.min(GRID - 1, Math.floor((x - ox) / side * GRID));
      count[cell]++;
      if (!isFg(x, y)) continue;
      cover[cell]++;
      fg++;
      const i = (y * width + x) * 4;
      const r = rgba[i] / 255, g = rgba[i + 1] / 255, b = rgba[i + 2] / 255;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      const s = max ? (max - min) / max : 0;
      if (s < 0.25 || max < 0.2) {
        hist[HUES + (max < 0.35 ? 0 : max < 0.7 ? 1 : 2)]++;
      } else {
        let hue = max === r ? (g - b) / (max - min) : max === g ? 2 + (b - r) / (max - min) : 4 + (r - g) / (max - min);
        hue = ((hue * 60) + 360) % 360;
        hist[Math.floor(hue / 360 * HUES) % HUES]++;
      }
    }
  }
  // Cells outside the picture's box count as empty.
  const grid = [];
  for (let c = 0; c < GRID * GRID; c++) {
    const full = (side * side) / (GRID * GRID);
    grid.push(Math.round(Math.min(1, cover[c] / full) * 15));
  }
  return {aspect: Math.round(w / h * 100) / 100, grid: grid.map(v => v.toString(16)).join(''),
    hist: [...hist].map(v => Math.round(v / fg * 1000) / 1000)};
}

/** Descriptor of a reference render (transparent background). */
export function describeRender(width, height, rgba) {
  return descriptor(width, height, rgba, (x, y) => rgba[(y * width + x) * 4 + 3] >= 128);
}

/** Descriptor of the picture in a team preview panel (separated from the panel's background). */
export function describePanel(img, p) {
  const {width: W, data} = img;
  const {x0, x1, y0, y1} = region(img, p, [0.02, 0.63, 0.02, 0.98]);
  const w = x1 - x0, h = y1 - y0;
  // Background per row: the row's median colour (the picture covers well under half of a row).
  const bg = [];
  for (let y = y0; y < y1; y++) {
    const rs = [], gs = [], bs = [];
    for (let x = x0; x < x1; x++) {
      const i = (y * W + x) * 4;
      rs.push(data[i]); gs.push(data[i + 1]); bs.push(data[i + 2]);
    }
    const med = a => a.sort((u, v) => u - v)[a.length >> 1];
    bg.push([med(rs), med(gs), med(bs)]);
  }
  let mask = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const [br, bgc, bb] = bg[y];
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * W + x0 + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const far = Math.hypot(r - br, g - bgc, b - bb) > 55;
      const panelish = isCrimson(r, g, b) && Math.abs(r - br) < 50;
      mask[y * w + x] = far && !panelish ? 1 : 0;
    }
  }
  // Opening (erode, then dilate): removes the thin light streaks crossing the screen.
  const erode = m => m.map((v, i) => {
    if (!v) return 0;
    const x = i % w, y = (i - x) / w;
    if (x === 0 || y === 0 || x === w - 1 || y === h - 1) return 0;
    return m[i - 1] && m[i + 1] && m[i - w] && m[i + w] ? 1 : 0;
  });
  const dilate = m => m.map((v, i) => {
    if (v) return 1;
    const x = i % w, y = (i - x) / w;
    return (x > 0 && m[i - 1]) || (x < w - 1 && m[i + 1]) || (y > 0 && m[i - w]) || (y < h - 1 && m[i + w]) ? 1 : 0;
  });
  mask = dilate(erode(mask));
  // Keep the big pieces (the Pokémon), drop specks.
  const label = new Int32Array(w * h).fill(-1);
  const sizes = [];
  const boxes = [];
  for (let s = 0; s < w * h; s++) {
    if (!mask[s] || label[s] >= 0) continue;
    const id = sizes.length;
    let n = 0;
    const box = {x0: w, y0: h, x1: 0, y1: 0};
    const stack = [s];
    label[s] = id;
    while (stack.length) {
      const q = stack.pop();
      n++;
      const x = q % w, y = (q - x) / w;
      if (x < box.x0) box.x0 = x;
      if (x > box.x1) box.x1 = x;
      if (y < box.y0) box.y0 = y;
      if (y > box.y1) box.y1 = y;
      for (const t of [q - 1, q + 1, q - w, q + w]) {
        if (t < 0 || t >= w * h || !mask[t] || label[t] >= 0) continue;
        if ((t === q - 1 && x === 0) || (t === q + 1 && x === w - 1)) continue;
        label[t] = id;
        stack.push(t);
      }
    }
    sizes.push(n);
    boxes.push(box);
  }
  const biggest = Math.max(0, ...sizes);
  // Drop specks, and the light streaks crossing the screen: long pieces only a few pixels thick.
  const keep = sizes.map((n, i) => {
    if (n < biggest * 0.08) return false;
    if (n === biggest) return true;
    const b = boxes[i];
    const length = Math.hypot(b.x1 - b.x0 + 1, b.y1 - b.y0 + 1);
    return n / length >= p.h * 0.06;
  });
  const crop = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * W + x0 + x) * 4, o = (y * w + x) * 4;
      crop[o] = data[i]; crop[o + 1] = data[i + 1]; crop[o + 2] = data[i + 2]; crop[o + 3] = 255;
    }
  }
  return descriptor(w, h, crop, (x, y) => {
    const l = label[y * w + x];
    return l >= 0 && keep[l];
  });
}

/** Shape similarity of two grids, 0..1 (mirrored: the picture may face the other way). */
function shapeScore(a, b, mirror) {
  let diff = 0;
  for (let y = 0; y < GRID; y++) {
    for (let x = 0; x < GRID; x++) {
      const bx = mirror ? GRID - 1 - x : x;
      diff += Math.abs(parseInt(a[y * GRID + x], 16) - parseInt(b[y * GRID + bx], 16));
    }
  }
  return Math.max(0, 1 - diff / (15 * GRID * GRID) * 4); // most cells are empty in both: scale up
}

/** Hue bins spread half into their neighbours: in-game lighting shifts colours a little. */
function soften(hist) {
  return hist.map((v, i) => {
    if (i >= HUES) return v;
    return 0.5 * v + 0.25 * (hist[(i + 1) % HUES] + hist[(i + HUES - 1) % HUES]);
  });
}

/**
 * 0..1: how alike two descriptors are. Colours count most: the in-game pictures use the same
 * models as HOME but not always the same pose, so the shape and proportions only help a little.
 */
export function compare(a, b) {
  if (!a || !b) return 0;
  const shape = Math.max(shapeScore(a.grid, b.grid, false), shapeScore(a.grid, b.grid, true));
  const ha = soften(a.hist), hb = soften(b.hist);
  let colour = 0;
  for (let i = 0; i < ha.length; i++) colour += Math.min(ha[i], hb[i]);
  const aspect = Math.min(a.aspect, b.aspect) / Math.max(a.aspect, b.aspect);
  return 0.25 * shape + 0.6 * colour + 0.15 * aspect;
}

/**
 * Candidates for one panel, best first: [{name, score}].
 * ctx: {dex, format, sprites: {name: descriptor}, usageOrder: [names]}.
 */
export function rankPanel(read, ctx) {
  const {dex, format, sprites, usageOrder = []} = ctx;
  const types = read.types.map(t => t.type).sort().join('/');
  const legal = Object.entries(dex.species).filter(([, s]) => !s.formats || s.formats.includes(format));
  const usageRank = name => {
    const i = usageOrder.findIndex(u => u === name || dex.formes[u]?.base === name);
    return i < 0 ? 1 : i / Math.max(1, usageOrder.length);
  };
  // A gender icon rules out genderless Pokémon and the other gender's forme (Indeedee-F...).
  const genderOk = s => !read.gender || !s.gender || s.gender === 'MF' || s.gender === read.gender;
  return legal.map(([name, s]) => {
    const typeMatch = !!types && [...s.types].sort().join('/') === types;
    const hasPicture = !!sprites[name];
    const picture = compare(read.picture, sprites[name]);
    const gender = genderOk(s);
    const score = (typeMatch ? 1 : 0) + picture + (gender ? 0 : -0.5) + 0.1 * (1 - usageRank(name));
    return {name, score, typeMatch, picture, hasPicture, genderOk: gender};
  }).sort((a, b) => b.score - a.score);
}

/**
 * Whether the best candidate can be used without a look: its types matched, it fits the gender
 * icon, it is clearly ahead of the next one, and no other candidate with the same types is
 * missing its reference picture (it couldn't be compared, so it might be the real one).
 */
export function isSure(ranked) {
  const [top, next] = ranked;
  if (!top || !top.typeMatch || !top.genderOk || !top.hasPicture) return false;
  if (ranked.some(r => r !== top && r.typeMatch && r.genderOk && !r.hasPicture)) return false;
  return !next || top.score - next.score >= 0.08;
}
