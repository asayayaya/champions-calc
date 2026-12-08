// Speed Tiers: your team's Speed against the most used Pokémon of the current format (VGC / BSS),
// with Trick Room, Tailwind, stat stages, paralysis, Choice Scarf and weather/terrain abilities.
//
// Opponent speeds come from all of the usage data's spreads (in-game ranked data or Smogon), grouped by the Speed they produce:
// one row per common Speed, plus a Choice Scarf row when enough of them hold one.

import {FORMAT_LABEL, battleForme, calcStat, dex, loadData, toID, usageList} from '../tb/data.js';
import {applyTheme, h, sprite} from '../tb/dom.js';
import {loadStore, rememberTeam, teamFor, teamsFor} from '../tb/store.js';

const SETTINGS_KEY = 'ext.speed.v1';
const DEFAULTS = {
  top: 50,
  trickRoom: false,
  field: '',
  maxRows: false,
  mine: {stage: 0, tailwind: false, par: false},
  theirs: {stage: 0, tailwind: false, par: false},
};
const FIELDS = [
  {value: '', label: 'None'},
  {value: 'Sun', label: 'Sun (Chlorophyll)', ability: 'Chlorophyll'},
  {value: 'Rain', label: 'Rain (Swift Swim)', ability: 'Swift Swim'},
  {value: 'Sand', label: 'Sand (Sand Rush)', ability: 'Sand Rush'},
  {value: 'Snow', label: 'Snow (Slush Rush)', ability: 'Slush Rush'},
  {value: 'Electric Terrain', label: 'Electric Terrain (Surge Surfer)', ability: 'Surge Surfer'},
];
const STAGES = [-2, -1, 0, 1, 2];
const STAGE_MULT = {'-2': 2 / 4, '-1': 2 / 3, 0: 1, 1: 3 / 2, 2: 4 / 2};
// Rows for a Pokémon: its common Speeds (by share of its spreads), up to this many.
const MAX_SPREAD_ROWS = 3;
const MIN_SPREAD_SHARE = 10;
const MIN_SCARF_SHARE = 10;

const root = document.getElementById('app');
const state = {store: loadStore(), settings: loadSettings(), search: ''};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY));
    if (saved) {
      return {...DEFAULTS, ...saved, mine: {...DEFAULTS.mine, ...saved.mine}, theirs: {...DEFAULTS.theirs, ...saved.theirs}};
    }
  } catch (e) { /* defaults */ }
  return structuredClone(DEFAULTS);
}

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
}

const format = () => window.Ext.getFormat();

// ---------------------------------------------------------------- speed math

function baseSpeed(name) {
  return (dex.species[name] || dex.formes[name]).stats.spe;
}

function abilityOf(name, ability) {
  return dex.formes[name]?.ability || ability || '';
}

/** Final Speed with the side's modifiers (same order as the games: stage, then multipliers, then paralysis). */
function finalSpeed(stat, side, {scarf = false, ability = ''} = {}) {
  const s = state.settings;
  let speed = Math.floor(stat * STAGE_MULT[side.stage]);
  let mult = 1;
  if (scarf) mult *= 1.5;
  const field = FIELDS.find(f => f.value === s.field);
  if (field && field.ability && field.ability === ability) mult *= 2;
  if (side.tailwind) mult *= 2;
  speed = Math.floor(speed * mult);
  if (side.par) speed = Math.floor(speed / 2);
  return speed;
}

function parseSpread(spread) {
  const [nature, values] = spread.split(':');
  const [hp, atk, def, spa, spd, spe] = values.split('/').map(Number);
  return {nature, sps: {hp, atk, def, spa, spd, spe}};
}

function natureEffect(nature) {
  const n = dex.natures[nature];
  return n && n.plus === 'spe' ? '+' : n && n.minus === 'spe' ? '−' : '';
}

function spreadLabel(nature, spe) {
  return `${nature}${natureEffect(nature) ? ` (${natureEffect(nature)}Spe)` : ''} · ${spe} Spe SP`;
}

/** [[nature, speSP, share]]: every spread grouped by Speed nature + Speed SPs when the data has it
 *  (tools/data/usage.mjs), else the top few spreads. */
function speedSpreads(entry) {
  if (entry.top?.speeds) return entry.top.speeds;
  return (entry.top?.spreads || []).map(([spread, share]) => {
    const {nature, sps} = parseSpread(spread);
    return [nature, sps.spe, share];
  });
}

