// Screenshot import, step 1: find things on an in-game team screenshot (no text reading here).
//
// The team screen has six purple panels (2 columns x 3 rows) under a purple top bar (slot, Team ID,
// player) and a two-way tab: "Moves & More" | "Stats". The selected tab is lime green, so its side
// says which page this is, whatever the game language. Everything inside a panel sits at a fixed
// place relative to the panel, so panels are found first and fields are cropped relative to them;
// that copes with any resolution and with screenshots or video frames cropped differently.
//
// Images are {width, height, data} with RGBA bytes (canvas ImageData).

const isPurple = (r, g, b) => b - g >= 30 && b - r >= 20;
const isLime = (r, g, b) => g >= 170 && b <= 120 && r >= 120 && g - b >= 90;

/** [start, end) runs where test(values[i]) holds for at least minLen items in a row. */
function runs(values, test, minLen) {
  const out = [];
  let start = -1;
  for (let i = 0; i <= values.length; i++) {
    const on = i < values.length && test(values[i]);
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      if (i - start >= minLen) out.push([start, i]);
      start = -1;
    }
  }
  return out;
}

function purpleColumns(img, y0, y1) {
  const {width: W, data} = img;
  const frac = new Float32Array(W);
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = y0; y < y1; y++) {
      const i = (y * W + x) * 4;
      if (isPurple(data[i], data[i + 1], data[i + 2])) n++;
    }
    frac[x] = n / (y1 - y0);
  }
  return frac;
}

/**
 * Finds the panels, the top bar and which page this is.
 * Returns {panels: [{x, y, w, h}] in reading order, kind: 'moves'|'stats'|null, topBar: {x, y, w, h}|null}.
 */
export function analyze(img) {
  const {width: W, height: H, data} = img;
  const rowFrac = new Float32Array(H);
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (isPurple(data[i], data[i + 1], data[i + 2])) n++;
    }
    rowFrac[y] = n / W;
  }
  const allBands = runs(rowFrac, v => v >= 0.3, Math.max(4, H * 0.02));
  if (!allBands.length) return {panels: [], kind: null, topBar: null};
  const tallest = Math.max(...allBands.map(([a, b]) => b - a));
  const bands = allBands.filter(([a, b]) => b - a >= tallest * 0.6);

  const panels = [];
  for (const [y0, y1] of bands) {
    const frac = purpleColumns(img, y0, y1);
    // White text and icons break a panel into pieces: join pieces closer than 2% of the image.
    const merged = [];
    for (const c of runs(frac, v => v >= 0.25, 1)) {
      const last = merged[merged.length - 1];
      if (last && c[0] - last[1] <= W * 0.02) last[1] = c[1];
      else merged.push([...c]);
    }
    for (const [x0, x1] of merged) {
      const w = x1 - x0, h = y1 - y0;
      // A panel is about 3.9 times as wide as it is tall.
      if (w >= W * 0.2 && w / h > 3 && w / h < 5) panels.push({x: x0, y: y0, w, h});
    }
  }
  if (!panels.length) return {panels, kind: null, topBar: null};

  // Top bar: the purple band right above the first panel row (lower than a panel).
  const firstTop = panels[0].y;
  let topBar = null;
  const above = allBands.filter(([, b]) => b <= firstTop);
  if (above.length) {
    const [y0, y1] = above[above.length - 1];
    if (y1 - y0 >= panels[0].h * 0.2 && y1 - y0 < panels[0].h * 0.8) {
      const cols = runs(purpleColumns(img, y0, y1), v => v >= 0.5, 1);
      if (cols.length) topBar = {x: cols[0][0], y: y0, w: cols[cols.length - 1][1] - cols[0][0], h: y1 - y0};
    }
  }

  // The selected tab (lime) between the top bar and the panels: left half = Moves & More.
  let sum = 0, n = 0;
  for (let y = topBar ? topBar.y + topBar.h : 0; y < firstTop; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      if (isLime(data[i], data[i + 1], data[i + 2])) { sum += x; n++; }
    }
  }
  const left = Math.min(...panels.map(p => p.x));
  const right = Math.max(...panels.map(p => p.x + p.w));
  const kind = n < 20 ? null : sum / n < (left + right) / 2 ? 'moves' : 'stats';

  panels.sort((a, b) => (Math.abs(a.y - b.y) > a.h / 2 ? a.y - b.y : a.x - b.x));
  return {panels, kind, topBar};
}

// ---- Fields: [x0, x1, y0, y1] relative to the panel ----
// pick: which ink group to keep: 'first' (text; later groups are icons or the big slot number),
// 'last' (a stat value: the label and nature arrow come before it), 'all'.
// gap: what counts as a gap between groups, relative to the panel width.

const MOVE_ROWS = [0.167, 0.40, 0.636, 0.864];
const STAT_ROWS = [0.378, 0.609, 0.835];
const NAME = {key: 'name', box: [0.09, 0.62, 0.02, 0.28], pick: 'first', gap: 0.035};

