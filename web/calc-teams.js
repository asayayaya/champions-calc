// Champions Calc: your teams inside the calculator (ES module, loaded after upstream's scripts).
//
//  - Every team builder set is added to the calc's set list ("Team: <name> · <slot>"), so it shows up
//    first in the Pokémon search for its format.
//  - Left strip (beside Pokémon 1): one of your teams, 6 slots; click to load into Pokémon 1.
//    Changes made in the calc are temporary until you press "Save to team".
//  - Right strip (beside Pokémon 2): the opponent's team: pasted (PokePaste/text), read from a team
//    preview screenshot, found in the team library, one of your saved teams, or built from usage sets;
//    click to load into Pokémon 2.
//  - A Pokémon holding its Mega Stone loads as its Mega forme; the "Mega" chip switches it back.

import {FORMAT_LABEL, battleForme, dex, loadData, resolveSpecies, spriteUrls, usageList} from './tb/data.js';
import {showDialog} from './tb/dom.js';
import {addToTeamBuilder, renderLibrary, teamName} from './tb/library.js';
import {allowedAbilities} from './tb/legality.js';
import {STORAGE_KEY, emptySet, loadStore, newTeam, saveStore, touch} from './tb/store.js';
import {fetchPokepaste, parseTeam, pokepasteId} from './tb/text.js';
import {decodeImage} from './tb/shot/ocr.js';
import {describePanel, findPreviewPanels, isSure, rankPanel, readGender, readTypes} from './tb/shot/preview.js';

const Ext = window.Ext;
const LEGACY = {hp: 'hp', atk: 'at', def: 'df', spa: 'sa', spd: 'sd', spe: 'sp'};
const OPPONENT_KEY = 'ext.opponent.v1';
const MEGA_OFF_KEY = 'ext.calc.megaOff';
const teamKey = format => `ext.calc.team.${format}`;

let store = loadStore();
let opponent = loadOpponent();
let megaOff = JSON.parse(localStorage.getItem(MEGA_OFF_KEY) || '{}');
const loaded = {p1: null, p2: null}; // what each panel last loaded from a strip
const strips = {};

// ---------------------------------------------------------------- helpers

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

function sprite(name) {
  const urls = spriteUrls(name);
  const img = h('img', {class: 'ext-strip-sprite', src: urls.shift(), alt: '', loading: 'lazy'});
  img.addEventListener('error', () => {
    if (urls.length) img.src = urls.shift();
    else img.style.visibility = 'hidden';
  });
  return img;
}

function toast(message) {
  let el = document.querySelector('.ext-toast');
  if (!el) {
    el = h('div', {class: 'ext-toast', role: 'status'});
    document.body.append(el);
  }
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 4000);
}

function loadOpponent() {
  try {
    const data = JSON.parse(localStorage.getItem(OPPONENT_KEY));
    if (data && data.pasted && Array.isArray(data.pasted.slots)) return data;
  } catch (e) { /* fall through */ }
  return {source: 'paste', teamId: null, pasted: {name: 'Opponent', slots: []}};
}

function saveOpponent() {
  localStorage.setItem(OPPONENT_KEY, JSON.stringify(opponent));
}

/** The pasted opponent's "Mega" switches are per slot: clear them (new roster) or shift them (slot removed). */
function shiftOpponentMegaOff(removed = null) {
  const next = {};
  for (const [key, value] of Object.entries(megaOff)) {
    const m = /^opponent:(\d+)$/.exec(key);
    if (!m) next[key] = value;
    else if (removed != null && Number(m[1]) !== removed) next[`opponent:${Number(m[1]) > removed ? Number(m[1]) - 1 : m[1]}`] = value;
  }
  megaOff = next;
  localStorage.setItem(MEGA_OFF_KEY, JSON.stringify(megaOff));
}

function teamsForFormat() {
  return store.teams.filter(t => t.format === Ext.getFormat());
}

function myTeam() {
  const id = localStorage.getItem(teamKey(Ext.getFormat()));
  const teams = teamsForFormat();
  return teams.find(t => t.id === id) || teams[0] || null;
}

function opponentSlots() {
  if (opponent.source === 'team') {
    const team = store.teams.find(t => t.id === opponent.teamId);
    if (team && team.format === Ext.getFormat()) return {team, slots: team.slots};
  }
  return {team: null, slots: opponent.pasted.slots};
}

// ---------------------------------------------------------------- calc set registration

