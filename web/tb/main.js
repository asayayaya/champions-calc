// Champions Calc team builder.
//   left:   your teams          middle: the team, its 6 slots, the selected Pokémon's editor
//   right:  usage for the selected Pokémon (Apply = overwrite the slot, with Undo)

import {
  FORMAT_LABEL, MAX_STAT_SP, MAX_TOTAL_SP, STATS, STAT_LABEL, battleForme, calcStat, canonical,
  dex, loadData, natureLabel, realFor, realInfo, resolveSpecies, usage, usageFor, usageList,
} from './data.js';
import {combobox} from './combobox.js';
import {applyTheme, h, showDialog, sprite} from './dom.js';
import {allowedAbilities, megaForme, setIssues, teamHasProblems, teamIssues} from './legality.js';
import {
  STORAGE_KEY, backupDue, downloadBackup, emptySet, loadStore, mergeBackup, newTeam, saveStore, touch,
} from './store.js';
import {exportSet, exportTeam, exportToPokepaste, fetchPokepaste, parseTeam, pokepasteId} from './text.js';
import {openScreenshotImport} from './shot/ui.js';

const SELECTED_KEY = 'ext.tb.selected';
const SP_PRESETS = [
  {label: 'HP/Def', sps: {hp: 32, def: 32, spd: 2}},
  {label: 'HP/SpD', sps: {hp: 32, spd: 32, def: 2}},
  {label: 'Atk/Spe', sps: {atk: 32, spe: 32, hp: 2}},
  {label: 'SpA/Spe', sps: {spa: 32, spe: 32, hp: 2}},
  {label: 'HP/Atk', sps: {hp: 32, atk: 32, def: 2}},
  {label: 'HP/SpA', sps: {hp: 32, spa: 32, spd: 2}},
  {label: 'Reset', sps: {}},
];

const state = {store: loadStore(), teamId: localStorage.getItem(SELECTED_KEY), slot: null, undo: null};
const root = document.getElementById('tb');
const els = {};

// ---------------------------------------------------------------- helpers

function team() {
  return state.store.teams.find(t => t.id === state.teamId) || null;
}

function currentSet() {
  const t = team();
  return t && state.slot != null ? t.slots[state.slot] || null : null;
}

function save() {
  const t = team();
  if (t) touch(t);
  saveStore(state.store);
}

function selectTeam(id) {
  state.teamId = id;
  state.slot = null;
  if (id) localStorage.setItem(SELECTED_KEY, id);
  else localStorage.removeItem(SELECTED_KEY);
  renderAll();
}

function toast(message, action) {
  els.toast.textContent = '';
  els.toast.append(h('span', null, message));
  if (action) els.toast.append(h('button', {class: 'tb-link', onclick: () => { hideToast(); action.run(); }}, action.label));
  els.toast.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(hideToast, action ? 10000 : 4000);
}

function hideToast() {
  els.toast.hidden = true;
}

function regLabel(format) {
  return `Reg ${dex.regulation} ${FORMAT_LABEL[format]}`;
}

function spSummary(sps) {
  const parts = STATS.filter(s => sps[s]).map(s => `${sps[s]} ${STAT_LABEL[s]}`);
  return parts.length ? parts.join(' / ') : 'No SPs';
}

function formatPct(pct) {
  return `${pct >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10}%`;
}

/** "12% of teams", or "#5 in-game" when only the in-game ranking is known (a new regulation's first days). */
function usageLabel(entry, suffix = '') {
  if (entry.usage != null) return formatPct(entry.usage) + (suffix ? ` ${suffix}` : '');
  return entry.rank != null ? `#${entry.rank} in-game` : '';
}

function moveHint(move) {
  if (!move) return '';
  return `${move.type} · ${move.category}${move.bp ? ` · ${move.bp} BP` : ''}${move.acc ? ` · ${move.acc}%` : ''}`;
}

// ---------------------------------------------------------------- layout

function renderShell() {
  root.textContent = '';
  els.teams = h('aside', {class: 'tb-col tb-teams'});
  els.main = h('section', {class: 'tb-col tb-main'});
  els.usage = h('aside', {class: 'tb-col tb-usage'});
  els.toast = h('div', {class: 'tb-toast', role: 'status', hidden: true});
  root.append(h('div', {class: 'tb-layout'}, els.teams, els.main, els.usage), els.toast);
}

function renderAll() {
  renderTeams();
  renderMain();
  renderUsage();
}

// ---------------------------------------------------------------- team list

function renderTeams() {
  const teams = [...state.store.teams].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  els.teams.textContent = '';
  els.teams.append(
    h('div', {class: 'tb-col-head'},
      h('h2', null, 'Teams'),
      h('button', {class: 'tb-btn tb-btn-primary', onclick: createTeam}, '+ New team')),
    teams.length ? h('ul', {class: 'tb-team-list'}, teams.map(t => h('li', null,
      h('button', {
        class: 'tb-team-item' + (t.id === state.teamId ? ' tb-selected' : ''),
        onclick: () => selectTeam(t.id),
      },
      h('span', {class: 'tb-team-name'},
        h('span', {class: `tb-badge tb-badge-${t.format}`}, FORMAT_LABEL[t.format]),
        ' ', t.name || 'Untitled team',
        teamHasProblems(t) ? h('span', {class: 'tb-warn-dot', title: 'Has problems in the current regulation'}, '!') : null),
      h('span', {class: 'tb-team-sprites'}, t.slots.map(s => sprite(battleForme(s), 'sm'))))
    ))) : h('p', {class: 'tb-muted'}, 'No teams yet.'),
    h('div', {class: 'tb-team-tools'},
      h('button', {class: 'tb-btn', onclick: () => openImport('new')}, 'Import team'),
      h('button', {class: 'tb-btn', onclick: () => openShots('new')}, 'Import screenshots'),
      h('a', {class: 'tb-btn', href: './teams.html', title: 'Teams from tournaments, players and content creators'}, 'Browse teams'),
      h('button', {class: 'tb-btn', onclick: backup}, 'Backup all teams'),
      h('label', {class: 'tb-btn'}, 'Restore backup',
        h('input', {type: 'file', accept: '.json,application/json', hidden: true, onchange: restore})))
  );
}

