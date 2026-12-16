// Patch notes: what each Champions regulation added and changed (Pokémon, Mega Evolutions, items,
// moves, abilities, movepools), newest first. The data is worked out daily from Pokémon Showdown by
// tools/data/patchnotes.mjs (ext/data/patch-notes.json).

import {FORMAT_LABEL, TYPE_COLOR, dex, loadData} from '../tb/data.js';
import {applyTheme, h, sprite} from '../tb/dom.js';

const root = document.getElementById('app');

const FIELD = {
  type: 'Type', category: 'Category', bp: 'Power', acc: 'Accuracy', pp: 'PP', priority: 'Priority', target: 'Target',
  chances: 'Effect chance', critRatio: 'Critical-hit ratio', multihit: 'Hits', drain: 'Drain', recoil: 'Recoil', heal: 'Heal',
};
const TARGET = {
  normal: 'one Pokémon', adjacentFoe: 'one foe', allAdjacentFoes: 'both foes', allAdjacent: 'everyone next to it',
  self: 'the user', adjacentAlly: 'an ally', adjacentAllyOrSelf: 'the user or an ally', any: 'any Pokémon',
  allySide: 'the user’s side', foeSide: 'the foes’ side', all: 'the whole field', allies: 'the user and its allies',
  randomNormal: 'a random foe', scripted: 'depends',
};
const STAT_NAME = {hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe'};

/** A move value as the game says it. */
function value(field, v) {
  if (field === 'acc') return v == null ? 'never misses' : `${v}%`;
  if (v == null) return 'none';
  if (field === 'chances') return v.map(c => `${c}%`).join(' / ');
  if (field === 'drain' || field === 'recoil' || field === 'heal') return `${v[0]}/${v[1]}`;
  if (field === 'multihit') return Array.isArray(v) ? `${v[0]}–${v[1]}` : String(v);
  if (field === 'target') return TARGET[v] || v;
  if (field === 'priority') return v > 0 ? `+${v}` : String(v);
  return String(v);
}

const date = d => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}) : '');
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "VGC only" / "BSS only" for something legal in one format of the two. */
const formatTag = formats => (formats && formats.length === 1
  ? h('span', {class: 'tool-badge pn-only'}, `${FORMAT_LABEL[formats[0]] || formats[0]} only`) : null);

/** A Pokémon's picture: the site's own when it is still legal, else from its Showdown sprite id. */
function picture(entry) {
  if (dex.species[entry.name] || dex.formes[entry.name]) return sprite(entry.name, 'sm');
  const img = h('img', {class: 'tb-sprite tb-sprite-sm', alt: '', loading: 'lazy',
    src: `https://play.pokemonshowdown.com/sprites/gen5/${entry.sprite || ''}.png`});
  img.addEventListener('error', () => { img.style.visibility = 'hidden'; });
  return img;
}

/** An entry the search can find: `words` are everything it should match. */
const entry = (tag, cls, words, ...children) => h(tag, {class: cls, 'data-search': words.filter(Boolean).join(' ').toLowerCase()}, ...children);

/** A Pokémon with its picture; `mon` is one the search finds on its own, `monChip` one inside a row. */
const monChip = (e, ...extra) => h('span', {class: 'pn-mon'}, picture(e), h('span', null, e.name), ...extra, formatTag(e.formats));
const mon = (e, ...extra) => entry('span', 'pn-entry', [e.name, e.base, e.item], monChip(e, ...extra));

const moveChip = (name, type) => h('span', {class: 'pn-move', style: `--type: ${TYPE_COLOR[type] || '#888'}`, title: type || ''}, name);

const names = list => list.join(', ');

/** Before / now lines for a changed description. */
const textLines = text => (text ? [
  h('div', {class: 'pn-text'}, h('span', {class: 'pn-was'}, 'Before'), text.from),
  h('div', {class: 'pn-text'}, h('span', {class: 'pn-now'}, 'Now'), text.to),
] : null);

/** A titled section, or nothing when it has no entries. `closed`: collapsed until opened (or searched). */
function section(title, items, {grid = false, closed = false} = {}) {
  if (!items.length) return null;
  const head = [title, ' ', h('span', {class: 'pn-count'}, items.length)];
  const list = h('div', {class: grid ? 'pn-grid' : 'pn-rows'}, items);
  return closed
    ? h('details', {class: 'pn-sec'}, h('summary', null, head), list)
    : h('section', {class: 'pn-sec'}, h('h4', null, head), list);
}

function statLine(stats) {
  return Object.entries(stats).map(([s, {from, to}]) => `${STAT_NAME[s]} ${from} → ${to}`).join(', ');
}