function toCalcSet(set, ability, extra) {
  const sps = {};
  for (const [stat, legacy] of Object.entries(LEGACY)) if (set.sps[stat]) sps[legacy] = set.sps[stat];
  return {level: 50, ability, item: set.item, nature: set.nature, moves: set.moves.filter(Boolean), sps, ...extra};
}

// Set names must be unique per Pokémon across teams, and can't be parsed wrongly by upstream. Upstream's
// search dropdown shows set names as HTML, so a team name (e.g. a PokePaste title) keeps only plain
// characters.
function teamLabels() {
  const used = new Set();
  const labels = {};
  for (const team of store.teams) {
    const base = (team.name || '').replace(/[()<>&"'`]/g, '').trim() || 'Untitled team';
    let label = base;
    for (let n = 2; used.has(label); n++) label = `${base} #${n}`;
    used.add(label);
    labels[team.id] = label;
  }
  return labels;
}

let registered = [];

function register(name, setName, set) {
  const species = Ext.calcName(name);
  if (!SETDEX_CHAMPIONS[species]) SETDEX_CHAMPIONS[species] = {};
  SETDEX_CHAMPIONS[species][setName] = set;
  registered.push([species, setName]);
}


/** Adds one team-builder set to the calc: as its battle forme, plus its base forme (hidden) for Megas. */
function registerSet(set, name, extra) {
  if (!set.species || !dex.species[set.species]) return;
  const forme = battleForme(set);
  if (forme !== set.species) {
    register(forme, name, toCalcSet(set, dex.formes[forme].ability, extra));
    const baseAbility = dex.species[set.species].abilities.includes(set.ability) ? set.ability : dex.species[set.species].abilities[0];
    register(set.species, name, toCalcSet(set, baseAbility, {...extra, extHidden: true}));
  } else {
    register(set.species, name, toCalcSet(set, set.ability, extra));
  }
}

function registerAll() {
  for (const [species, name] of registered) delete SETDEX_CHAMPIONS[species]?.[name];
  registered = [];
  const labels = teamLabels();
  for (const team of store.teams) {
    team.slots.forEach((set, i) => registerSet(set, teamSetName(labels, team, i),
      {extKind: 'team', extFormat: team.format, extTeamId: team.id, extSlot: i}));
  }
  opponent.pasted.slots.forEach((set, i) => registerSet(set, `Opponent · ${i + 1}`, {extKind: 'opponent', extSlot: i}));
}

function teamSetName(labels, team, i) {
  return `Team: ${labels[team.id]} · ${i + 1}`;
}

// ---------------------------------------------------------------- loading into a panel

function setNameFor(kind, team, i) {
  return kind === 'opponent' && !team ? `Opponent · ${i + 1}` : teamSetName(teamLabels(), team, i);
}

function megaKey(teamId, i) {
  return `${teamId || 'opponent'}:${i}`;
}

/** The calc species to load: the Mega forme, unless its "Mega" chip is switched off. */
function calcSpecies(set, teamId, i) {
  const forme = battleForme(set);
  return Ext.calcName(forme !== set.species && megaOff[megaKey(teamId, i)] ? set.species : forme);
}

function readPanel(side) {
  const $p = $('#' + side);
  return JSON.stringify({
    id: $p.find('input.set-selector').val(),
    forme: $p.find('.forme').val(),
    item: $p.find('.item').val(),
    ability: $p.find('.ability').val(),
    nature: $p.find('.nature').val(),
    sps: Object.values(LEGACY).map(s => ~~$p.find(`.${s} input.sps`).val()),
    moves: [1, 2, 3, 4].map(n => $p.find(`.move${n} select.move-selector`).val()),
  });
}

function loadIntoPanel(side, kind, team, i) {
  const slots = kind === 'team' ? team.slots : opponentSlots().slots;
  const set = slots[i];
  if (!set || !dex.species[set.species]) return toast(`${set ? set.species : 'This slot'} can't be loaded.`);
  const species = calcSpecies(set, team?.id, i);
  const name = setNameFor(kind, team, i);
  const id = `${species} (${name})`;
  if (!SETDEX_CHAMPIONS[species] || !SETDEX_CHAMPIONS[species][name]) registerAll();
  // select2 3.4: data(obj, true) sets the value and label, then fires "change" for upstream's
  // set loader. (A plain .val().change() would make select2 reset the label to its default.)
  $(`#${side} input.set-selector`).select2('data', {id, text: id, pokemon: species, set: name}, true);
  loaded[side] = {kind, teamId: team?.id || null, slot: i, id, source: JSON.stringify(set), snapshot: null, modified: false};
  // Upstream fills the panel synchronously; take the snapshot once any follow-up events settle.
  setTimeout(() => {
    if (loaded[side] && loaded[side].id === id) loaded[side].snapshot = readPanel(side);
    renderStrips();
  }, 0);
}

/** A team or opponent set picked from the search dropdown counts as loaded from its slot. */
function trackPicked(side) {
  const data = $(`#${side} input.set-selector`).select2('data');
  const calcSet = data && SETDEX_CHAMPIONS[data.pokemon]?.[data.set];
  const kind = calcSet?.extKind;
  if (!kind || calcSet.extSlot == null) return null;
  const team = kind === 'team' ? store.teams.find(t => t.id === calcSet.extTeamId) : null;
  const set = kind === 'team' ? team?.slots[calcSet.extSlot] : opponent.pasted.slots[calcSet.extSlot];
  if (!set) return null;
  return {kind, teamId: team?.id || null, slot: calcSet.extSlot, id: data.id, source: JSON.stringify(set),
    snapshot: readPanel(side), modified: false};
}

function checkModified(side) {
  const l = loaded[side];
  const id = $(`#${side} input.set-selector`).val();
  if (!l || l.id !== id) {
    if (l && !l.snapshot) return; // still loading from a strip
    loaded[side] = trackPicked(side); // a different set was picked from the search
  } else if (l.snapshot) {
    l.modified = readPanel(side) !== l.snapshot;
  }
  renderStrips();
}

/** Writes Pokémon 1 back into the team slot it was loaded from. */
function saveToTeam() {
  const l = loaded.p1;
  const team = l && store.teams.find(t => t.id === l.teamId);
  if (!team || !team.slots[l.slot]) return;
  if (JSON.stringify(team.slots[l.slot]) !== l.source) {
    // Changed elsewhere (e.g. the Team Builder in another tab) since it was loaded here.
    loaded.p1 = null;
    renderStrips();
    toast(`${team.name} slot ${l.slot + 1} was changed in another tab, so this wasn’t saved. Load it again to edit it.`);
    return;
  }
  const $p = $('#p1');
  const old = team.slots[l.slot];
  const id = $p.find('input.set-selector').val();
  const shown = $p.find('.forme').is(':visible') ? $p.find('.forme').val() : id.slice(0, id.indexOf(' ('));
  const resolved = resolveSpecies(shown) || {species: old.species};
  const set = emptySet(resolved.species);
  set.nickname = old.nickname;
  set.item = $p.find('.item').val() || '';
  set.ability = $p.find('.ability').val() || '';
  set.nature = $p.find('.nature').val();
  for (const [stat, legacy] of Object.entries(LEGACY)) set.sps[stat] = ~~$p.find(`.${legacy} input.sps`).val();
  const panelMoves = [1, 2, 3, 4].map(n => $p.find(`.move${n} select.move-selector`).val())
    .filter(move => move && move !== '(No Move)');
  // The calc may show moves in a different order; keep the team's order, putting new moves in the
  // places of the ones that were replaced.
  const kept = old.moves.map(move => (panelMoves.includes(move) ? move : null));
  const added = panelMoves.filter(move => !kept.includes(move));
  set.moves = kept.map(move => move || added.shift() || '');
  // A Mega loads with the Mega's ability; if that's what the panel still shows, keep the stored ability.
  const megaAbility = dex.formes[battleForme(set)]?.ability;
  if (old.species === set.species && megaAbility && set.ability === megaAbility && old.ability) set.ability = old.ability;
  if (!allowedAbilities(set).includes(set.ability)) set.ability = old.species === set.species ? old.ability : set.ability;
  team.slots[l.slot] = set;
  touch(team);
  saveStore(store);
  l.source = JSON.stringify(set);
  registerAll();
  const species = calcSpecies(set, team.id, l.slot);
  const name = setNameFor('team', team, l.slot);
  l.id = `${species} (${name})`;
  // Keep the panel as it is; just point its selection at the (updated) team set.
  $p.find('input.set-selector').select2('data', {id: l.id, text: l.id, pokemon: species, set: name});
  l.snapshot = readPanel('p1');
  l.modified = false;
  renderStrips();
  toast(`Saved to ${team.name}, slot ${l.slot + 1}.`);
}

// ---------------------------------------------------------------- strips

function slotButton(side, kind, team, set, i) {
  const l = loaded[side];
  const isLoaded = l && l.kind === kind && l.slot === i && l.teamId === (team?.id || null);
  const forme = battleForme(set);
  const isMega = forme !== set.species;
  const off = megaOff[megaKey(team?.id, i)];
  const button = h('button', {
    class: 'ext-strip-slot' + (isLoaded ? ' ext-strip-loaded' : ''),
    title: `Load into Pokémon ${side === 'p1' ? 1 : 2}`,
    onclick: () => loadIntoPanel(side, kind, team, i),
  },
  sprite(isMega && !off ? forme : set.species),
  h('span', {class: 'ext-strip-text'},
    h('span', {class: 'ext-strip-name'}, set.nickname || set.species),
    h('span', {class: 'ext-strip-item'}, set.item || 'No item'),
    isLoaded && l.modified ? h('span', {class: 'ext-strip-modified'}, 'modified') : null));
  const extras = [];
  if (isMega) {
    extras.push(h('button', {
      class: 'ext-chip' + (off ? '' : ' ext-chip-on'),
      title: off ? 'Loads as the base forme. Click to load as the Mega forme.' : 'Loads as the Mega forme. Click to load as the base forme.',
      onclick: e => {
        e.stopPropagation();
        megaOff[megaKey(team?.id, i)] = !off;
        localStorage.setItem(MEGA_OFF_KEY, JSON.stringify(megaOff));
        if (isLoaded) loadIntoPanel(side, kind, team, i);
        else renderStrips();
      },
    }, 'Mega'));
  }
  if (kind === 'opponent' && !team) {
    extras.push(h('button', {
      class: 'ext-chip ext-chip-remove', title: 'Remove from the opponent team',
      onclick: e => {
        e.stopPropagation();
        opponent.pasted.slots.splice(i, 1);
        shiftOpponentMegaOff(i);
        if (loaded.p2 && loaded.p2.kind === 'opponent') loaded.p2 = null;
        saveOpponent();
        registerAll();
        renderStrips();
      },
    }, '×'));
  }
  return h('div', {class: 'ext-strip-row' + (extras.length ? ' ext-has-chips' : '')},
    button, extras.length ? h('span', {class: 'ext-strip-chips'}, extras) : null);
}

function renderMyStrip() {
  const el = strips.p1;
  el.textContent = '';
  const teams = teamsForFormat();
  const team = myTeam();
  el.append(h('div', {class: 'ext-strip-head'},
    h('span', {class: 'ext-strip-title'}, 'My team'),
    h('a', {class: 'ext-strip-link', href: './teambuilder.html', title: 'Edit teams in the Team Builder'}, 'Edit')));
  if (!teams.length) {
    el.append(h('p', {class: 'ext-strip-note'}, `No ${FORMAT_LABEL[Ext.getFormat()]} teams yet. `,
      h('a', {href: './teambuilder.html'}, 'Build one')));
    return;
  }
  el.append(h('select', {
    class: 'ext-strip-select', 'aria-label': 'Switch team',
    onchange: e => { localStorage.setItem(teamKey(Ext.getFormat()), e.target.value); renderStrips(); },
  }, teams.map(t => {
    const o = h('option', {value: t.id}, t.name);
    o.selected = t.id === team.id;
    return o;
  })));
  if (!team.slots.length) el.append(h('p', {class: 'ext-strip-note'}, 'This team is empty.'));
  el.append(h('div', {class: 'ext-strip-slots'}, team.slots.map((set, i) => slotButton('p1', 'team', team, set, i))));
  const l = loaded.p1;
  const canSave = l && l.kind === 'team' && l.modified && store.teams.some(t => t.id === l.teamId);
  el.append(h('button', {
    class: 'ext-strip-btn ext-strip-save', disabled: !canSave,
    title: canSave ? 'Write Pokémon 1 back into its team slot' : 'Load a team Pokémon into Pokémon 1 and change it to save it back',
    onclick: saveToTeam,
  }, 'Save to team'));
}

function renderOpponentStrip() {
  const el = strips.p2;
  el.textContent = '';
  const {team, slots} = opponentSlots();
  el.append(h('div', {class: 'ext-strip-head'}, h('span', {class: 'ext-strip-title'}, 'Opponent')));
  const select = h('select', {
    class: 'ext-strip-select', 'aria-label': 'Opponent team',
    onchange: e => {
      const value = e.target.value;
      opponent.source = value === 'paste' ? 'paste' : 'team';
      opponent.teamId = value === 'paste' ? null : value;
      saveOpponent();
      renderStrips();
    },
  }, h('option', {value: 'paste'}, `Pasted / picked (${opponent.pasted.slots.length})`),
  teamsForFormat().map(t => h('option', {value: t.id}, t.name)));
  select.value = team ? team.id : 'paste';
  el.append(select);
  if (!slots.length) {
    el.append(h('p', {class: 'ext-strip-note'}, 'Paste their team (PokePaste link or text), or add Pokémon from usage.'));
  }
  el.append(h('div', {class: 'ext-strip-slots'}, slots.map((set, i) => slotButton('p2', team ? 'team' : 'opponent', team, set, i))));
  if (!team) {
    el.append(h('div', {class: 'ext-strip-actions'},
      h('button', {class: 'ext-strip-btn', onclick: openPasteDialog}, 'Paste'),
      h('button', {class: 'ext-strip-btn', title: 'Read their team from a team preview screenshot', onclick: openScreenshotDialog}, 'Screenshot'),
      h('button', {class: 'ext-strip-btn', title: 'Pick a team from tournaments, players and content creators', onclick: openLibraryDialog}, 'Find team'),
      h('button', {class: 'ext-strip-btn', disabled: slots.length >= 6, onclick: openUsageDialog}, '+ Usage'),
      h('button', {class: 'ext-strip-btn', disabled: !slots.length, onclick: saveOpponentAsTeam}, 'Save as team'),
      h('button', {class: 'ext-strip-btn', disabled: !slots.length, onclick: clearOpponent}, 'Clear')));
  }
}

function renderStrips() {
  if (!strips.p1) return;
  renderMyStrip();
  renderOpponentStrip();
}

// ---------------------------------------------------------------- opponent actions

function dialog(title, body, actions) {
  const d = h('dialog', {class: 'ext-dialog'}, h('h3', null, title), body, h('div', {class: 'ext-dialog-actions'}, actions));
  d.addEventListener('close', () => d.remove());
  document.body.append(d);
  showDialog(d);
  return d;
}

function openPasteDialog() {
  const text = h('textarea', {rows: 12, placeholder: 'PokePaste link, or Showdown team text'});
  const status = h('p', {class: 'ext-dialog-status'});
  const d = dialog('Paste the opponent\'s team', [text, status], [
    h('button', {class: 'ext-strip-btn ext-strip-primary', onclick: async () => {
      const value = text.value.trim();
      if (!value) return;
      try {
        let body = value;
        let name = 'Opponent';
        if (pokepasteId(value) && !value.includes('\n')) {
          status.textContent = 'Fetching from PokePaste…';
          const paste = await fetchPokepaste(value);
          body = paste.paste;
          name = paste.title || name;
        }
        if (!d.open) return; // cancelled while fetching
        const {sets, warnings} = parseTeam(body);
        if (!sets.length) throw new Error('No Pokémon found in that text.');
        opponent = {source: 'paste', teamId: null, pasted: {name, slots: sets}};
        shiftOpponentMegaOff();
        saveOpponent();
        registerAll();
        loaded.p2 = null;
        d.close();
        renderStrips();
        toast(`Opponent: ${sets.length} Pokémon.` + (warnings.length ? ` ${warnings.join(' ')}` : ''));
      } catch (err) {
        status.textContent = err.message;
      }
    }}, 'Use this team'),
    h('button', {class: 'ext-strip-btn', onclick: () => d.close()}, 'Cancel'),
  ]);
  text.focus();
}

function usageToSet(entry) {
  const forme = dex.formes[entry.name];
  const set = emptySet(forme ? forme.base : entry.name);
  set.item = entry.set.item || '';
  set.ability = entry.set.ability;
  set.moves = [...entry.set.moves, '', '', '', ''].slice(0, 4);
  if (entry.set.sps) {
    set.nature = entry.set.nature;
    set.sps = {...entry.set.sps};
  }
  return set;
}

function openUsageDialog() {
  const search = h('input', {class: 'ext-dialog-search', placeholder: 'Search Pokémon…', autocomplete: 'off'});
  const list = h('ul', {class: 'ext-usage-list'});
  const entries = usageList(Ext.getFormat());
  const render = () => {
    const q = search.value.trim().toLowerCase();
    list.textContent = '';
    for (const e of entries.filter(x => !q || x.name.toLowerCase().includes(q))) {
      list.append(h('li', null, h('button', {class: 'ext-usage-pick', onclick: () => {
        opponent.source = 'paste';
        opponent.teamId = null;
        opponent.pasted.slots.push(usageToSet(e));
        saveOpponent();
        registerAll();
        renderStrips();
        if (opponent.pasted.slots.length >= 6) d.close();
        else toast(`Added ${e.name} (${opponent.pasted.slots.length}/6).`);
      }}, sprite(e.name), h('span', null, e.name), h('span', {class: 'ext-usage-pct'}, e.usage != null ? `${Math.round(e.usage * 10) / 10}%` : `#${e.rank} in-game`))));
    }
  };
  search.addEventListener('input', render);
  render();
  const d = dialog(`Add from ${FORMAT_LABEL[Ext.getFormat()]} usage (Usage Composite sets)`, [search, list],
    [h('button', {class: 'ext-strip-btn', onclick: () => d.close()}, 'Done')]);
  search.focus();
}

// ---- Opponent from a team preview screenshot (tb/shot/preview.js does the reading) ----

let spriteData = null;

function loadSpriteData() {
  spriteData ||= fetch('./ext/data/sprites.json').then(res => {
    if (!res.ok) throw new Error('The picture data for screenshots is missing on the site today. Try again tomorrow.');
    return res.json();
  }).catch(err => {
    spriteData = null;
    throw err;
  });
  return spriteData;
}

/** The opponent's set for a species: its most used Usage Composite set (or just the species). */
function screenshotSet(name, format) {
  const entry = usageList(format).find(e => e.name === name || dex.formes[e.name]?.base === name);
  if (entry) return usageToSet(entry);
  const set = emptySet(name);
  set.ability = dex.species[name]?.abilities[0] || '';
  return set;
}

function openScreenshotDialog() {
  const format = Ext.getFormat();
  const legal = Object.keys(dex.species).filter(n => !dex.species[n].formats || dex.species[n].formats.includes(format)).sort();
  const usageOrder = usageList(format).map(e => e.name);
  let columns = null; // per team shown: per panel, its candidates best first
  let column = 0;
  let picksByColumn = []; // the chosen Pokémon per team shown (kept when switching between them)
  let runId = 0;
  const fileInput = h('input', {type: 'file', accept: 'image/*', hidden: true,
    onchange: () => { if (fileInput.files[0]) read(fileInput.files[0]); fileInput.value = ''; }});
  const drop = h('div', {class: 'ext-shot-drop', tabindex: 0},
    'Drop the team preview screenshot here, paste it (Ctrl+V), or ',
    h('button', {class: 'ext-shot-link', onclick: () => fileInput.click()}, 'choose a file'), '.');
  const status = h('p', {class: 'ext-dialog-status'});
  const list = h('div', {class: 'ext-shot-list'});
  const useButton = h('button', {class: 'ext-strip-btn ext-strip-primary', disabled: true, onclick: apply}, 'Use this team');
  const otherButton = h('button', {class: 'ext-strip-btn', hidden: true, onclick: () => {
    column = (column + 1) % columns.length;
    render();
  }}, 'Other team in the screenshot');
  const d = dialog('Opponent from a screenshot', [
    h('p', {class: 'ext-shot-hint'}, 'The team preview before a battle (the six Pokémon with their type icons). The Pokémon are ' +
      'recognised from their types, gender and picture, and get their Usage Composite set. Nothing is uploaded.'),
    drop, fileInput, status, list,
  ], [useButton, otherButton, h('button', {class: 'ext-strip-btn', onclick: () => d.close()}, 'Cancel')]);
  d.addEventListener('close', () => { runId++; });
  d.addEventListener('paste', e => {
    const file = [...(e.clipboardData?.files || [])].find(f => !f.type || f.type.startsWith('image/'));
    if (file) {
      e.preventDefault();
      read(file);
    }
  });
  drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('ext-shot-over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('ext-shot-over'));
  drop.addEventListener('drop', e => {
    e.preventDefault();
    drop.classList.remove('ext-shot-over');
    const file = [...e.dataTransfer.files].find(f => !f.type || f.type.startsWith('image/'));
    if (file) read(file);
  });
  drop.focus();

  async function read(file) {
    const id = ++runId;
    columns = null;
    list.textContent = '';
    useButton.disabled = true;
    otherButton.hidden = true;
    status.textContent = 'Reading the screenshot…';
    try {
      const [img, sprites] = await Promise.all([decodeImage(file), loadSpriteData()]);
      if (id !== runId || !d.open) return;
      const found = findPreviewPanels(img);
      if (!found.length) {
        throw new Error('This doesn\u2019t look like a team preview (a column of crimson panels with the Pokémon and their type icons).');
      }
      columns = found.map(panels => panels.map(p => rankPanel(
        {types: readTypes(img, p), gender: readGender(img, p), picture: describePanel(img, p)},
        {dex, format, sprites, usageOrder})));
      picksByColumn = columns.map(panels => panels.map(ranked => (ranked[0].typeMatch ? ranked[0].name : '')));
      // When both teams are in the screenshot, the opponent's is usually the one on the right.
      column = columns.length - 1;
      render();
    } catch (err) {
      if (id === runId) status.textContent = err.message;
    }
  }

  function render() {
    list.textContent = '';
    otherButton.hidden = columns.length < 2;
    const picks = picksByColumn[column];
    columns[column].forEach((ranked, i) => {
      const sure = isSure(ranked);
      const image = h('span', {class: 'ext-shot-sprite'}, picks[i] ? sprite(picks[i]) : null);
      const likely = ranked.filter(r => r.typeMatch).slice(0, 6).map(r => r.name);
      const select = h('select', {
        class: 'ext-shot-select' + (sure ? '' : ' ext-shot-check'),
        title: sure ? null : 'Not sure: check this one',
        onchange: () => {
          picks[i] = select.value;
          image.textContent = '';
          if (picks[i]) image.append(sprite(picks[i]));
          useButton.disabled = !picks.some(Boolean);
        },
      },
      h('option', {value: ''}, '(leave out)'),
      likely.length ? h('optgroup', {label: 'Closest matches'}, likely.map(n => h('option', {value: n, selected: n === picks[i] || null}, n))) : null,
      h('optgroup', {label: 'All'}, legal.filter(n => !likely.includes(n)).map(n => h('option', {value: n}, n))));
      list.append(h('div', {class: 'ext-shot-row'}, h('span', {class: 'ext-shot-num'}, i + 1), image, select));
    });
    const unsure = columns[column].filter(r => !isSure(r)).length;
    status.textContent = unsure ? `${unsure} Pokémon ${unsure > 1 ? 'are' : 'is'} not certain (highlighted): please check.` : '';
    useButton.disabled = !picks.some(Boolean);
  }

  function apply() {
    const slots = picksByColumn[column].filter(Boolean).map(name => screenshotSet(name, format));
    const next = {source: 'paste', teamId: null, pasted: {name: 'Opponent (screenshot)', slots}};
    // Save first: if the browser's storage is full, the current opponent stays as it was.
    try {
      localStorage.setItem(OPPONENT_KEY, JSON.stringify(next));
    } catch (err) {
      status.textContent = 'Could not save the team: this browser’s storage is full.';
      return;
    }
    opponent = next;
    try {
      shiftOpponentMegaOff();
    } catch (err) { /* leftover Mega switches of the old roster: harmless */ }
    registerAll();
    loaded.p2 = null;
    d.close();
    renderStrips();
    toast(`Opponent: ${slots.length} Pokémon from the screenshot, with their Usage Composite sets.`);
  }
}

// ---- Opponent from the team library (tb/library.js) ----

function openLibraryDialog() {
  const body = h('div', {class: 'ext-lib ext-lib-in-dialog'});
  const d = dialog('Find a team', [body], [h('button', {class: 'ext-strip-btn', onclick: () => d.close()}, 'Close')]);
  d.classList.add('ext-dialog-wide');
  renderLibrary(body, {
    format: Ext.getFormat(),
    actions: [
      {label: 'Use as opponent', primary: true, run: team => {
        const next = {source: 'paste', teamId: null, pasted: {name: teamName(team).slice(0, 80), slots: structuredClone(team.sets)}};
        // Save first: if the browser's storage is full, this throws and the opponent stays as it was.
        localStorage.setItem(OPPONENT_KEY, JSON.stringify(next));
        opponent = next;
        try {
          shiftOpponentMegaOff();
        } catch (err) { /* leftover Mega switches of the old roster: harmless */ }
        // The library is VGC: switch the calculator to Doubles as the Teams page does.
        if (Ext.getFormat() !== 'Doubles') Ext.setFormat('Doubles');
        registerAll();
        loaded.p2 = null;
        d.close();
        renderStrips();
        toast(`Opponent: ${next.pasted.name}`);
      }},
      {label: 'Add to Team Builder', run: team => {
        addToTeamBuilder(team);
        store = loadStore();
        registerAll();
        renderStrips();
        return 'Added to the Team Builder.';
      }},
    ],
  });
}

function saveOpponentAsTeam() {
  const team = newTeam(Ext.getFormat(), opponent.pasted.name || 'Opponent');
  team.slots = structuredClone(opponent.pasted.slots);
  store.teams.push(team);
  saveStore(store);
  registerAll();
  renderStrips();
  toast(`Saved as "${team.name}" in the Team Builder.`);
}

function clearOpponent() {
  opponent.pasted = {name: 'Opponent', slots: []};
  shiftOpponentMegaOff();
  if (loaded.p2 && loaded.p2.kind === 'opponent') loaded.p2 = null;
  saveOpponent();
  registerAll();
  renderStrips();
}

// ---------------------------------------------------------------- start

function mountStrips() {
  for (const [side, cls] of [['p1', 'ext-strip-left'], ['p2', 'ext-strip-right']]) {
    strips[side] = h('div', {class: `ext-strip ${cls}`, role: 'region', 'aria-label': side === 'p1' ? 'My team' : 'Opponent team'});
    $(`#${side} > legend`).after(strips[side]);
    // Watch for edits in the panel (ignoring the strip itself) to show "modified".
    let timer = null;
    $(`#${side}`).on('change keyup', event => {
      if ($(event.target).closest('.ext-strip').length) return;
      clearTimeout(timer);
      timer = setTimeout(() => checkModified(side), 50);
    });
  }
}

// The Matchups page's "open in the calc": a team slot as Pokémon 1, a Usage Composite set as Pokémon 2.
const HANDOFF_KEY = 'ext.calc.handoff';

function takeHandoff() {
  let data = null;
  try {
    data = JSON.parse(localStorage.getItem(HANDOFF_KEY));
  } catch (e) { /* ignore */ }
  localStorage.removeItem(HANDOFF_KEY);
  if (!data) return;
  if (data.format && data.format !== Ext.getFormat()) Ext.setFormat(data.format);
  const team = store.teams.find(t => t.id === data.teamId);
  if (team && team.slots[data.slot]) {
    localStorage.setItem(teamKey(team.format), team.id);
    // Matchups evaluated it in its battle forme (the Mega, if it holds its stone): load that one.
    const key = megaKey(team.id, data.slot);
    if (megaOff[key]) {
      delete megaOff[key];
      localStorage.setItem(MEGA_OFF_KEY, JSON.stringify(megaOff));
    }
    loadIntoPanel('p1', 'team', team, data.slot);
  }
  const setName = `${Ext.getFormat() === 'Singles' ? 'BSS' : 'VGC'} Usage Composite`;
  const opponent = data.opponent && Ext.calcName(data.opponent);
  if (opponent && SETDEX_CHAMPIONS[opponent] && SETDEX_CHAMPIONS[opponent][setName]) {
    const id = `${opponent} (${setName})`;
    $('#p2 input.set-selector').select2('data', {id, text: id, pokemon: opponent, set: setName}, true);
    loaded.p2 = null;
  }
  renderStrips();
}

loadData().then(() => {
  registerAll();
  mountStrips();
  renderStrips();
  // After upstream's own ready handler has loaded its default sets.
  $(() => setTimeout(takeHandoff, 0));
  Ext.onFormatChange(renderStrips);
  // Edits made in the Team Builder (another tab) show up here right away.
  window.addEventListener('storage', event => {
    if (event.key === STORAGE_KEY) {
      store = loadStore();
      for (const side of ['p1', 'p2']) {
        const l = loaded[side];
        const team = l && l.kind === 'team' && store.teams.find(t => t.id === l.teamId);
        if (l && l.kind === 'team' && (!team || JSON.stringify(team.slots[l.slot]) !== l.source)) loaded[side] = null;
      }
      registerAll();
      renderStrips();
    }
  });
}).catch(err => console.error('Champions Calc: could not load team data', err));