function createTeam() {
  const t = newTeam(window.Ext ? window.Ext.getFormat() : 'Doubles');
  state.store.teams.push(t);
  saveStore(state.store);
  selectTeam(t.id);
  els.main.querySelector('.tb-team-title')?.select();
}

function backup() {
  downloadBackup(state.store);
  saveStore(state.store);
  renderMain();
  toast('Backup downloaded. Keep the file somewhere safe.');
}

function restore(event) {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  file.text().then(text => {
    const {added, updated} = mergeBackup(state.store, text);
    saveStore(state.store);
    renderAll();
    toast(`Restored: ${added} team(s) added, ${updated} updated.`);
  }).catch(err => toast(`Could not restore: ${err.message}`));
}

// ---------------------------------------------------------------- middle column

function renderMain() {
  els.main.textContent = '';
  if (backupDue(state.store)) {
    const last = state.store.lastBackupAt;
    const days = last ? Math.floor((Date.now() - Date.parse(last)) / 86400000) : null;
    els.main.append(h('div', {class: 'tb-banner'},
      `Your teams are stored only in this browser. Last backup: ${days == null ? 'never' : `${days} days ago`}. `,
      h('button', {class: 'tb-link', onclick: backup}, 'Backup now')));
  }
  const t = team();
  if (!t) {
    els.main.append(h('div', {class: 'tb-empty'},
      h('h2', null, state.store.teams.length ? 'Pick a team on the left' : 'Build your first team'),
      h('p', null, 'Start from scratch, import a team from PokePaste or Showdown text, read it from in-game screenshots, or pick one from the team library.'),
      h('div', {class: 'tb-row'},
        h('button', {class: 'tb-btn tb-btn-primary', onclick: createTeam}, '+ New team'),
        h('button', {class: 'tb-btn', onclick: () => openImport('new')}, 'Import team'),
        h('button', {class: 'tb-btn', onclick: () => openShots('new')}, 'Import screenshots'),
        h('a', {class: 'tb-btn', href: './teams.html'}, 'Browse teams'))));
    return;
  }
  els.main.append(renderTeamHeader(t), renderTeamIssues(t), renderSlots(t));
  els.editor = h('div', {class: 'tb-editor'});
  els.main.append(els.editor);
  renderEditor();
}

function renderTeamHeader(t) {
  const field = (label, control) => h('label', {class: 'tb-field'}, h('span', null, label), control);
  return h('div', {class: 'tb-team-head'},
    h('div', {class: 'tb-row'},
      h('input', {
        class: 'tb-team-title', value: t.name, 'aria-label': 'Team name', maxlength: 80,
        onchange: e => { t.name = e.target.value.trim() || 'Untitled team'; save(); renderTeams(); },
      }),
      h('select', {
        class: 'tb-format', 'aria-label': 'Format', title: 'VGC = Doubles, BSS = Singles',
        onchange: e => { t.format = e.target.value; save(); renderAll(); },
      }, ['Doubles', 'Singles'].map(f => {
        const o = h('option', {value: f}, `${FORMAT_LABEL[f]} (${f})`);
        o.selected = f === t.format;
        return o;
      }))),
    h('div', {class: 'tb-row tb-team-meta'},
      field('Team ID', h('span', {class: 'tb-row tb-gap-sm'},
        h('input', {
          class: 'tb-input tb-teamid', value: t.teamId, placeholder: 'In-game Replica Team ID', maxlength: 40,
          onchange: e => { t.teamId = e.target.value.trim(); save(); },
        }),
        h('button', {
          class: 'tb-btn', title: 'Copy Team ID',
          onclick: () => t.teamId ? copy(t.teamId, 'Team ID copied.') : toast('No Team ID to copy.'),
        }, 'Copy'))),
      h('div', {class: 'tb-row tb-gap-sm tb-actions'},
        h('button', {class: 'tb-btn', onclick: () => copy(exportTeam(t), 'Team copied as Showdown text.')}, 'Copy as text'),
        h('button', {class: 'tb-btn', onclick: () => pokepaste(t)}, 'Export to PokePaste'),
        h('button', {class: 'tb-btn', onclick: () => openImport('replace')}, 'Replace from import'),
        h('button', {class: 'tb-btn', onclick: () => duplicate(t)}, 'Duplicate'),
        h('button', {class: 'tb-btn tb-btn-danger', onclick: () => remove(t)}, 'Delete'))),
    h('details', {class: 'tb-notes', open: t.notes ? true : null},
      h('summary', null, 'Notes'),
      h('textarea', {
        class: 'tb-input', rows: 3, placeholder: 'Anything you want to remember about this team',
        onchange: e => { t.notes = e.target.value; save(); },
      }, t.notes || ''))
  );
}

