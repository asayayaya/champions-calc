// Screenshot import, step 3: turn the text read off the screenshots into team sets.
//
// OCR makes small mistakes, so nothing read is used as is: every field is matched against the
// official names (in the game's language) of what can actually be there: the Pokémon's own
// abilities and moves, the items legal in the format. Each field comes back with the best match,
// the other likely options and whether the match is sure enough not to need a look.
//
// The Stats page shows stat values and Stat Points but the nature only as arrows; the nature is
// worked out from the numbers instead (Champions level 50 stats are exact), which also catches
// misread Stat Points.

export const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
const MAX_SP = 32;
const MAX_TOTAL_SP = 66;
const ACCEPT = 0.45; // below this a field is left blank
const SURE = 0.75;   // at or above this (and well ahead of the next option) it needs no look

// ---- Text matching ----

/** Case, width (full-width Ｙ), punctuation, spaces and Latin accents don't matter. */
export function normalize(text) {
  return String(text || '').normalize('NFKC').toLowerCase()
    .replace(/[À-ɏ]/g, ch => ch.normalize('NFD')[0])
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Edit distance between a and b, and between b and the best-matching part of a (a may have junk around it). */
function distances(a, b) {
  const la = a.length, lb = b.length;
  // rows over b, columns over a; `full` charges for a's ends, `part` doesn't.
  let full = new Array(la + 1), part = new Array(la + 1);
  for (let j = 0; j <= la; j++) { full[j] = j; part[j] = 0; }
  for (let i = 1; i <= lb; i++) {
    const nf = [i], np = [i];
    for (let j = 1; j <= la; j++) {
      const cost = a[j - 1] === b[i - 1] ? 0 : 1;
      nf[j] = Math.min(full[j] + 1, nf[j - 1] + 1, full[j - 1] + cost);
      np[j] = Math.min(part[j] + 1, np[j - 1] + 1, part[j - 1] + cost);
    }
    full = nf;
    part = np;
  }
  return {full: full[la], part: Math.min(...part)};
}

const SMALL_KANA = {ぁ: 'あ', ぃ: 'い', ぅ: 'う', ぇ: 'え', ぉ: 'お', っ: 'つ', ゃ: 'や', ゅ: 'ゆ', ょ: 'よ', ゎ: 'わ', ゕ: 'か', ゖ: 'け'};

/**
 * Coarser still, for the mistakes OCR makes in Japanese and Korean: katakana = hiragana, small kana
 * = big kana, voiced marks dropped (じ = し), and Korean syllables split into their letters (jamo),
 * so one wrong letter in a syllable costs a third of a character instead of a whole one.
 */
function fold(text) {
  return normalize(text)
    .replace(/[ァ-ヶ]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 0x60))
    .replace(/[ぁぃぅぇぉっゃゅょゎゕゖ]/g, ch => SMALL_KANA[ch])
    .normalize('NFD')
    .replace(/[゙゚]/g, '');
}

function score(a, b) {
  if (!a || !b) return 0;
  const {full, part} = distances(a, b);
  const whole = 1 - full / Math.max(a.length, b.length);
  // Junk around the name (an icon read as a letter) costs a little, not as much as a wrong letter.
  const extra = Math.max(0, a.length - b.length - part);
  const inside = (1 - part / b.length) * (b.length / (b.length + 0.25 * extra));
  return Math.max(whole, inside);
}

/** 0..1: how well text read off the screen matches a name. */
export function similarity(read, name) {
  const exact = score(normalize(read), normalize(name));
  if (exact >= 0.98) return exact;
  // Folded matches count a little less, so an exact match still wins a tie.
  return Math.max(exact, 0.95 * score(fold(read), fold(name)));
}

/**
 * Scores every value of a {localName: value} table against the texts read for one field
 * (one text per image-processing variant). Returns Map value -> best score.
 */
function scoreTable(texts, table) {
  const scores = new Map();
  const reads = texts.filter(t => normalize(t));
  if (!reads.length) return scores;
  for (const [name, value] of Object.entries(table)) {
    let best = 0;
    for (const t of reads) best = Math.max(best, similarity(t, name));
    if (best > (scores.get(value) || 0)) scores.set(value, best);
  }
  return scores;
}