/** Rows for one usage entry: [{stat, label, share, notes[]}] before modifiers. */
function opponentRows(entry) {
  const base = baseSpeed(entry.name);
  const groups = new Map();
  for (const [nature, spe, share] of speedSpreads(entry)) {
    const sps = {spe};
    const stat = calcStat('spe', base, sps.spe, nature);
    const group = groups.get(stat) || {stat, share: 0, nature, spe: sps.spe, best: 0};
    group.share += share;
    if (share > group.best) Object.assign(group, {best: share, nature, spe: sps.spe});
    groups.set(stat, group);
  }
  const sorted = [...groups.values()].sort((a, b) => b.share - a.share);
  const rows = sorted
    .filter((g, i) => i === 0 || g.share >= MIN_SPREAD_SHARE)
    .slice(0, MAX_SPREAD_ROWS)
    .map(g => ({stat: g.stat, label: spreadLabel(g.nature, g.spe), share: g.share, notes: []}));

  const maxStat = calcStat('spe', base, 32, 'Jolly');
  if (!rows.length) {
    rows.push({stat: maxStat, label: 'Max Speed (+Spe, 32 SP)', notes: ['No SP data']});
    rows.push({stat: calcStat('spe', base, 0, 'Hardy'), label: 'Uninvested (neutral, 0 SP)', notes: ['No SP data']});
  } else if (state.settings.maxRows && !rows.some(r => r.stat === maxStat)) {
    rows.push({stat: maxStat, label: 'Max Speed (+Spe, 32 SP)', notes: ['Max']});
  }

  const scarf = (entry.top?.items || []).find(([item]) => item === 'Choice Scarf');
  if (scarf && scarf[1] >= MIN_SCARF_SHARE) {
    rows.push({...rows[0], label: rows[0].label, share: null, scarf: true,
      notes: [`Choice Scarf · ${Math.round(scarf[1])}% hold it`]});
  }
  return rows;
}

// ---------------------------------------------------------------- data for the list

// In the data's order: this regulation by usage, then Pokémon that only have last regulation's data.
function opponents() {
  const list = usageList(format());
  const top = state.settings.top ? list.slice(0, state.settings.top) : list;
  return top.map((entry, i) => ({...entry, rank: i + 1}));
}

function myMons(team) {
  if (!team) return [];
  return team.slots.filter(set => set && set.species && dex.species[set.species]).map(set => {
    const forme = battleForme(set);
    const stat = calcStat('spe', baseSpeed(forme), set.sps?.spe || 0, set.nature);
    const ability = abilityOf(forme, set.ability);
    const speed = finalSpeed(stat, state.settings.mine, {scarf: set.item === 'Choice Scarf', ability});
    const notes = [];
    if (set.item === 'Choice Scarf') notes.push('Choice Scarf');
    if (forme !== set.species) notes.push('Mega');
    return {name: forme, title: set.nickname || forme, set, stat, speed, ability, notes};
  });
}

function buildRows(team) {
  const s = state.settings;
  const rows = [];
  for (const [index, mon] of myMons(team).entries()) {
    rows.push({mine: true, index, name: mon.name, title: mon.title, speed: mon.speed,
      label: spreadLabel(mon.set.nature, mon.set.sps?.spe || 0), notes: abilityNote(mon.ability, mon.notes)});
  }
  for (const entry of opponents()) {
    const ability = abilityOf(entry.name, entry.set?.ability);
    for (const row of opponentRows(entry)) {
      rows.push({
        name: entry.name, title: entry.name, rank: entry.rank, usage: entry.usage, regulation: entry.regulation,
        speed: finalSpeed(row.stat, s.theirs, {scarf: row.scarf, ability}),
        label: row.label, share: row.share, notes: abilityNote(ability, row.notes),
      });
    }
  }
  const dir = s.trickRoom ? 1 : -1;
  rows.sort((a, b) => dir * (a.speed - b.speed) || (b.mine ? 1 : 0) - (a.mine ? 1 : 0) || (a.rank || 0) - (b.rank || 0));
  return rows;
}

function abilityNote(ability, notes) {
  const field = FIELDS.find(f => f.value === state.settings.field);
  return field && field.ability && field.ability === ability ? [...notes, `${ability} ×2`] : notes;
}