function renderTeamIssues(t) {
  const issues = teamIssues(t);
  return h('div', {class: 'tb-team-issues'}, issues.map(i => h('div', {class: 'tb-issue'}, i)));
}

function copy(text, message) {
  navigator.clipboard.writeText(text).then(() => toast(message), () => toast('Could not copy to the clipboard.'));
}

function pokepaste(t) {
  if (!t.slots.length) return toast('This team has no Pokémon yet.');
  const ok = confirm('This creates a paste on pokepast.es in a new tab. Anyone with its link can see the team. Continue?');
  if (ok) exportToPokepaste(t);
}

function duplicate(t) {
  const copyTeam = {...structuredClone(t), id: newTeam(t.format).id, name: `${t.name} (copy)`};
  touch(copyTeam);
  state.store.teams.push(copyTeam);
  saveStore(state.store);
  selectTeam(copyTeam.id);
}

function remove(t) {
  if (!confirm(`Delete "${t.name}"? This can't be undone (unless you have a backup).`)) return;
  state.store.teams = state.store.teams.filter(x => x.id !== t.id);
  saveStore(state.store);
  selectTeam(null);
}

// ---------------------------------------------------------------- slots

function renderSlots(t) {
  const grid = h('div', {class: 'tb-slots'});
  for (let i = 0; i < 6; i++) {
    const set = t.slots[i];
    const selected = state.slot === i;
    if (!set) {
      const canAdd = i === t.slots.length;
      grid.append(h('button', {
        class: 'tb-slot tb-slot-empty' + (selected ? ' tb-selected' : ''), disabled: !canAdd,
        onclick: () => { state.slot = i; renderMain(); renderUsage(); },
      }, canAdd ? '+ Add Pokémon' : ''));
      continue;
    }
    const issues = setIssues(set, t.format);
    grid.append(h('button', {
      class: 'tb-slot' + (selected ? ' tb-selected' : '') + (issues.length ? ' tb-has-issues' : ''),
      title: issues.map(x => x.message).join('\n') || null,
      onclick: () => { state.slot = i; renderMain(); renderUsage(); },
    },
    sprite(battleForme(set)),
    h('span', {class: 'tb-slot-text'},
      h('strong', null, set.nickname || set.species || '(no species)'),
      h('span', {class: 'tb-muted'}, set.item || 'No item'),
      h('span', {class: 'tb-slot-moves'}, set.moves.filter(Boolean).join(' · ') || 'No moves'),
      h('span', {class: 'tb-muted tb-small'}, `${set.nature} · ${spSummary(set.sps)}`)),
    issues.length ? h('span', {class: 'tb-warn-dot'}, '!') : null));
  }
  return grid;
}

// ---------------------------------------------------------------- editor

