// Screenshot import dialog: drop/paste/choose the in-game team screenshots, read them, check the
// result (fields that weren't read clearly are highlighted and can be changed), then import.

import {STATS, STAT_LABEL, dex, natureLabel, usageList} from '../data.js';
import {h, showDialog, sprite} from '../dom.js';
import {Cancelled, GAME_LANGS, decodeImage, defaultGameLang, inspect, readShots} from './ocr.js';
import {bestSpecies, buildSlots, fitNature, parseTeamId, toSet} from './read.js';

const LANG_KEY = 'ext.tb.shotLang';
const KIND_LABEL = {moves: 'Moves & More', stats: 'Stats'};
const namesCache = {};

function loadNames(lang) {
  namesCache[lang] ||= fetch(`./ext/data/names/${lang}.json`).then(res => {
    if (!res.ok) throw new Error('The name data for screenshots is missing on the site today. Try again tomorrow.');
    return res.json();
  }).catch(err => {
    delete namesCache[lang];
    throw err;
  });
  return namesCache[lang];
}

/**
 * title: dialog heading; format: 'Doubles'|'Singles' (what's legal); confirmLabel: the import button;
 * onImport({sets, teamId}): does the import (may throw to show an error).
 */
export function openScreenshotImport({title, format, confirmLabel, onImport}) {
  const shots = []; // {file, url, image, kind, panels, topBar}
  let lang = GAME_LANGS.some(l => l.id === localStorage.getItem(LANG_KEY)) ? localStorage.getItem(LANG_KEY) : defaultGameLang();
  let read = null; // {pages, teamIdTexts, names}
  let slots = null;
  let overrides = {};
  let runId = 0;
  let queue = Promise.resolve(); // screenshots are taken in the order they were given
  let autoTeamId = ''; // the Team ID last filled in from a screenshot (not typed by the user)

  const dialog = h('dialog', {class: 'tb-dialog tb-shot'});
  const fileInput = h('input', {type: 'file', accept: 'image/*', multiple: true, hidden: true,
    onchange: () => { addFiles(fileInput.files); fileInput.value = ''; }});
  const langSelect = h('select', {
    class: 'tb-input', 'aria-label': 'Game language',
    onchange: () => {
      lang = langSelect.value;
      localStorage.setItem(LANG_KEY, lang);
      readAll();
    },
  }, GAME_LANGS.map(l => h('option', {value: l.id, selected: l.id === lang || null}, l.label)));
  const thumbs = h('div', {class: 'tb-shot-thumbs'});
  const drop = h('div', {class: 'tb-shot-drop', tabindex: 0},
    h('div', null, 'Drop screenshots here, paste them (Ctrl+V), or ',
      h('button', {class: 'tb-link', onclick: () => fileInput.click()}, 'choose files'), '.'),
    thumbs);
  const status = h('p', {class: 'tb-small tb-muted tb-shot-status'});
  const results = h('div', {class: 'tb-shot-results'});
  const teamIdInput = h('input', {class: 'tb-input tb-teamid', maxlength: 40, placeholder: 'Team ID (optional)'});
  const confirm = h('button', {class: 'tb-btn tb-btn-primary', disabled: true, onclick: doImport}, confirmLabel);

  dialog.append(
    h('h2', null, title),
    h('p', {class: 'tb-small tb-muted'},
      'In Pokémon Champions, open the team and screenshot the Moves & More page, plus the Stats page if you want ' +
      'natures and Stat Points. Screenshots and video frames work; photos of a TV usually don’t. ' +
      'Nothing is uploaded: the text is read on this computer.'),
    h('label', {class: 'tb-field tb-shot-lang'}, h('span', null, 'Game language'), langSelect),
    drop, fileInput, status, results,
    h('div', {class: 'tb-row tb-gap-sm tb-shot-actions'},
      h('label', {class: 'tb-row tb-gap-sm'}, h('span', {class: 'tb-small tb-muted'}, 'Team ID'), teamIdInput),
      h('span', {class: 'tb-spacer'}),
      confirm,
      h('button', {class: 'tb-btn', onclick: () => dialog.close()}, 'Cancel')));

  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('tb-shot-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('tb-shot-over'));
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('tb-shot-over');
    addFiles(e.dataTransfer.files);
  });
  dialog.addEventListener('paste', e => {
    const files = [...(e.clipboardData?.files || [])];
    if (files.length) {
      e.preventDefault();
      addFiles(files);
    }
  });
  dialog.addEventListener('close', () => {
    runId++; // ignore a read still running
    for (const s of shots) URL.revokeObjectURL(s.url);
    dialog.remove();
  });
  document.body.append(dialog);
  showDialog(dialog);
  drop.focus();

  function addFiles(fileList) {
    // Some systems give image files no type: try those too (decoding fails if they aren't images).
    const files = [...fileList].filter(f => !f.type || f.type.startsWith('image/'));
    if (!files.length) {
      status.textContent = 'That is not an image.';
      return;
    }
    // The current result is out of date as soon as new screenshots come in.
    runId++;
    slots = null;
    renderResults();
    status.textContent = 'Opening the screenshots…';
    queue = queue.then(() => addNow(files)).catch(() => {});
  }

  async function addNow(files) {
    for (const file of files) {
      let shot;
      try {
        const image = await decodeImage(file);
        shot = {file, url: URL.createObjectURL(file), image, ...inspect(image)};
      } catch (err) {
        status.textContent = `Could not open ${file.name}.`;
        continue;
      }
      if (!dialog.open) {
        URL.revokeObjectURL(shot.url);
        return;
      }
      if (!shot.kind || shot.panels.length !== 6) {
        shot.kind = null;
        shot.image = null; // never read: don't keep its pixels
      }
      // One screenshot per page: a newer one of the same page replaces the older one.
      const same = shot.kind ? shots.findIndex(s => s.kind === shot.kind) : -1;
      if (same >= 0) {
        URL.revokeObjectURL(shots[same].url);
        shots.splice(same, 1);
      }
      shots.push(shot);
    }
    renderThumbs();
    readAll();
  }

  function renderThumbs() {
    thumbs.textContent = '';
    for (const shot of shots) {
      thumbs.append(h('div', {class: 'tb-shot-thumb' + (shot.kind ? '' : ' tb-shot-bad')},
        h('img', {src: shot.url, alt: ''}),
        h('span', null, shot.kind ? KIND_LABEL[shot.kind] : 'Not a team screen'),
        h('button', {
          class: 'tb-link', title: 'Remove', 'aria-label': 'Remove screenshot',
          onclick: () => {
            URL.revokeObjectURL(shot.url);
            shots.splice(shots.indexOf(shot), 1);
            renderThumbs();
            readAll();
          },
        }, '×')));
    }
  }

  async function readAll() {
    const id = ++runId;
    const usable = shots.filter(s => s.kind);
    read = null;
    slots = null;
    overrides = {};
    renderResults();
    if (!usable.length) {
      status.textContent = shots.length
        ? 'This doesn’t look like the team screen (six purple panels with the Moves & More / Stats tab above).'
        : '';
      return;
    }
    try {
      const names = await loadNames(lang);
      if (id !== runId) return;
      const out = await readShots(usable, lang, (message, done, total) => {
        if (id === runId) status.textContent = total > 1 ? `${message} ${Math.round(done / total * 100)}%` : message;
      }, () => id !== runId || !dialog.open);
      if (id !== runId) return;
      read = {...out, names};
      // Replace an ID filled in from an earlier screenshot, but never one the user typed.
      if (!teamIdInput.value.trim() || teamIdInput.value.trim() === autoTeamId) {
        autoTeamId = parseTeamId(out.teamIdTexts);
        teamIdInput.value = autoTeamId;
      }
      slots = build();
      status.textContent = summary();
      renderResults();
    } catch (err) {
      if (id === runId && !(err instanceof Cancelled)) status.textContent = err.message;
    }
  }

  function build() {
    return buildSlots(read.pages, {dex, names: read.names, format, usageOrder: usageList(format).map(e => e.name)}, overrides);
  }

  function summary() {
    const parts = [];
    if (!read.pages.stats) parts.push('No Stats screenshot: natures and Stat Points are left empty.');
    if (!read.pages.moves) parts.push('No Moves & More screenshot: only species, natures and Stat Points.');
    if (read.pages.moves && read.pages.stats && differentTeams()) {
      parts.push('The two screenshots seem to be of different teams.');
    }
    if (slots.filter(s => !s.species.sure).length >= 4) {
      parts.push(`Most Pokémon names didn’t match: is the game language (${GAME_LANGS.find(l => l.id === lang).label}) right?`);
    }
    const unsure = slots.reduce((n, s) => n + fields(s).filter(f => !f.sure).length, 0);
    parts.push(unsure ? `${unsure} field${unsure > 1 ? 's' : ''} weren’t read clearly: they are highlighted, please check them.`
      : 'Everything was read clearly.');
    return parts.join(' ');
  }

  /** Some slot shows a different Pokémon on each page (names read from each page on its own). */
  function differentTeams() {
    return read.pages.moves.some((m, i) => {
      const a = bestSpecies(m.name, read.names);
      const b = bestSpecies(read.pages.stats[i]?.name, read.names);
      return a.score >= 0.75 && b.score >= 0.75 && a.num !== b.num;
    });
  }

  const fields = slot => [slot.species, slot.item, slot.ability, ...(slot.moves || []), slot.nature, slot.sps].filter(Boolean);

  function renderResults() {
    results.textContent = '';
    confirm.disabled = !slots || !slots.some(s => s.species.value);
    if (!slots) return;
    results.append(h('div', {class: 'tb-shot-grid'}, slots.map((slot, i) => card(slot, i))));
  }

  function card(slot, i) {
    const species = slot.species;
    const info = dex.species[species.value];
    // An empty slot always offers the list (also after the user chose to leave it out).
    const speciesControl = control(species.value ? species : {...species, sure: false}, species.options.map(o => o.value),
      Object.keys(dex.species).filter(n => !dex.species[n].formats || dex.species[n].formats.includes(format)), value => {
        overrides[i] = value;
        // Re-read only this slot: the others keep any corrections already made.
        const old = slots;
        slots = build().map((slot, j) => (j === i ? slot : old[j]));
        status.textContent = summary();
        renderResults();
      }, '(not read)');
    if (!species.value) {
      return h('div', {class: 'tb-shot-card'},
        h('div', {class: 'tb-shot-head'}, h('span', {class: 'tb-shot-num'}, i + 1), speciesControl),
        h('p', {class: 'tb-small tb-muted'}, 'Pick the Pokémon to read the rest of this slot.'));
    }
    const legalItems = Object.keys(dex.items).filter(n => !dex.items[n].formats || dex.items[n].formats.includes(format));
    const parts = [
      h('div', {class: 'tb-shot-head'},
        h('span', {class: 'tb-shot-num'}, i + 1), sprite(species.value, 'sm'), speciesControl,
        slot.item ? [h('span', {class: 'tb-muted'}, '@'), control(slot.item, slot.item.options.map(o => o.value), legalItems,
          value => { slot.item.value = value; }, '(no item)')] : null),
    ];
    if (slot.ability) {
      parts.push(h('div', {class: 'tb-shot-line'}, h('span', {class: 'tb-muted'}, 'Ability'),
        control(slot.ability, slot.ability.options.map(o => o.value), info.abilities, value => { slot.ability.value = value; }, '(none)')));
    }
    if (slot.moves) {
      parts.push(h('div', {class: 'tb-shot-moves'}, slot.moves.map(move =>
        control(move, move.options.map(o => o.value), info.moves, value => { move.value = value; }, '(no move)'))));
    }
    parts.push(statsLine(slot));
    return h('div', {class: 'tb-shot-card'}, parts);
  }

  function statsLine(slot) {
    if (slot.nature.missing) return h('div', {class: 'tb-shot-line tb-muted tb-small'}, 'Nature and Stat Points: no Stats screenshot');
    const sps = STATS.filter(s => slot.sps.value[s]).map(s => `${slot.sps.value[s]} ${STAT_LABEL[s]}`).join(' / ') || 'no Stat Points';
    const nature = slot.nature.sure
      ? h('span', null, natureLabel(slot.nature.value))
      : h('select', {class: 'tb-input tb-shot-check', title: 'The stat numbers fit more than one nature',
        onchange: e => {
          // Work the Stat Points out again for the chosen nature.
          slot.nature.value = e.target.value;
          const fit = fitNature(dex.species[slot.species.value].stats, slot.readStats, dex.natures[e.target.value]);
          slot.sps = {value: fit.sps, sure: !fit.unsure.length, unsure: fit.unsure};
          line.replaceWith(statsLine(slot));
        }},
      Object.keys(dex.natures).map(n => h('option', {value: n, selected: n === slot.nature.value || null}, natureLabel(n))));
    const line = h('div', {class: 'tb-shot-line'}, nature,
      h('span', {
        class: slot.sps.sure ? 'tb-small' : 'tb-small tb-shot-check',
        title: slot.sps.sure ? null : `Check after importing: ${slot.sps.unsure.map(s => STAT_LABEL[s]).join(', ')} didn’t add up`,
      }, sps));
    return line;
  }

  /** Plain text when read clearly; otherwise a highlighted list: likely options first, then everything. */
  function control(field, likely, all, onChange, emptyLabel) {
    const label = value => value || emptyLabel;
    if (field.sure) {
      return h('span', {class: 'tb-shot-value', title: field.read ? `Read as “${field.read}”` : null}, label(field.value));
    }
    const top = [...new Set(likely)].filter(Boolean);
    const rest = all.filter(v => !top.includes(v)).sort();
    const select = h('select', {
      class: 'tb-input tb-shot-check',
      title: field.read ? `Read as “${field.read}”` : 'Nothing was read here',
      onchange: () => onChange(select.value),
    },
    h('option', {value: '', selected: !field.value || null}, emptyLabel),
    top.length ? h('optgroup', {label: 'Closest matches'}, top.map(v => h('option', {value: v, selected: v === field.value || null}, v))) : null,
    rest.length ? h('optgroup', {label: 'All'}, rest.map(v => h('option', {value: v, selected: v === field.value || null}, v))) : null);
    return select;
  }

  function doImport() {
    const sets = slots.filter(s => s.species.value).map(s => toSet(s, dex));
    try {
      onImport({sets, teamId: teamIdInput.value.trim()});
      dialog.close();
    } catch (err) {
      status.textContent = err.message;
    }
  }
}
