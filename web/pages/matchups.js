// Matchups (threat matrix): your 6 against the most used Pokémon of the current format.
// Each cell runs the calc's own damage engine both ways with each side's best damaging move,
// then shades the cell by who needs fewer hits (speed breaks ties). Click a cell to open it in the calc.

import {FORMAT_LABEL, STATS, battleForme, calcStat, dex, loadData, usageList} from '../tb/data.js';
import {applyTheme, h, sprite} from '../tb/dom.js';
import {loadStore, rememberTeam, teamFor, teamsFor} from '../tb/store.js';

const SETTINGS_KEY = 'ext.matchups.v1';
const HANDOFF_KEY = 'ext.calc.handoff';
const DEFAULTS = {top: 20, trickRoom: false};

const root = document.getElementById('app');
const state = {store: loadStore(), settings: loadSettings()};
const engine = window.calc;
const gen = engine.Generations.get(0); // Champions

function loadSettings() {
  try {
    return {...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY))};
  } catch (e) {
    return {...DEFAULTS};
  }
}

function update(mutate) {
  mutate(state.settings);
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  render();
}

const format = () => window.Ext.getFormat();

// ---------------------------------------------------------------- engine

function abilityOf(name, ability) {
  return dex.formes[name]?.ability || ability || '';
}

function baseStats(name) {
  return (dex.species[name] || dex.formes[name]).stats;
}

const ENGINE_FORMES = {Aegislash: {attack: 'Aegislash-Blade', defend: 'Aegislash-Shield'}};

/** A side of a matchup: {name, label, set, ability, speed, pokemon (engine), noSps}. */
function combatant(name, label, set) {
  const ability = abilityOf(name, set.ability);
  // Like the calc: Mega Stones aren't passed to the engine (the forme already is the Mega).
  const item = set.item && !dex.items[set.item]?.megaStone ? set.item : '';
  const sps = set.sps || {};
  const evs = Object.fromEntries(STATS.map(s => [s, sps[s] || 0]));
  const moves = (set.moves || []).filter(Boolean);
  const stat = calcStat('spe', baseStats(name).spe, sps.spe || 0, set.nature || 'Hardy');
  const speed = set.item === 'Choice Scarf' ? Math.floor(stat * 1.5) : stat;
  const make = engineName => {
    try {
      return new engine.Pokemon(gen, engineName, {level: 50, ability, item, nature: set.nature || 'Hardy', evs, moves});
    } catch (e) {
      console.warn('Matchups: the calc engine does not know', engineName, e);
      return null;
    }
  };
  // The engine only has Aegislash's formes: it attacks in Blade forme and takes hits in Shield forme.
  const formes = ENGINE_FORMES[name];
  const pokemon = make(formes ? formes.defend : name);
  const attacking = formes ? make(formes.attack) : pokemon;
  return {name, label, set, ability, item, moves, speed, pokemon, attacking, noSps: !set.sps};
}

/** The attacker's best damaging move against the defender: {move, min, max, avg, ko} in % of HP. */
function bestHit(attacker, defender, field) {
  if (!attacker.attacking || !defender.pokemon) return null;
  let best = null;
  for (const name of attacker.moves) {
    let move;
    try {
      move = new engine.Move(gen, name, {ability: attacker.ability, item: attacker.item});
    } catch (e) {
      continue;
    }
    if (move.category === 'Status') continue;
    let result;
    try {
      result = engine.calculate(gen, attacker.attacking, defender.pokemon, move, field);
    } catch (e) {
      continue;
    }
    const [lo, hi] = result.range();
    const hp = result.defender.maxHP();
    const hit = {move: name, min: (100 * lo) / hp, max: (100 * hi) / hp, result};
    hit.avg = (hit.min + hit.max) / 2;
    if (!best || hit.avg > best.avg) best = hit;
  }
  if (best && best.max > 0) {
    try {
      best.ko = best.result.kochance(false);
    } catch (e) {
      best.ko = null;
    }
  }
  return best;
}

/** Hits needed on average (rough: no recovery, no chip, no Protect). */
function hitsToKo(hit) {
  return hit && hit.avg > 0 ? Math.ceil(100 / hit.avg) : Infinity;
}

function koLabel(hit) {
  if (!hit || hit.max <= 0) return 'No damage';
  const ko = hit.ko;
  if (ko && ko.n) {
    const name = ko.n === 1 ? 'OHKO' : `${ko.n}HKO`;
    if (ko.chance >= 1) return name;
    if (!(ko.chance > 0)) return `poss. ${name}`;
    return ko.chance < 0.01 ? `<1% ${name}` : `${Math.round(ko.chance * 100)}% ${name}`;
  }
  return `${hitsToKo(hit)}HKO`;
}