function renderEditor() {
  const t = team();
  const box = els.editor;
  if (!box) return;
  box.textContent = '';
  if (!t || state.slot == null) {
    box.append(h('p', {class: 'tb-muted'}, 'Click a slot to edit it, or use the usage list on the right to add a Pokémon with one click.'));
    return;
  }
  const set = t.slots[state.slot];
  const speciesOptions = Object.entries(dex.species)
    .filter(([, s]) => s.formats.includes(t.format))
    .map(([name, s]) => ({value: name, hint: s.types.join(' / ')}))
    .sort((a, b) => a.value.localeCompare(b.value));
  const speciesInput = combobox(h('input', {
    class: 'tb-input tb-species', value: set ? set.species : '', placeholder: 'Type a Pokémon…', 'aria-label': 'Pokémon',
  }), () => speciesOptions, setSpecies);

  if (!set) {
    box.append(h('h3', null, `Slot ${state.slot + 1}`),
      h('div', {class: 'tb-field'}, h('span', null, 'Pokémon'), speciesInput));
    setTimeout(() => speciesInput.querySelector('input').focus(), 0);
    return;
  }

  const info = dex.species[set.species];
  const itemOptions = Object.entries(dex.items)
    .filter(([, it]) => it.formats.includes(t.format) && (!it.megaStone || dex.formes[it.megaStone[set.species]]))
    .map(([name, it]) => ({value: name, hint: it.desc}))
    .sort((a, b) => a.value.localeCompare(b.value));
  const moveOptions = (info ? info.moves : Object.keys(dex.moves))
    .map(name => ({value: name, hint: moveHint(dex.moves[name])}))
    .sort((a, b) => a.value.localeCompare(b.value));

  const update = () => { save(); refresh(); };
  // <div>, not <label>: a label would re-focus its input when a dropdown option inside it is clicked.
  const field = (label, control, key) => h('div', {class: 'tb-field', 'data-field': key}, h('span', null, label), control);

  const forme = megaForme(set);
  const abilities = [...allowedAbilities(set)];
  if (set.ability && !abilities.includes(set.ability)) abilities.push(set.ability);
  // No ability yet (e.g. imported without one): a blank first choice, so picking any ability is a change.
  if (!set.ability) abilities.unshift('');
  const abilitySelect = h('select', {
    class: 'tb-input', 'aria-label': 'Ability', onchange: e => {
      set.ability = e.target.value;
      if (set.ability) e.target.querySelector('option[value=""]')?.remove();
      update();
    },
  }, abilities.map(a => {
    const label = !a ? '(choose an ability)' : forme && a === forme.ability && !info.abilities.includes(a) ? `${a} (Mega)` : a;
    const o = h('option', {value: a, title: dex.abilities[a]?.desc || ''}, label);
    o.selected = a === set.ability;
    return o;
  }));

  const natureSelect = h('select', {
    class: 'tb-input', onchange: e => { set.nature = e.target.value; update(); },
  }, Object.keys(dex.natures).sort().map(n => {
    const o = h('option', {value: n}, natureLabel(n));
    o.selected = n === set.nature;
    return o;
  }));

  // Stats table: base, SP input, level-50 stat
  const spRows = STATS.map(stat => {
    const input = h('input', {
      class: 'tb-input tb-sp', type: 'number', min: 0, max: MAX_STAT_SP, value: set.sps[stat] || 0,
      'aria-label': `${STAT_LABEL[stat]} SPs`,
      oninput: e => { set.sps[stat] = Math.max(0, Math.floor(Number(e.target.value) || 0)); update(); },
    });
    return h('tr', {'data-field': `sp-${stat}`},
      h('th', null, STAT_LABEL[stat]),
      h('td', {class: 'tb-base'}),
      h('td', null, input),
      h('td', {class: 'tb-stat'}));
  });
  const spTable = h('table', {class: 'tb-sp-table'},
    h('thead', null, h('tr', null, h('th'), h('th', null, 'Base'), h('th', null, 'SPs'), h('th', null, 'Lv 50'))),
    h('tbody', null, spRows, h('tr', {'data-field': 'sp-total'}, h('th', null, 'Total'), h('td'), h('td', {class: 'tb-sp-total', colspan: 2}))));
  const presets = h('div', {class: 'tb-row tb-gap-sm tb-presets'},
    h('span', {class: 'tb-muted tb-small'}, 'SP presets'),
    SP_PRESETS.map(p => h('button', {
      class: 'tb-btn tb-btn-small',
      onclick: () => applySps(set, p.sps),
    }, p.label)),
    // Your own presets (shared with the calc), then "+ Save".
    window.Ext.customPresets.list().map(p => h('span', {class: 'tb-custom-preset'},
      h('button', {class: 'tb-btn tb-btn-small', title: `${window.Ext.customPresets.describe(p.sps)}. Your preset.`,
        onclick: () => applySps(set, p.sps)}, p.name),
      h('button', {class: 'tb-btn tb-btn-small tb-custom-delete', title: `Delete "${p.name}"`, 'aria-label': 'Delete preset',
        onclick: () => window.Ext.customPresets.remove(p.name)}, '×'))),
    h('button', {class: 'tb-btn tb-btn-small tb-preset-save',
      title: 'Save these SPs as your own preset (shared with the calc)',
      onclick: () => window.Ext.customPresets.saveFromPrompt(set.sps)}, '+ Save'));

  const moveInputs = set.moves.map((move, i) => {
    const input = h('input', {class: 'tb-input', value: move, placeholder: `Move ${i + 1}`, 'aria-label': `Move ${i + 1}`});
    return h('div', {class: 'tb-move', 'data-field': `move${i}`},
      combobox(input, () => moveOptions, value => {
        set.moves[i] = value.trim() ? canonical('moves', value) || value.trim() : '';
        input.value = set.moves[i];
        update();
      }),
      h('span', {class: 'tb-move-info tb-small tb-muted'}));
  });

  const itemInput = h('input', {class: 'tb-input', value: set.item, placeholder: 'No item', 'aria-label': 'Item'});
  const item = combobox(itemInput, () => itemOptions, value => {
    const oldForme = megaForme(set);
    set.item = value.trim() ? canonical('items', value) || value.trim() : '';
    // Took the Mega Stone off (or swapped it): the old Mega's ability no longer applies.
    if (oldForme && set.ability === oldForme.ability && !allowedAbilities(set).includes(set.ability)) {
      set.ability = info ? info.abilities[0] : set.ability;
    }
    // Rebuild the editor only when the forme changed (sprite, abilities, stats); otherwise update it in
    // place, so a click on the next control right after typing isn't lost to the rebuild.
    if (megaForme(set) !== oldForme) {
      save();
      renderEditor();
      refreshOthers();
    } else {
      update();
    }
  });

  box.append(
    h('div', {class: 'tb-editor-head'},
      sprite(battleForme(set), 'lg'),
      h('div', {class: 'tb-editor-title'},
        h('div', {class: 'tb-row'},
          field('Pokémon', speciesInput, 'species'),
          field('Nickname', h('input', {
            class: 'tb-input', value: set.nickname, maxlength: 18, placeholder: '(optional)',
            onchange: e => { set.nickname = e.target.value.trim(); update(); },
          }))),
        h('div', {class: 'tb-types tb-small'}))),
    h('div', {class: 'tb-editor-grid'},
      h('div', null,
        field('Item', item, 'item'),
        field('Ability', abilitySelect, 'ability'),
        field('Nature', natureSelect, 'nature'),
        h('div', {class: 'tb-field', 'data-field': 'moves'}, h('span', null, 'Moves'), moveInputs)),
      h('div', null, spTable, presets)),
    h('ul', {class: 'tb-issues'}),
    h('div', {class: 'tb-row tb-gap-sm'},
      h('button', {class: 'tb-btn', onclick: () => copy(exportSet(set), 'Pokémon copied as Showdown text.')}, 'Copy as text'),
      h('button', {class: 'tb-btn tb-btn-danger', onclick: removeSlot}, 'Remove Pokémon'))
  );
  refreshEditor();
}