/** For each of my Pokémon: how many opponents (their most common Speed) it moves before / ties / after. */
function summary(team) {
  const s = state.settings;
  const opp = opponents().map(entry => {
    const rows = opponentRows(entry);
    const ability = abilityOf(entry.name, entry.set?.ability);
    return finalSpeed(rows[0].stat, s.theirs, {ability});
  });
  return myMons(team).map((mon, index) => {
    let before = 0;
    let ties = 0;
    let after = 0;
    for (const speed of opp) {
      if (speed === mon.speed) ties++;
      else if ((mon.speed > speed) !== s.trickRoom) before++;
      else after++;
    }
    return {...mon, index, before, ties, after, total: opp.length};
  });
}

// ---------------------------------------------------------------- rendering

function render() {
  const team = teamFor(state.store, format());
  root.textContent = '';
  root.append(h('div', {class: 'tool-layout'}, renderControls(team), h('section', {class: 'tool-main'},
    renderSummary(team), renderList(team))));
}

function update(mutate) {
  mutate(state.settings);
  saveSettings();
  render();
}

function checkbox(label, checked, onchange, title) {
  return h('label', {class: 'tool-check', title},
    h('input', {type: 'checkbox', checked, onchange: e => onchange(e.target.checked)}), label);
}

function selectEl(options, value, onchange) {
  const select = h('select', {class: 'tb-input', onchange: e => onchange(e.target.value)},
    options.map(o => h('option', {value: o.value, selected: String(o.value) === String(value)}, o.label)));
  return select;
}

function sideControls(title, key) {
  const side = state.settings[key];
  return h('fieldset', {class: 'tool-side'},
    h('legend', null, title),
    h('label', {class: 'tb-field'}, h('span', null, 'Speed stage'),
      selectEl(STAGES.map(v => ({value: v, label: v > 0 ? `+${v}` : String(v)})), side.stage,
        v => update(s => { s[key].stage = Number(v); }))),
    checkbox('Tailwind (×2)', side.tailwind, v => update(s => { s[key].tailwind = v; })),
    checkbox('Paralyzed (×0.5)', side.par, v => update(s => { s[key].par = v; })));
}

function teamPicker(team) {
  const teams = teamsFor(state.store, format());
  if (!teams.length) {
    return h('p', {class: 'tb-muted'}, `No ${FORMAT_LABEL[format()]} team yet. `,
      h('a', {href: './teambuilder.html'}, 'Build one in the Team Builder'), '.');
  }
  return h('label', {class: 'tb-field'}, h('span', null, 'Your team'),
    selectEl(teams.map(t => ({value: t.id, label: t.name})), team.id, id => {
      rememberTeam(format(), id);
      render();
    }));
}

function renderControls(team) {
  const s = state.settings;
  return h('aside', {class: 'tb-col tool-controls'},
    h('div', {class: 'tb-col-head'}, h('h2', null, 'Speed Tiers')),
    teamPicker(team),
    h('label', {class: 'tb-field'}, h('span', null, 'Compare with'),
      selectEl([20, 30, 50, 0].map(v => ({value: v, label: v ? `Top ${v} by usage` : 'Every Pokémon with data'})), s.top,
        v => update(x => { x.top = Number(v); }))),
    h('label', {class: 'tb-field'}, h('span', null, 'Find'),
      h('input', {class: 'tb-input', type: 'search', placeholder: 'Pokémon name', value: state.search,
        oninput: e => { state.search = e.target.value; renderListOnly(); }})),
    checkbox('Trick Room (slowest first)', s.trickRoom, v => update(x => { x.trickRoom = v; })),
    h('label', {class: 'tb-field'}, h('span', null, 'Weather / terrain'),
      selectEl(FIELDS, s.field, v => update(x => { x.field = v; }))),
    sideControls('Your side', 'mine'),
    sideControls('Their side', 'theirs'),
    checkbox('Show a max-Speed row for everyone', s.maxRows, v => update(x => { x.maxRows = v; }),
      'Adds +Spe 32 SP for Pokémon whose common spreads are slower'),
    h('p', {class: 'tb-small tb-muted'},
      'Their Speeds come from the usage data’s most common spreads (in-game ranked data, or Smogon). ',
      'Choice Scarf rows appear when at least 10% of them hold one. ',
      'Weather and terrain double Speed only for Pokémon whose usual ability uses it.'));
}