function pctRange(hit) {
  if (!hit) return '—';
  const r = v => (v >= 10 ? Math.round(v) : Math.round(v * 10) / 10);
  return `${r(hit.min)}–${r(hit.max)}%`;
}

/** 'good' | 'bad' | 'even' for my Pokémon in this matchup. */
function verdict(mine, theirs, myHit, theirHit) {
  const a = hitsToKo(myHit);
  const b = hitsToKo(theirHit);
  if (a === Infinity && b === Infinity) return 'even';
  if (a !== b) return a < b ? 'good' : 'bad';
  if (mine.speed === theirs.speed) return 'even';
  return (mine.speed > theirs.speed) !== state.settings.trickRoom ? 'good' : 'bad';
}

// ---------------------------------------------------------------- data

function myCombatants(team) {
  if (!team) return [];
  return team.slots.map((set, slot) => ({set, slot}))
    .filter(({set}) => set && set.species && dex.species[set.species])
    .map(({set, slot}) => ({...combatant(battleForme(set), set.nickname || battleForme(set), set), slot}));
}

function opponentCombatants() {
  const list = usageList(format()).sort((a, b) => b.usage - a.usage).slice(0, state.settings.top);
  return list.filter(entry => entry.set).map(entry => ({...combatant(entry.name, entry.name, entry.set), usage: entry.usage}));
}

// Like the calc, weather and terrain come from the Pokémon's abilities. When both set one, the slower
// Pokémon's wins (it activates last when they come in together).
const WEATHER_ABILITIES = {'Drought': 'Sun', 'Orichalcum Pulse': 'Sun', 'Drizzle': 'Rain', 'Sand Stream': 'Sand', 'Snow Warning': 'Snow'};
const TERRAIN_ABILITIES = {'Electric Surge': 'Electric', 'Hadron Engine': 'Electric', 'Grassy Surge': 'Grassy',
  'Misty Surge': 'Misty', 'Psychic Surge': 'Psychic'};

function fieldFor(a, b) {
  const [first, last] = a.speed > b.speed ? [a, b] : [b, a];
  const pick = table => table[last.ability] || table[first.ability] || undefined;
  return new engine.Field({
    gameType: format() === 'Doubles' ? 'Doubles' : 'Singles',
    weather: pick(WEATHER_ABILITIES),
    terrain: pick(TERRAIN_ABILITIES),
  });
}

function matrix(team) {
  const mine = myCombatants(team);
  const rows = opponentCombatants().map(opp => {
    const cells = mine.map(me => {
      const field = fieldFor(me, opp);
      const myHit = bestHit(me, opp, field);
      const theirHit = bestHit(opp, me, field);
      return {me, opp, myHit, theirHit, verdict: verdict(me, opp, myHit, theirHit)};
    });
    return {opp, cells, answers: cells.filter(c => c.verdict === 'good').length};
  });
  return {mine, rows};
}

// ---------------------------------------------------------------- rendering

function selectEl(options, value, onchange) {
  return h('select', {class: 'tb-input', onchange: e => onchange(e.target.value)},
    options.map(o => h('option', {value: o.value, selected: String(o.value) === String(value)}, o.label)));
}

function renderControls(team) {
  const teams = teamsFor(state.store, format());
  return h('aside', {class: 'tb-col tool-controls'},
    h('div', {class: 'tb-col-head'}, h('h2', null, 'Matchups')),
    teams.length
      ? h('label', {class: 'tb-field'}, h('span', null, 'Your team'),
        selectEl(teams.map(t => ({value: t.id, label: t.name})), team.id, id => { rememberTeam(format(), id); render(); }))
      : h('p', {class: 'tb-muted'}, `No ${FORMAT_LABEL[format()]} team yet. `,
        h('a', {href: './teambuilder.html'}, 'Build one in the Team Builder'), '.'),
    h('label', {class: 'tb-field'}, h('span', null, 'Opponents'),
      selectEl([10, 20, 30, 40].map(v => ({value: v, label: `Top ${v} by usage`})), state.settings.top,
        v => update(s => { s.top = Number(v); }))),
    h('label', {class: 'tool-check'},
      h('input', {type: 'checkbox', checked: state.settings.trickRoom,
        onchange: e => update(s => { s.trickRoom = e.target.checked; })}),
      'Trick Room (slower moves first)'),
    h('div', {class: 'tool-legend'},
      h('div', null, h('span', {class: 'tool-swatch tool-good'}), 'You KO first'),
      h('div', null, h('span', {class: 'tool-swatch tool-bad'}), 'They KO first'),
      h('div', null, h('span', {class: 'tool-swatch tool-even'}), 'Even')),
    h('p', {class: 'tb-small tb-muted'},
      '→ is your best damaging move on them, ← is theirs on you, each picked by average damage. ',
      `Field: ${format() === 'Doubles' ? 'Doubles (spread moves deal 75%)' : 'Singles'}, plus weather and terrain from abilities like Drought or Grassy Surge (the slower Pokémon’s wins). `,
      'Their sets are the Usage Composite sets. Abilities like Intimidate, Protect, chip damage and recovery are not counted, ',
      'so treat colours as a first look, then click a cell to check it in the calc. ',
      'Speeds include Choice Scarf; “?” means their SPs are unknown (0 assumed).'));
}