/** Updates the parts of the editor that depend on values (stats, totals, warnings) without rebuilding it. */
function applySps(set, sps) {
  for (const stat of STATS) set.sps[stat] = sps[stat] || 0;
  save();
  renderEditor();
  refreshOthers();
}

function refreshEditor() {
  const t = team();
  const set = currentSet();
  if (!t || !set || !els.editor) return;
  const box = els.editor;
  const info = dex.species[set.species];
  const forme = dex.formes[battleForme(set)];
  const statsSource = forme || info;

  const types = box.querySelector('.tb-types');
  if (types) {
    types.textContent = statsSource ? statsSource.types.join(' / ') : '';
    if (forme) types.append(` · Mega Evolves into ${battleForme(set)} (${forme.ability})`);
  }
  let total = 0;
  for (const stat of STATS) {
    const row = box.querySelector(`[data-field="sp-${stat}"]`);
    const sp = set.sps[stat] || 0;
    total += sp;
    if (!row) continue;
    const base = statsSource ? statsSource.stats[stat] : null;
    row.querySelector('.tb-base').textContent = base ?? '–';
    row.querySelector('.tb-stat').textContent = base == null ? '–' : calcStat(stat, base, sp, set.nature);
  }
  const totalCell = box.querySelector('.tb-sp-total');
  if (totalCell) {
    const left = MAX_TOTAL_SP - total;
    totalCell.textContent = `${total} / ${MAX_TOTAL_SP}` + (left > 0 ? ` (${left} left)` : left < 0 ? ` (${-left} over)` : '');
  }
  box.querySelectorAll('.tb-move').forEach((row, i) => {
    const move = dex.moves[set.moves[i]];
    row.querySelector('.tb-move-info').textContent = moveHint(move);
    row.title = move ? move.desc : '';
  });

  const issues = setIssues(set, t.format);
  box.querySelectorAll('[data-field]').forEach(el => el.classList.remove('tb-invalid'));
  for (const issue of issues) box.querySelector(`[data-field="${issue.field}"]`)?.classList.add('tb-invalid');
  const list = box.querySelector('.tb-issues');
  list.textContent = '';
  for (const issue of issues) list.append(h('li', null, issue.message));
}

/** Everything except the editor: after an edit, the list, slots and usage may change too. */
function refreshOthers() {
  const t = team();
  renderTeams();
  if (t) {
    els.main.querySelector('.tb-team-issues')?.replaceWith(renderTeamIssues(t));
    els.main.querySelector('.tb-slots')?.replaceWith(renderSlots(t));
  }
  renderUsage(false);
}

function refresh() {
  refreshEditor();
  refreshOthers();
}

function setSpecies(text) {
  const t = team();
  const resolved = resolveSpecies(text);
  const existing = t.slots[state.slot];
  if (!resolved) {
    if (text.trim()) toast(`${text.trim()} is not in Pokémon Champions.`);
    renderEditor();
    return;
  }
  const set = existing && existing.species === resolved.species ? existing : emptySet(resolved.species);
  const info = dex.species[resolved.species];
  // Typed a Mega forme: hold its Mega Stone and use the Mega's ability.
  if (resolved.forme) {
    set.item = dex.formes[resolved.forme].item;
    set.ability = dex.formes[resolved.forme].ability;
  }
  if (!set.ability || !allowedAbilities(set).includes(set.ability)) set.ability = info.abilities[0];
  t.slots[state.slot] = set;
  save();
  renderMain();
  renderTeams();
  renderUsage();
}

function removeSlot() {
  const t = team();
  t.slots.splice(state.slot, 1);
  state.slot = null;
  save();
  renderAll();
}

// ---------------------------------------------------------------- usage panel

// Which parts of a usage set "Apply" writes into a slot that already holds that Pokémon.
const APPLY_PARTS_KEY = 'ext.tb.applyParts';
const APPLY_PARTS = [
  {key: 'item', label: 'Item'},
  {key: 'ability', label: 'Ability'},
  {key: 'moves', label: 'Moves'},
  {key: 'spread', label: 'Nature + SPs'},
];

function applyParts() {
  const all = {item: true, ability: true, moves: true, spread: true};
  try {
    return {...all, ...JSON.parse(localStorage.getItem(APPLY_PARTS_KEY))};
  } catch (e) {
    return all;
  }
}

function applyPartsBar() {
  const parts = applyParts();
  return h('div', {class: 'tb-apply-parts', title: 'Apply only overwrites the checked parts of your set. A new Pokémon always gets the whole set.'},
    h('span', {class: 'tb-small tb-muted'}, 'Apply:'),
    APPLY_PARTS.map(p => h('label', {class: 'tb-small'},
      h('input', {type: 'checkbox', checked: parts[p.key], onchange: e => {
        localStorage.setItem(APPLY_PARTS_KEY, JSON.stringify({...applyParts(), [p.key]: e.target.checked}));
      }}), p.label)));
}