/** A field result: {value, sure, options: [{value, score}], read} from candidate values and their scores. */
function pick(candidates, scores, read, {accept = ACCEPT} = {}) {
  const options = [...new Set(candidates)]
    .map(value => ({value, score: scores.get(value) || 0}))
    .sort((a, b) => b.score - a.score);
  const [top, next] = options;
  const ok = top && top.score >= accept;
  return {
    value: ok ? top.value : '',
    // Sure: a close match well ahead of the next option, or the only exact one (Garchompite read
    // exactly beats Garchompite Z, unless another reading matched Garchompite Z exactly too).
    sure: !!ok && top.score >= SURE &&
      (!next || top.score - next.score >= 0.15 || (top.score >= 0.98 && next.score < 0.98)),
    options: options.slice(0, 8),
    read,
  };
}

const readText = texts => (texts || []).find(t => normalize(t)) || '';
/** Nothing there to read (no ink in the box), as opposed to ink that couldn't be read (''). */
const blank = texts => !texts || texts.every(t => t == null);

// ---- Stats ----

function multiplier(nature, stat) {
  return nature.plus === stat ? 1.1 : nature.minus === stat ? 0.9 : 1;
}

/** Level 50 stat in Champions (same as data.js calcStat). */
function statValue(stat, base, sp, nature) {
  if (stat === 'hp') return base + sp + 75;
  return Math.floor((base + sp + 20) * multiplier(nature, stat));
}

/** Every SP that gives this stat (a lowered stat can round two neighbouring SPs to the same value). */
function spsFor(stat, base, value, nature) {
  const out = [];
  for (let sp = 0; sp <= MAX_SP; sp++) if (statValue(stat, base, sp, nature) === value) out.push(sp);
  return out;
}

const numbers = (texts, max) => [...new Set(texts.map(t => String(t || '').replace(/\D/g, ''))
  .filter(Boolean).map(Number).filter(n => n <= max))];

/**
 * Stat Points for one nature: per stat, the SP that gives the value read and agrees with the SP
 * read (2 points), else one that gives the value (1 point), else the SP read (0, unsure).
 * Returns {sps, score, unsure: [stats that didn't add up]}.
 */
export function fitNature(stats, readStats, nature) {
  let score = 0;
  const sps = {};
  const unsure = [];
  for (const stat of STATS) {
    const values = numbers(readStats[stat]?.value || [], 999);
    const spReads = numbers(readStats[stat]?.sp || [], MAX_SP);
    const fromValues = values.flatMap(v => spsFor(stat, stats[stat], v, nature));
    const agreed = fromValues.find(sp => spReads.includes(sp));
    if (agreed != null) {
      score += 2;
      sps[stat] = agreed;
    } else if (fromValues.length) {
      score += 1;
      sps[stat] = fromValues[0];
      unsure.push(stat);
    } else {
      sps[stat] = spReads[0] ?? 0;
      unsure.push(stat);
    }
  }
  if (STATS.reduce((t, s) => t + sps[s], 0) > MAX_TOTAL_SP) score -= 6;
  return {sps, score, unsure};
}

/**
 * Best nature and Stat Points for a forme from the Stats page numbers.
 * Returns {nature, sps, fit (0..1), natureSure, sure, unsure: [stats that didn't add up]}.
 */
export function solveStats(stats, readStats, natures) {
  let best = null;
  const tried = new Set();
  for (const [name, nature] of Object.entries(natures)) {
    const key = `${nature.plus || ''}/${nature.minus || ''}`;
    if (tried.has(key)) continue; // the 5 neutral natures are the same
    tried.add(key);
    const {sps, score, unsure} = fitNature(stats, readStats, nature);
    const result = {nature: name, neutral: !nature.plus, sps, score, unsure};
    if (!best || score > best.score || (score === best.score && result.neutral && !best.neutral)) {
      if (best && score === best.score) result.tie = true;
      best = result;
    } else if (score === best.score) {
      best.tie = true;
    }
  }
  // The nature is sure when no other nature fits the numbers as well; the Stat Points when every
  // stat added up (value, nature and the Stat Points read all agree).
  return {
    nature: best.nature, sps: best.sps, fit: Math.max(0, best.score) / 12,
    natureSure: !best.tie, sure: !best.unsure.length, unsure: best.unsure,
  };
}