function renderSummary(team) {
  const rows = summary(team);
  if (!rows.length) return null;
  const s = state.settings;
  return h('div', {class: 'tb-col tool-summary'},
    rows.map(mon => h('button', {type: 'button', class: 'tool-summary-item', title: 'Jump to it in the list',
      onclick: () => jumpTo(mon.index)},
      sprite(mon.name, 'sm'),
      h('div', null,
        h('strong', null, `${mon.title} · ${mon.speed}`),
        h('div', {class: 'tb-small tb-muted'},
          `${s.trickRoom ? 'Moves first vs' : 'Outspeeds'} ${mon.before} · ties ${mon.ties} · ` +
          `${s.trickRoom ? 'moves after' : 'outsped by'} ${mon.after}`)))),
    h('p', {class: 'tb-small tb-muted tool-summary-note'},
      `Against each of the ${rows[0].total} Pokémon’s most common Speed.`));
}

/** Scrolls the list to one of my Pokémon's rows and flashes it. */
function jumpTo(index) {
  const row = document.getElementById(`speed-mine-${index}`);
  if (!row) return;
  row.scrollIntoView({behavior: 'smooth', block: 'center'});
  row.classList.remove('tool-flash');
  void row.offsetWidth; // restart the animation when clicked again
  row.classList.add('tool-flash');
}

function backToTop() {
  const button = h('button', {type: 'button', class: 'tool-top', title: 'Back to top',
    onclick: () => scrollTo({top: 0, behavior: 'smooth'})}, '↑ Top');
  const sync = () => button.classList.toggle('tool-top-shown', scrollY > 300);
  addEventListener('scroll', sync, {passive: true});
  sync();
  return button;
}

let listSlot = null;
let lastTeam = null;

function renderList(team) {
  lastTeam = team;
  listSlot = h('div', {class: 'tb-col tool-list-wrap'});
  fillList();
  return listSlot;
}

function renderListOnly() {
  if (listSlot) fillList();
}

function fillList() {
  const rows = buildRows(lastTeam);
  const mySpeeds = new Set(rows.filter(r => r.mine).map(r => r.speed));
  const query = toID(state.search);
  const shown = query ? rows.filter(r => r.mine || toID(r.name).includes(query)) : rows;
  listSlot.textContent = '';
  if (!shown.length) {
    listSlot.append(h('p', {class: 'tb-muted'}, 'Nothing matches.'));
    return;
  }
  let previous = null;
  const body = h('tbody', null, shown.map(row => {
    const sameAsPrevious = previous === row.speed;
    previous = row.speed;
    const cls = ['tool-row', row.mine ? 'tool-mine' : '', !row.mine && mySpeeds.has(row.speed) ? 'tool-tie' : '',
      sameAsPrevious ? 'tool-same' : ''].join(' ');
    return h('tr', {class: cls, id: row.mine ? `speed-mine-${row.index}` : null},
      h('td', {class: 'tool-speed'}, sameAsPrevious ? '' : row.speed),
      h('td', {class: 'tool-poke'}, sprite(row.name, 'sm'),
        h('span', null, row.mine ? h('strong', null, row.title) : row.title)),
      h('td', {class: 'tool-spread'}, row.label),
      h('td', {class: 'tool-share tb-muted'},
        row.mine ? 'Your team' : `#${row.rank}${row.share != null ? ` · ${Math.round(row.share)}% of spreads` : ''}` +
          (row.regulation && row.regulation !== dex.regulation ? ` · Reg ${row.regulation}` : '')),
      h('td', {class: 'tool-notes'}, row.notes.map(n => h('span', {class: 'tool-badge'}, n))));
  }));
  listSlot.append(h('table', {class: 'tool-table'},
    h('thead', null, h('tr', null,
      h('th', null, 'Speed'), h('th', null, 'Pokémon'), h('th', null, 'Spread'), h('th', null, 'Usage'), h('th', null, ''))),
    body));
}

// ---------------------------------------------------------------- start

applyTheme();
document.body.append(backToTop());
loadData().then(() => {
  render();
  window.Ext.onFormatChange(() => render());
  addEventListener('storage', e => {
    if (e.key === 'ext.teams.v1') {
      state.store = loadStore();
      render();
    }
  });
}).catch(err => {
  root.textContent = `Could not load data: ${err.message}`;
});