function applyUsage(entry, slotIndex) {
  const t = team();
  const previous = t.slots[slotIndex] ? structuredClone(t.slots[slotIndex]) : null;
  const forme = dex.formes[entry.name];
  const species = forme ? forme.base : entry.name;
  const parts = applyParts();
  const partial = previous && previous.species === species && !Object.values(parts).every(Boolean);
  if (partial) return applyPartial(entry, slotIndex, previous, parts);
  const set = emptySet(species);
  if (previous && previous.species === species) set.nickname = previous.nickname;
  set.item = entry.set.item || '';
  // For a Mega forme this is the Mega's ability, which is legal while holding the Mega Stone.
  set.ability = entry.set.ability;
  set.moves = [...entry.set.moves, '', '', '', ''].slice(0, 4);
  let keptSps = false;
  if (entry.set.sps) {
    set.nature = entry.set.nature;
    set.sps = {...entry.set.sps};
  } else if (previous && previous.species === species) {
    set.nature = previous.nature;
    set.sps = {...previous.sps};
    keptSps = true;
  }
  t.slots[slotIndex] = set;
  state.slot = slotIndex;
  state.undo = {teamId: t.id, slotIndex, previous, applied: JSON.stringify(set)};
  save();
  renderAll();
  const note = entry.set.sps ? '' : keptSps ? ' No SP data, so your SPs were kept.' : ' No SP data for this Pokémon yet.';
  toast(`Applied ${entry.name} usage set to slot ${slotIndex + 1}.${note}`, {label: 'Undo', run: undo});
}

/** Overwrites only the checked parts of a slot that already holds this Pokémon. */
function applyPartial(entry, slotIndex, previous, parts) {
  const t = team();
  const set = structuredClone(previous);
  const done = [];
  if (parts.item) { set.item = entry.set.item || ''; done.push('item'); }
  if (parts.moves) { set.moves = [...entry.set.moves, '', '', '', ''].slice(0, 4); done.push('moves'); }
  let noSps = false;
  if (parts.spread) {
    if (entry.set.sps) {
      set.nature = entry.set.nature;
      set.sps = {...entry.set.sps};
      done.push('nature + SPs');
    } else {
      noSps = true;
    }
  }
  // After the item: a Mega ability needs its Mega Stone. If the usage set's ability isn't legal with
  // the resulting item, keep the current one.
  if (parts.ability) {
    const allowed = allowedAbilities(set);
    const wanted = entry.set.ability || set.ability;
    set.ability = allowed.includes(wanted) ? wanted : previous.ability; // not legal: keep the current one (with its warning)
    done.push('ability');
  }
  // Ability unchecked: it is left as it was, even if the new item makes it illegal (the editor shows a warning).
  const abilityNote = parts.item && !parts.ability && set.ability && !allowedAbilities(set).includes(set.ability)
    ? ` ${set.ability} isn't legal with the new item; check the ability.` : '';
  if (!done.length) {
    toast(noSps ? 'No SP data for this set, so nothing changed.' : 'Nothing is checked under "Apply:", so nothing changed.');
    return;
  }
  t.slots[slotIndex] = set;
  state.slot = slotIndex;
  state.undo = {teamId: t.id, slotIndex, previous, applied: JSON.stringify(set)};
  save();
  renderAll();
  toast(`Applied ${done.join(', ')} from ${entry.name} to slot ${slotIndex + 1}.${noSps ? ' No SP data, so your SPs were kept.' : ''}${abilityNote}`,
    {label: 'Undo', run: undo});
}

function undo() {
  const u = state.undo;
  if (!u) return;
  const t = state.store.teams.find(x => x.id === u.teamId);
  state.undo = null;
  // Only if the slot still holds what was applied (the team may have changed since, here or in another tab).
  if (!t || JSON.stringify(t.slots[u.slotIndex]) !== u.applied) {
    toast('Can’t undo: that slot has changed since.');
    return;
  }
  if (u.previous) t.slots[u.slotIndex] = u.previous;
  else t.slots.splice(u.slotIndex, 1);
  state.undo = null;
  state.teamId = t.id;
  state.slot = u.previous ? u.slotIndex : null;
  touch(t);
  saveStore(state.store);
  renderAll();
  toast('Undone.');
}

function usageCard(entry, slotIndex, t) {
  const s = entry.set;
  const old = entry.regulation !== dex.regulation;
  return h('div', {class: 'tb-usage-card'},
    h('div', {class: 'tb-row tb-usage-card-head'},
      sprite(entry.name, 'sm'),
      h('strong', null, entry.name),
      h('span', {class: 'tb-muted tb-small'}, usageLabel(entry, 'of teams')),
      h('button', {
        class: 'tb-btn tb-btn-primary tb-btn-small', onclick: () => applyUsage(entry, slotIndex),
        title: 'Overwrite the parts checked under "Apply:" with this set (you can Undo)',
      }, 'Apply')),
    h('div', {class: 'tb-small tb-muted'},
      `Usage Composite · ${entry.source}`,
      old ? h('span', {class: 'tb-old'}, ` · from Reg ${entry.regulation}`) : null,
      s.sps ? (entry.spreadFrom && entry.spreadFrom !== dex.regulation ? ` · SPs from Reg ${entry.spreadFrom} ladder` :
        entry.spreadSource === 'in-game' ? ' · SPs: most common in-game spread (nature matched to it)' : '') :
        h('span', {class: 'tb-old'}, ' · no SP data')),
    h('pre', {class: 'tb-set-preview'}, exportSet({...s, species: entry.name, nickname: '', sps: s.sps || {}, nature: s.nature || ''})),
    h('details', null,
      h('summary', {class: 'tb-small'}, 'Usage details'),
      topTable('Moves', entry.top.moves),
      topTable('Items', entry.top.items),
      topTable('Abilities', entry.top.abilities),
      topTable('Spreads', entry.top.spreads.map(([sp, pct]) => [sp.replace(':', ' '), pct]))));
}