function changesView(c) {
  const moveInfo = m => [m.category, m.bp ? `${m.bp} power` : null, value('acc', m.acc), `${m.pp} PP`].filter(Boolean).join(' · ');
  return [
    section('New Pokémon', c.added.pokemon.map(e => mon(e)), {grid: true}),
    section('New Mega Evolutions', c.added.megas.map(e => mon(e, h('span', {class: 'tb-muted tb-small'}, e.item))), {grid: true}),
    section('New items', c.added.items.map(e => entry('div', 'pn-row', [e.name, e.desc],
      h('b', null, e.name), formatTag(e.formats), h('div', {class: 'tb-muted'}, e.desc)))),
    section('New moves', c.added.moves.map(m => entry('div', 'pn-row', [m.name, m.type, ...m.learnedBy],
      moveChip(m.name, m.type), h('span', {class: 'tb-muted tb-small'}, ' ', moveInfo(m)),
      h('div', {class: 'tb-muted'}, m.desc),
      m.learnedBy.length ? h('div', {class: 'tb-small'}, h('span', {class: 'pn-label'}, 'Learned by'), names(m.learnedBy)) : null))),
    section('New abilities', c.added.abilities.map(a => entry('div', 'pn-row', [a.name, a.desc],
      h('b', null, a.name), h('div', {class: 'tb-muted'}, a.desc)))),
    section('Move changes', c.changed.moves.map(m => entry('div', 'pn-row', [m.name, m.type],
      moveChip(m.name, m.type),
      m.fields.map(f => h('span', {class: 'pn-change'}, `${FIELD[f.field] || f.field} ${value(f.field, f.from)} → ${value(f.field, f.to)}`)),
      textLines(m.text)))),
    section('Ability changes', c.changed.abilities.map(a => entry('div', 'pn-row', [a.name], h('b', null, a.name), textLines(a.text)))),
    section('Item changes', c.changed.items.map(it => entry('div', 'pn-row', [it.name],
      h('b', null, it.name),
      it.formats ? h('span', {class: 'pn-change'}, `Legal in ${names(it.formats.to.map(f => FORMAT_LABEL[f] || f)) || 'neither format'}`) : null,
      textLines(it.text)))),
    section('Pokémon changes', c.changed.pokemon.map(p => entry('div', 'pn-row', [p.name],
      monChip(p),
      p.types ? h('span', {class: 'pn-change'}, `Type ${p.types.from.join('/')} → ${p.types.to.join('/')}`) : null,
      p.stats ? h('span', {class: 'pn-change'}, statLine(p.stats)) : null,
      p.abilities?.added.length ? h('span', {class: 'pn-change'}, `New ability: ${names(p.abilities.added)}`) : null,
      p.abilities?.removed.length ? h('span', {class: 'pn-change'}, `Lost ability: ${names(p.abilities.removed)}`) : null,
      p.formats ? h('span', {class: 'pn-change'}, `Legal in ${names(p.formats.to.map(f => FORMAT_LABEL[f] || f)) || 'neither format'}`) : null))),
    section('Mega Evolution changes', c.changed.megas.map(p => entry('div', 'pn-row', [p.name, p.base],
      monChip(p),
      p.types ? h('span', {class: 'pn-change'}, `Type ${p.types.from.join('/')} → ${p.types.to.join('/')}`) : null,
      p.stats ? h('span', {class: 'pn-change'}, statLine(p.stats)) : null,
      p.ability ? h('span', {class: 'pn-change'}, `Ability ${p.ability.from} → ${p.ability.to}`) : null))),
    section('Moves added to movepools', c.movepools.added.map(m => entry('div', 'pn-row', [m.name, ...m.pokemon],
      moveChip(m.name, dex.moves[m.name]?.type), h('span', null, ' ', names(m.pokemon))))),
    section('Moves removed from movepools', c.movepools.removed.map(m => entry('div', 'pn-row', [m.name, ...m.pokemon],
      moveChip(m.name, dex.moves[m.name]?.type), h('span', null, ' ', names(m.pokemon))))),
    section('No longer available', [
      ...c.removed.pokemon.map(e => mon(e)),
      ...c.removed.megas.map(e => mon(e)),
      ...c.removed.items.map(it => entry('span', 'pn-entry pn-mon', [it.name], h('span', null, it.name), h('span', {class: 'tb-muted tb-small'}, 'item'))),
      ...c.removed.moves.map(m => entry('span', 'pn-entry pn-mon', [m.name, ...m.learnedBy], h('span', null, m.name),
        h('span', {class: 'tb-muted tb-small'}, m.learnedBy.length ? `move (${names(m.learnedBy)})` : 'move'))),
      ...c.removed.abilities.map(a => entry('span', 'pn-entry pn-mon', [a.name], h('span', null, a.name), h('span', {class: 'tb-muted tb-small'}, 'ability'))),
    ], {grid: true}),
  ];
}

/** One line counting what a regulation brought. */
function summary(c) {
  const parts = [
    c.added.pokemon.length && `${c.added.pokemon.length} new Pokémon`,
    c.added.megas.length && plural(c.added.megas.length, 'new Mega'),
    c.added.items.length && plural(c.added.items.length, 'new item'),
    c.added.moves.length && plural(c.added.moves.length, 'new move'),
    c.changed.moves.length && plural(c.changed.moves.length, 'move change'),
    c.changed.abilities.length && plural(c.changed.abilities.length, 'ability change'),
    (c.movepools.added.length + c.movepools.removed.length) && plural(c.movepools.added.length + c.movepools.removed.length, 'movepool change'),
  ].filter(Boolean);
  return parts.length ? h('p', {class: 'pn-summary'}, parts.join(' · ')) : null;
}

