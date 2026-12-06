// Screenshot import, step 2: read the text in each field with Tesseract.js (open-source OCR that runs
// in the browser; the screenshots never leave this computer). The engine (~5 MB) and the language
// data (1-3 MB each) are downloaded from jsDelivr the first time and cached by the browser.

import {MOVES_FIELDS, STATS_FIELDS, TEAM_ID_BOX, VARIANTS, analyze, extractField} from './layout.js';

const TESSERACT = 'https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/dist/tesseract.min.js';
const TESSERACT_SRI = 'sha384-2BQ3U3OdKOb0Uczxqr41I9UvZkzr4V9Hv8uSzMMZAlmhsFClvdZX5wi5fDCzG+tM';

/** Game languages: our names file, Tesseract's language, and how the language calls itself. */
export const GAME_LANGS = [
  {id: 'en', tess: 'eng', label: 'English'},
  {id: 'ja', tess: 'jpn', label: '日本語'},
  {id: 'ko', tess: 'kor', label: '한국어'},
  {id: 'zh-Hans', tess: 'chi_sim', label: '简体中文'},
  {id: 'zh-Hant', tess: 'chi_tra', label: '繁體中文'},
  {id: 'fr', tess: 'fra', label: 'Français'},
  {id: 'de', tess: 'deu', label: 'Deutsch'},
  {id: 'es', tess: 'spa', label: 'Español'},
  {id: 'it', tess: 'ita', label: 'Italiano'},
];

/** The browser's language as a game language (zh-TW/HK -> Traditional), English if none fits. */
export function defaultGameLang() {
  for (const tag of navigator.languages || [navigator.language || 'en']) {
    const t = tag.toLowerCase();
    if (t.startsWith('zh')) return /hant|tw|hk|mo/.test(t) ? 'zh-Hant' : 'zh-Hans';
    const found = GAME_LANGS.find(l => l.id === t.slice(0, 2));
    if (found) return found.id;
  }
  return 'en';
}

let library = null;

function loadLibrary() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  library ||= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = TESSERACT;
    script.integrity = TESSERACT_SRI;
    script.crossOrigin = 'anonymous';
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => {
      library = null;
      script.remove();
      reject(new Error('Could not download the text recognition engine. Check your internet connection.'));
    };
    document.head.append(script);
  });
  return library;
}

/** Decodes an image file into RGBA pixels. */
export async function decodeImage(file) {
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close?.();
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

/** What kind of screenshot this is, without reading any text: {kind, panels, topBar}. */
export function inspect(image) {
  return analyze(image);
}

function toCanvas(crop) {
  const canvas = document.createElement('canvas');
  canvas.width = crop.width;
  canvas.height = crop.height;
  canvas.getContext('2d').putImageData(new ImageData(crop.data, crop.width, crop.height), 0, 0);
  return canvas;
}

const SINGLE_LINE = '7';
const DIGITS = '0123456789';
const ID_CHARS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ:';

/**
 * Reads every field of the given screenshots.
 * shots: [{image, kind, panels, topBar}] (kind 'moves' or 'stats'); lang: a GAME_LANGS id.
 * onProgress(message, done, total). Returns {pages: {moves?, stats?}, teamIdTexts}.
 */
export async function readShots(shots, lang, onProgress = () => {}) {
  const {tess} = GAME_LANGS.find(l => l.id === lang) || GAME_LANGS[0];
  onProgress('Downloading the text recognition engine (first time only)…', 0, 1);
  const Tesseract = await loadLibrary();
  onProgress('Loading the language data (first time only)…', 0, 1);
  // One worker reads names in the game's language; one reads numbers and the Team ID (English data
  // reads digits and Latin letters best, whatever the game language).
  const [text, numbers] = await Promise.all([
    Tesseract.createWorker(tess, 1),
    Tesseract.createWorker('eng', 1),
  ]);
  try {
    await text.setParameters({tessedit_pageseg_mode: SINGLE_LINE, preserve_interword_spaces: '1'});
    await numbers.setParameters({tessedit_pageseg_mode: SINGLE_LINE, tessedit_char_whitelist: ID_CHARS});
    const jobs = [];
    const pages = {};
    const teamIdTexts = [];
    for (const shot of shots) {
      const fields = shot.kind === 'stats' ? STATS_FIELDS : MOVES_FIELDS;
      const reads = shot.panels.map(() => ({}));
      pages[shot.kind] = reads;
      shot.panels.forEach((panel, p) => {
        for (const field of fields) {
          reads[p][field.key] = [];
          for (const variant of VARIANTS) {
            jobs.push({image: shot.image, box: panel, rel: field.box, field, variant, digits: field.digits,
              done: t => reads[p][field.key].push(t)});
          }
        }
      });
      if (shot.topBar) {
        for (const variant of VARIANTS) {
          jobs.push({image: shot.image, box: shot.topBar, rel: TEAM_ID_BOX, field: {pick: 'all', gap: 0.05}, variant,
            id: true, done: t => teamIdTexts.push(t)});
        }
      }
    }
    // The numbers worker reads the Team ID first (letters allowed), then only digits.
    jobs.sort((a, b) => (b.id ? 1 : 0) - (a.id ? 1 : 0));
    let done = 0;
    let digitsOnly = false;
    for (const job of jobs) {
      onProgress('Reading the screenshots…', done, jobs.length);
      const crop = extractField(job.image, job.box, job.rel, job.field, job.variant);
      let result = '';
      if (crop) {
        const worker = job.digits || job.id ? numbers : text;
        if (job.digits && !digitsOnly) {
          await numbers.setParameters({tessedit_char_whitelist: DIGITS});
          digitsOnly = true;
        }
        result = (await worker.recognize(toCanvas(crop))).data.text.trim();
      }
      job.done(result);
      done++;
    }
    onProgress('Done.', jobs.length, jobs.length);
    return {pages, teamIdTexts};
  } finally {
    text.terminate();
    numbers.terminate();
  }
}