function realSourceNote(info) {
  return h('details', {class: 'tb-small tb-muted tb-real-source'},
    h('summary', null, `From ${info.teams} open team sheets in ${info.tournaments} Reg ${info.regulation} tournaments ` +
      `(${info.minPlayers}+ players, last ${info.windowDays} days, Limitless)`),
    h('ul', null, info.tournamentList.map(x => h('li', null, `${x.date.slice(0, 10)} · ${x.players} players · ${x.name}`))));
}

function realCard(entry, slotIndex) {
  const s = entry.set;
  const old = entry.regulation !== dex.regulation;
  return h('div', {class: 'tb-usage-card'},
    h('div', {class: 'tb-row tb-usage-card-head'},
      sprite(entry.name, 'sm'),
      h('strong', null, `${entry.name} #${entry.rank}`),
      h('span', {class: 'tb-muted tb-small'}, `${entry.teams} teams · ${formatPct(entry.share)} of its sheets`),
      h('button', {
        class: 'tb-btn tb-btn-primary tb-btn-small', onclick: () => applyUsage(entry, slotIndex),
        title: 'Overwrite the parts checked under "Apply:" with this set (you can Undo)',
      }, 'Apply')),
    h('div', {class: 'tb-small tb-muted'},
      'Tournament set',
      old ? h('span', {class: 'tb-old'}, ` · from Reg ${entry.regulation}`) : null,
      s.sps ? (entry.spreadSource === 'in-game' ? ` · SPs estimated from in-game ranked data (${s.nature})` :
        ` · SPs estimated from the Reg ${entry.spreadFrom} ladder (${s.nature})`) :
        h('span', {class: 'tb-old'}, ' · no SP data')),
    h('pre', {class: 'tb-set-preview'}, exportSet({...s, species: entry.name, nickname: '', sps: s.sps || {}})));
}

function topTable(title, rows) {
  if (!rows || !rows.length) return null;
  return h('table', {class: 'tb-top-table'},
    h('caption', null, title),
    h('tbody', null, rows.map(([name, pct]) => h('tr', null, h('td', null, name), h('td', null, formatPct(pct))))));
}

let usageKey = null;

/** force = false: skip the rebuild when nothing it shows has changed (so a click on it isn't lost). */
function renderUsage(force = true) {
  const t = team();
  const set = currentSet();
  const key = JSON.stringify([t?.id, t?.format, state.slot, set?.species, set ? null : t?.slots.map(x => x.species)]);
  if (!force && key === usageKey) return;
  usageKey = key;
  els.usage.textContent = '';
  if (!t) {
    els.usage.append(h('div', {class: 'tb-col-head'}, h('h2', null, 'Usage')),
      h('p', {class: 'tb-muted'}, 'Select a team to see usage sets.'));
    return;
  }
  const sources = usage.formats[t.format]?.sources || {};
  const slotIndex = state.slot ?? t.slots.length;
  const head = h('div', {class: 'tb-col-head'}, h('h2', null, `Usage · ${regLabel(t.format)}`));
  const battleData = sources.battleData;
  const sourceNote = h('p', {class: 'tb-muted tb-small'}, 'Sources: ' +
    [sources.pikalytics && `Pikalytics (updated ${sources.pikalytics.updated})`,
      sources.smogon && `Smogon ${sources.smogon.month} ladder`,
      battleData && `in-game ranked data (${battleData.season}, ${battleData.date}${battleData.stale ? ', not updated today' : ''})`,
      sources.previous && `previous regulation: Smogon ${sources.previous.month} ladder`]
      .filter(Boolean).join(' · '),
    // Required by its terms of use, wherever the in-game data is shown.
    battleData ? [' · Battle data provided by ', h('a', {href: battleData.url, target: '_blank', rel: 'noopener'}, battleData.name)] : null);
  els.usage.append(head, sourceNote);

  if (set && set.species) {
    const real = realFor(set.species, t.format);
    const info = realInfo(t.format);
    if (real.length || usageFor(set.species, t.format).length) els.usage.append(applyPartsBar());
    if (real.length) {
      els.usage.append(h('h3', {class: 'tb-usage-section'}, 'Tournament sets'), realSourceNote(info));
      for (const entry of real) els.usage.append(realCard(entry, state.slot));
    }
    const entries = usageFor(set.species, t.format);
    if (entries.length) els.usage.append(h('h3', {class: 'tb-usage-section'}, 'Usage Composite'));
    if (!entries.length && !real.length) {
      els.usage.append(h('p', {class: 'tb-muted'}, `No usage data for ${set.species} in ${regLabel(t.format)} (it is used by fewer than 1% of teams, or is new).`));
    }
    for (const entry of entries) els.usage.append(usageCard(entry, state.slot, t));
    return;
  }
  if (t.slots.length >= 6 && state.slot == null) {
    els.usage.append(h('p', {class: 'tb-muted'}, 'Click a Pokémon to see its usage sets.'));
    return;
  }
  els.usage.append(h('p', {class: 'tb-small'}, `Most used Pokémon. Click to add to slot ${slotIndex + 1}:`));
  const inTeam = new Set(t.slots.map(s => s.species));
  els.usage.append(h('ul', {class: 'tb-usage-list'}, usageList(t.format)
    .filter(e => !inTeam.has(dex.formes[e.name]?.base || e.name))
    .map(e => h('li', null, h('button', {
      class: 'tb-usage-pick', onclick: () => applyUsage(e, slotIndex),
      title: `Add ${e.name} with its Usage Composite set`,
    }, sprite(e.name, 'sm'), h('span', null, e.name),
    h('span', {class: 'tb-muted tb-small'}, usageLabel(e) + (e.regulation !== dex.regulation ? ` · Reg ${e.regulation}` : '')))))));
}