// ---- Team ----

/**
 * The in-game Team ID: exactly 10 letters and digits after the (localized) "Team ID:" label. The
 * part after the colon (or, if the colon wasn't read, the last word) must be the whole ID, so a
 * misread never borrows letters from the label.
 */
export function parseTeamId(texts) {
  for (const t of texts) {
    const text = String(t || '').toUpperCase().trim();
    const token = /[:：]/.test(text) ? text.split(/[:：]/).pop() : text.split(/\s+/).pop();
    const id = token.replace(/\s+/g, '');
    if (/^[A-Z0-9]{10}$/.test(id)) return id;
  }
  return '';
}

/** The most likely species (national dex number) for some name readings, with its score. */
export function bestSpecies(texts, names) {
  let best = {num: null, score: 0};
  for (const [num, score] of scoreTable(texts || [], names.species)) if (score > best.score) best = {num, score};
  return best;
}

const NEUTRAL = 'Hardy';

/**
 * pages: {moves?: [panel reads], stats?: [panel reads]} where a panel read is {fieldKey: [texts]}.
 * ctx: {dex, names (one language), format, usageOrder: [species names, most used first]}.
 * overrides: {slotIndex: species} the user picked in the preview ('' = leave the slot out).
 * Returns [{species, item, ability, moves: [4], nature, sps}] as field results (see pick()).
 */