function regulationView(r) {
  const meta = [
    [date(r.start), r.end ? date(r.end) : (r.current ? 'now' : '')].filter(Boolean).join(' – '),
    r.version && (/^\d/.test(r.version) ? `Ver. ${r.version}` : r.version),
    `${r.roster.Doubles} Pokémon`, `${r.roster.megas} Megas`, `${r.roster.items} items`,
  ].filter(Boolean).join(' · ');
  const body = r.missing ? [
    h('p', {class: 'pn-summary pn-warn'}, `No changes listed: the data of Reg ${r.missing}, the regulation before it, wasn’t kept, ` +
      'and comparing with an older one would mix two regulations’ changes. See the official notes above.'),
  ] : r.changes ? [summary(r.changes), ...changesView(r.changes)] : [
    h('p', {class: 'pn-summary'}, 'The first regulation: everything that was legal at launch.'),
    section('Pokémon', r.first.pokemon.map(e => mon(e)), {grid: true, closed: true}),
    section('Mega Evolutions', r.first.megas.map(e => mon(e, h('span', {class: 'tb-muted tb-small'}, e.item))), {grid: true, closed: true}),
    section('Items', r.first.items.map(it => entry('div', 'pn-row', [it.name, it.desc],
      h('b', null, it.name), formatTag(it.formats), h('div', {class: 'tb-muted'}, it.desc))), {closed: true}),
  ];
  return h('article', {class: 'pn-reg', id: `reg-${r.regulation}`},
    h('header', {class: 'pn-head'},
      h('h3', null, `Regulation ${r.regulation}`, r.current ? h('span', {class: 'pn-current'}, 'Current') : null),
      h('div', {class: 'tb-small tb-muted'}, meta),
      r.links.length ? h('div', {class: 'pn-links tb-small'}, r.links.map(l => h('a', {href: l.url, target: '_blank', rel: 'noopener'}, l.name))) : null),
    r.approximate ? h('p', {class: 'tb-small pn-warn'},
      'Worked out from Showdown’s current data for this regulation, after it ended: changes to how things work may be missing.') : null,
    body);
}

/** Shows only the entries that match every word, and the sections and regulations that have one. */
function applySearch(list, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  for (const el of list.querySelectorAll('[data-search]')) {
    el.hidden = words.length > 0 && !words.every(w => el.dataset.search.includes(w));
  }
  for (const sec of list.querySelectorAll('.pn-sec')) {
    const any = [...sec.querySelectorAll('[data-search]')].some(el => !el.hidden);
    sec.hidden = !any;
    // A collapsed list opens to show what was found, and closes again when the search is cleared.
    if (sec.tagName === 'DETAILS' && words.length && any && !sec.open) {
      sec.open = true;
      sec.dataset.searchOpened = '1';
    } else if (sec.dataset.searchOpened && !words.length) {
      sec.open = false;
      delete sec.dataset.searchOpened;
    }
  }
  for (const reg of list.querySelectorAll('.pn-reg')) {
    reg.hidden = words.length > 0 && !reg.querySelector('.pn-sec:not([hidden])');
    for (const el of reg.querySelectorAll('.pn-summary')) el.hidden = words.length > 0;
  }
  const none = list.querySelector('.pn-none');
  none.hidden = !words.length || [...list.querySelectorAll('.pn-reg')].some(reg => !reg.hidden);
}

function render(notes) {
  root.textContent = '';
  const list = h('div', {class: 'pn-list'},
    notes.regulations.map(regulationView),
    h('p', {class: 'tb-muted pn-none', hidden: true}, 'Nothing matches.'));
  const search = h('input', {class: 'tb-input pn-search', type: 'search', placeholder: 'Find a Pokémon, move, ability or item…',
    'aria-label': 'Search the patch notes', oninput: () => applySearch(list, search.value)});
  root.append(
    h('div', {class: 'tb-col-head'}, h('h2', null, 'Patch notes')),
    h('p', {class: 'tb-small tb-muted pn-intro'},
      'What each regulation added and changed: Pokémon, Mega Evolutions, items, moves, abilities and movepools. ' +
      'Worked out daily from Pokémon Showdown’s data, comparing each regulation with the one before it as it was on ' +
      'its last day. Showdown’s own data fixes can show up as changes, and a changed description can be only new ' +
      'wording; the official notes are linked under each regulation.'),
    h('div', {class: 'pn-bar'},
      search,
      h('nav', {class: 'pn-jump'}, notes.regulations.map(r => h('a', {href: `#reg-${r.regulation}`, class: 'tool-badge'}, r.regulation)))),
    list);
}

applyTheme();
Promise.all([
  loadData(),
  fetch('./ext/data/patch-notes.json').then(res => {
    if (!res.ok) throw new Error('they aren’t available today (the daily update couldn’t make them). Try again tomorrow.');
    return res.json();
  }),
]).then(([, notes]) => render(notes)).catch(err => {
  root.textContent = `Could not load the patch notes: ${err.message}`;
});