// ---------------------------------------------------------------- import

function openImport(mode) {
  const t = team();
  const dialog = h('dialog', {class: 'tb-dialog'});
  const text = h('textarea', {class: 'tb-input', rows: 14, placeholder: 'Paste a PokePaste link, or Showdown team text'});
  const status = h('p', {class: 'tb-small tb-muted'});
  const run = async () => {
    const value = text.value.trim();
    if (!value) return;
    let name = null;
    let notes = '';
    let body = value;
    try {
      if (pokepasteId(value) && !value.includes('\n')) {
        status.textContent = 'Fetching from PokePaste…';
        const paste = await fetchPokepaste(value);
        body = paste.paste;
        name = paste.title || null;
        notes = paste.notes || '';
      }
      if (!dialog.open) return; // cancelled while fetching
      const {sets, warnings} = parseTeam(body);
      if (!sets.length) throw new Error('No Pokémon found in that text.');
      let target;
      if (mode === 'replace' && t) {
        // The store may have been reloaded (another tab) while fetching: use the current copy.
        target = state.store.teams.find(x => x.id === t.id);
        if (!target) throw new Error('This team was deleted in the meantime.');
        target.slots = sets;
        if (notes && !target.notes) target.notes = notes;
      } else {
        target = newTeam(window.Ext ? window.Ext.getFormat() : 'Doubles', name || 'Imported team');
        target.slots = sets;
        target.notes = notes;
        state.store.teams.push(target);
      }
      touch(target);
      saveStore(state.store);
      dialog.close();
      selectTeam(target.id);
      toast(`Imported ${sets.length} Pokémon.` + (warnings.length ? ` ${warnings.join(' ')}` : ''));
    } catch (err) {
      status.textContent = err.message;
    }
  };
  dialog.append(
    h('h2', null, mode === 'replace' ? `Replace the Pokémon in "${t.name}"` : 'Import a team'),
    h('p', {class: 'tb-small tb-muted'}, 'Paste a pokepast.es link, or text exported from Showdown or another team builder. ' +
      'Stat Points go on the "EVs:" line; old EV numbers (like 252) are converted to SPs.'),
    text, status,
    h('div', {class: 'tb-row tb-gap-sm'},
      h('button', {class: 'tb-btn tb-btn-primary', onclick: run}, 'Import'),
      h('button', {class: 'tb-btn', onclick: () => dialog.close()}, 'Cancel'),
      h('span', {class: 'tb-spacer'}),
      h('button', {class: 'tb-btn', onclick: () => { dialog.close(); openShots(mode); }}, 'From in-game screenshots…'),
      mode === 'new' ? h('a', {class: 'tb-btn', href: './teams.html'}, 'From the team library…') : null));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  showDialog(dialog);
  text.focus();
}

/** Import from in-game screenshots (shot/ui.js reads them; this puts the result in the store). */
function openShots(mode) {
  const t = mode === 'replace' ? team() : null;
  const format = t ? t.format : (window.Ext ? window.Ext.getFormat() : 'Doubles');
  openScreenshotImport({
    title: t ? `Replace the Pokémon in "${t.name}" from screenshots` : 'Import a team from screenshots',
    format,
    confirmLabel: t ? 'Replace Pokémon' : 'Add team',
    onImport: ({sets, teamId}) => {
      // Changes go to a copy of the store first: if saving fails (storage full), nothing changes.
      // (The store may have been reloaded by another tab while reading: work on the current one.)
      let target;
      let teams;
      if (t) {
        const old = state.store.teams.find(x => x.id === t.id);
        if (!old) throw new Error('This team was deleted in the meantime.');
        target = {...old, slots: sets, teamId: teamId || old.teamId};
        teams = state.store.teams.map(x => (x === old ? target : x));
      } else {
        target = newTeam(format, 'Imported team');
        target.slots = sets;
        target.teamId = teamId;
        teams = [...state.store.teams, target];
      }
      touch(target);
      const store = {...state.store, teams};
      saveStore(store);
      state.store = store;
      selectTeam(target.id);
      toast(`Imported ${sets.length} Pokémon from screenshots.`);
    },
  });
}

// ---------------------------------------------------------------- start

applyTheme();
loadData().then(() => {
  if (!team()) state.teamId = null;
  renderShell();
  renderAll();
  window.Ext.customPresets.onChange(() => { if (currentSet()) renderEditor(); });
  // Another tab (the calc, or another Team Builder) saved teams: work on that copy from now on, so a
  // save here can't overwrite what it saved.
  addEventListener('storage', event => {
    if (event.key !== STORAGE_KEY) return;
    state.store = loadStore();
    if (!team()) state.teamId = null;
    const t = team();
    if (t && state.slot != null && state.slot > t.slots.length) state.slot = null;
    renderAll();
  });
}).catch(err => {
  root.textContent = `Could not load team builder data: ${err.message}`;
});