export const MOVES_FIELDS = [
  NAME,
  {key: 'ability', box: [0.10, 0.62, 0.28, 0.51], pick: 'first', gap: 0.04},
  {key: 'item', box: [0.105, 0.62, 0.51, 0.76], pick: 'first', gap: 0.04},
  ...MOVE_ROWS.map((c, i) => ({key: `move${i}`, box: [0.665, 0.985, c - 0.115, c + 0.115], pick: 'first', gap: 0.04})),
];

export const STATS_FIELDS = [
  NAME,
  ...['hp', 'atk', 'def', 'spa', 'spd', 'spe'].flatMap((stat, i) => {
    const row = STAT_ROWS[i % 3];
    const [value, sp] = i < 3 ? [[0.20, 0.385], [0.395, 0.48]] : [[0.66, 0.855], [0.865, 0.975]];
    return [
      {key: `${stat}.value`, box: [...value, row - 0.11, row + 0.11], pick: 'last', gap: 0.035, digits: true},
      {key: `${stat}.sp`, box: [...sp, row - 0.11, row + 0.11], pick: 'all', gap: 0.035, digits: true},
    ];
  }),
];

/** The Team ID part of the top bar (the label is in the game language, the ID is 10 letters/digits). */
export const TEAM_ID_BOX = [0.22, 0.62, 0.1, 0.9];

/**
 * Two ways to turn white text on purple into black text on white: soft keeps the anti-aliasing
 * (better for small CJK characters), hard is crisper (better for clean Latin text). Reading both
 * and keeping whichever matches a real name best beats either one alone.
 */
export const VARIANTS = [{k: 1.5, c: 80}, {k: 2.5, c: 100}];

function inkLevel(r, g, b, variant) {
  const mn = Math.min(r, g, b), mx = Math.max(r, g, b);
  const white = mn - (mx - mn) * 1.5; // high for white text, low for purple and coloured icons
  return Math.max(0, Math.min(255, 255 - (white - variant.c) * variant.k));
}

/**
 * Crops one field out of a panel (or any box), keeps the chosen ink group, scales it so text is
 * about 40 px tall and pads it. Returns an RGBA image, or null if the field is blank.
 */
export function extractField(img, box, rel, {pick = 'all', gap = 0.03} = {}, variant = VARIANTS[0]) {
  const {width: W, data} = img;
  const [rx0, rx1, ry0, ry1] = rel;
  const x0 = Math.round(box.x + rx0 * box.w), x1 = Math.round(box.x + rx1 * box.w);
  const y0 = Math.round(box.y + ry0 * box.h), y1 = Math.round(box.y + ry1 * box.h);
  const w = x1 - x0, h = y1 - y0;
  if (w <= 0 || h <= 0) return null;
  const gray = new Uint8ClampedArray(w * h);
  const colInk = new Uint16Array(w);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * W + x0 + x) * 4;
      const v = inkLevel(data[i], data[i + 1], data[i + 2], variant);
      gray[y * w + x] = v;
      if (v < 160) colInk[x]++;
    }
  }
  // Ink groups: columns with ink, split at gaps wider than `gap` (relative to the panel width).
  const maxGap = Math.max(2, gap * (box.panelW || box.w));
  const groups = [];
  let start = -1, lastInk = -1;
  for (let x = 0; x < w; x++) {
    if (!colInk[x]) continue;
    if (start < 0) start = x;
    else if (x - lastInk > maxGap) { groups.push([start, lastInk + 1]); start = x; }
    lastInk = x;
  }
  if (start >= 0) groups.push([start, lastInk + 1]);
  if (!groups.length) return null;
  let range;
  if (pick === 'first') {
    // Skip a sliver at the very start (the edge of the Pokémon's sprite overlapping the name).
    const minWidth = 0.025 * (box.panelW || box.w);
    range = groups.find(([a, b]) => b - a >= minWidth) || groups[0];
  } else if (pick === 'last') {
    range = groups[groups.length - 1];
  } else {
    range = [groups[0][0], groups[groups.length - 1][1]];
  }
  const scale = Math.max(1, Math.min(6, 40 / (h * 0.55)));
  const pad = 8;
  const cx0 = Math.max(0, range[0] - 2), cx1 = Math.min(w, range[1] + 2);
  const ow = Math.round((cx1 - cx0) * scale) + pad * 2, oh = Math.round(h * scale) + pad * 2;
  const out = new Uint8ClampedArray(ow * oh * 4).fill(255);
  for (let y = pad; y < oh - pad; y++) {
    const sy = Math.min((y - pad) / scale, h - 1);
    const iy = Math.floor(sy), fy = sy - iy, iy1 = Math.min(iy + 1, h - 1);
    for (let x = pad; x < ow - pad; x++) {
      const sx = Math.min(cx0 + (x - pad) / scale, cx1 - 1);
      const ix = Math.floor(sx), fx = sx - ix, ix1 = Math.min(ix + 1, cx1 - 1);
      const v = gray[iy * w + ix] * (1 - fx) * (1 - fy) + gray[iy * w + ix1] * fx * (1 - fy) +
        gray[iy1 * w + ix] * (1 - fx) * fy + gray[iy1 * w + ix1] * fx * fy;
      const o = (y * ow + x) * 4;
      out[o] = out[o + 1] = out[o + 2] = v;
    }
  }
  return {width: ow, height: oh, data: out};
}