export function buildSlots(pages, ctx, overrides = {}) {
  const {dex, names, format, usageOrder = []} = ctx;
  const count = Math.max(pages.moves?.length || 0, pages.stats?.length || 0);
  const formes = Object.entries(dex.species).filter(([, s]) => !s.formats || s.formats.includes(format));
  const legalItems = Object.entries(dex.items)
    .filter(([, it]) => !it.formats || it.formats.includes(format)).map(([n]) => n);
  const rank = name => {
    const i = usageOrder.findIndex(u => u === name || dex.formes[u]?.base === name);
    return i < 0 ? 9999 : i;
  };
  const megaHolders = new Set(Object.values(dex.items).flatMap(it => Object.keys(it.megaStone || {})));
  const slots = [];
  for (let i = 0; i < count; i++) {
    const m = pages.moves?.[i] || null;
    const st = pages.stats?.[i] || null;
    const nameTexts = [...(m?.name || []), ...(st?.name || [])];
    const nameScores = scoreTable(nameTexts, names.species);
    const abilityScores = m ? scoreTable(m.ability, names.abilities) : new Map();
    const moveScores = m ? [0, 1, 2, 3].map(k => scoreTable(m[`move${k}`], names.moves)) : [];
    const readStats = st ? Object.fromEntries(STATS.map(s => [s, {value: st[`${s}.value`], sp: st[`${s}.sp`]}])) : null;
    if (overrides[i] === '') {
      slots.push({species: {value: '', sure: true, options: [], read: readText(nameTexts)}});
      continue;
    }

    // Pick the forme that best explains everything: its name, ability, moves and stats.
    const ranked = formes.map(([name, s]) => {
      const nameScore = nameScores.get(s.num) || 0;
      const ability = Math.max(0, ...s.abilities.map(a => abilityScores.get(a) || 0));
      const moves = moveScores.map(scores => Math.max(0, ...s.moves.map(mv => scores.get(mv) || 0)));
      const stats = readStats ? solveStats(s.stats, readStats, dex.natures) : null;
      const total = 3 * nameScore + ability + (moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : 0) +
        (stats ? 1.5 * stats.fit : 0);
      const movesMean = moves.length ? moves.reduce((a, b) => a + b, 0) / moves.length : 0;
      return {name, s, nameScore, ability, movesMean, total, stats};
    }).sort((a, b) => b.total - a.total || rank(a.name) - rank(b.name) ||
      a.name.split('-').length - b.name.split('-').length);
    const chosen = overrides[i] && ranked.find(r => r.name === overrides[i]);
    const top = chosen || ranked[0];
    // A nickname instead of the species name: still found if its ability and moves are clear.
    const found = top && (chosen || top.nameScore >= ACCEPT || (top.ability >= SURE && top.movesMean >= SURE)) ? top : null;
    const slot = {};
    if (!found) {
      slot.species = {value: '', sure: false, options: ranked.slice(0, 8).map(r => ({value: r.name, score: r.nameScore})),
        read: readText(nameTexts)};
      slots.push(slot);
      continue;
    }
    // Formes that differ in something that matters and fit equally well: ask. Only looks-only formes
    // (Vivillon patterns) count as the same; formes with their own Mega (Tatsugiri) don't.
    const same = (a, b) => !megaHolders.has(a.name) && !megaHolders.has(b.name) &&
      JSON.stringify([a.s.stats, a.s.types, a.s.abilities]) === JSON.stringify([b.s.stats, b.s.types, b.s.abilities]);
    const rivals = ranked.filter(r => r !== top && r.s.num === top.s.num && top.total - r.total < 0.05 && !same(r, top));
    slot.species = {
      value: top.name,
      sure: !!chosen || (top.nameScore >= SURE && !rivals.length),
      options: [top, ...ranked.filter(r => r !== top && (r.s.num === top.s.num || r.nameScore >= ACCEPT))]
        .slice(0, 8).map(r => ({value: r.name, score: r.nameScore})),
      read: readText(nameTexts),
    };
    const s = top.s;

    if (m) {
      slot.ability = pick(s.abilities, abilityScores, readText(m.ability), {accept: s.abilities.length <= 3 ? 0.3 : ACCEPT});
      // An empty box is no item; text that couldn't be read is left blank for the user to fill in.
      slot.item = blank(m.item)
        ? {value: '', sure: true, options: [], read: ''}
        : pick(legalItems, scoreTable(m.item, names.items), readText(m.item));
      // Moves: each one once; when two fields want the same move, the better match keeps it.
      const moveFields = [0, 1, 2, 3].map(k => pick(s.moves, moveScores[k], readText(m[`move${k}`])));
      const order = [0, 1, 2, 3].sort((a, b) =>
        (moveFields[b].options[0]?.score || 0) - (moveFields[a].options[0]?.score || 0));
      const taken = new Set();
      for (const k of order) {
        const f = moveFields[k];
        if (blank(m[`move${k}`])) { f.value = ''; f.sure = true; continue; }
        const free = f.options.filter(o => !taken.has(o.value));
        if (f.value && taken.has(f.value)) {
          f.value = free[0] && free[0].score >= ACCEPT ? free[0].value : '';
          f.sure = false;
        }
        if (f.value) taken.add(f.value);
      }
      slot.moves = moveFields;
    }
    if (top.stats) {
      slot.readStats = readStats; // to refit the Stat Points if the user picks another nature
      slot.nature = {value: top.stats.nature, sure: top.stats.natureSure, options: [], read: ''};
      slot.sps = {value: top.stats.sps, sure: top.stats.sure, unsure: top.stats.unsure};
    } else {
      slot.nature = {value: NEUTRAL, sure: true, missing: true, options: [], read: ''};
      slot.sps = {value: Object.fromEntries(STATS.map(st => [st, 0])), sure: true, missing: true, unsure: []};
    }
    slots.push(slot);
  }
  return slots;
}

/** Field results -> a team set ({species, item, ...} as the store keeps it). */
export function toSet(slot, dex) {
  const species = slot.species.value;
  const forme = dex.formes[species];
  return {
    species: forme ? forme.base : species,
    nickname: '',
    item: slot.item?.value || '',
    ability: slot.ability?.value || '',
    nature: slot.nature?.value || NEUTRAL,
    sps: {...(slot.sps?.value || {})},
    moves: [0, 1, 2, 3].map(k => slot.moves?.[k]?.value || ''),
  };
}