function cellView(cell) {
  const {me, opp, myHit, theirHit} = cell;
  const faster = me.speed === opp.speed ? '=' : (me.speed > opp.speed) !== state.settings.trickRoom ? 'first' : 'second';
  const title = [
    `${me.label} → ${opp.label}: ${myHit ? `${myHit.move} ${pctRange(myHit)} (${koLabel(myHit)})` : 'no damaging move'}`,
    `${opp.label} → ${me.label}: ${theirHit ? `${theirHit.move} ${pctRange(theirHit)} (${koLabel(theirHit)})` : 'no damaging move'}`,
    `Speed ${me.speed} vs ${opp.speed}${opp.noSps ? ' (their SPs unknown)' : ''}: ` +
      (faster === '=' ? 'speed tie' : faster === 'first' ? 'you move first' : 'they move first'),
    'Click to open in the calc',
  ].join('\n');
  return h('td', {class: `tool-cell tool-${cell.verdict}`, title, onclick: () => openInCalc(me, opp)},
    h('div', {class: 'tool-hit'}, h('span', {class: 'tool-arrow'}, '→'), h('b', null, pctRange(myHit)),
      h('span', {class: 'tool-ko'}, myHit ? koLabel(myHit) : '')),
    h('div', {class: 'tool-hit tool-hit-in'}, h('span', {class: 'tool-arrow'}, '←'), h('b', null, pctRange(theirHit)),
      h('span', {class: 'tool-ko'}, theirHit ? koLabel(theirHit) : '')),
    h('div', {class: 'tool-speed-mark'}, faster === '=' ? 'Speed tie' : faster === 'first' ? 'You move first' : ''));
}

function renderMatrix(team) {
  const wrap = h('div', {class: 'tb-col tool-matrix-wrap'});
  if (!team || !team.slots.some(Boolean)) {
    wrap.append(h('p', {class: 'tb-muted'}, 'Pick a team with at least one Pokémon to see its matchups.'));
    return wrap;
  }
  const {mine, rows} = matrix(team);
  const threats = rows.filter(r => r.answers === 0).length;
  wrap.append(
    h('p', {class: 'tool-matrix-summary'},
      threats
        ? h('span', null, h('b', null, `${threats} of ${rows.length}`), ' common Pokémon have no good answer on your team (marked Threat).')
        : h('span', null, `Every one of the top ${rows.length} has at least one good answer on your team.`)),
    h('table', {class: 'tool-table tool-matrix'},
      h('thead', null, h('tr', null,
        h('th', null, 'Their Pokémon'),
        mine.map(me => h('th', {class: 'tool-me'}, sprite(me.name, 'sm'), h('div', null, me.label),
          h('div', {class: 'tb-small tb-muted'}, `Spe ${me.speed}`))),
        h('th', null, 'Answers'))),
      h('tbody', null, rows.map(row => h('tr', null,
        h('th', {class: 'tool-opp'}, h('div', {class: 'tool-opp-inner'}, sprite(row.opp.name, 'sm'),
          h('div', null, h('div', null, row.opp.label),
            h('div', {class: 'tb-small tb-muted'}, `${Math.round(row.opp.usage)}% · Spe ${row.opp.speed}${row.opp.noSps ? '?' : ''}`)))),
        row.cells.map(cellView),
        h('td', {class: 'tool-answers'}, row.answers ? String(row.answers) : h('span', {class: 'tool-threat'}, 'Threat'))))),
      h('tfoot', null, h('tr', null,
        h('th', null, 'Good matchups'),
        mine.map((me, i) => h('td', {class: 'tool-answers'}, String(rows.filter(r => r.cells[i].verdict === 'good').length))),
        h('td', null)))));
  return wrap;
}

function render() {
  const team = teamFor(state.store, format());
  root.textContent = '';
  const main = h('section', {class: 'tool-main'}, h('div', {class: 'tb-col tb-muted'}, 'Calculating…'));
  root.append(h('div', {class: 'tool-layout'}, renderControls(team), main));
  // Let the page paint "Calculating…" before the engine runs.
  setTimeout(() => {
    main.textContent = '';
    main.append(renderMatrix(team));
  }, 20);
}

function openInCalc(me, opp) {
  const team = teamFor(state.store, format());
  localStorage.setItem(HANDOFF_KEY, JSON.stringify({format: format(), teamId: team.id, slot: me.slot, opponent: opp.name}));
  location.href = './index.html';
}

// ---------------------------------------------------------------- start

applyTheme();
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
