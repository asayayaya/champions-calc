// The team library (ext/data/teams.json, made daily by tools/data/teams.mjs): whole VGC teams from
// Limitless tournaments and the VGCPastes Repository, with search and filters. Shared by the Teams
// page (web/pages/teams.js) and the calc's "Find team" dialog (web/calc-teams.js).

import {STATS, STAT_LABEL, battleForme, dex, toID} from './data.js';
import {h, sprite} from './dom.js';
import {loadStore, newTeam, saveStore, touch} from './store.js';
import {exportTeam} from './text.js';

const FILTERS_KEY = 'ext.teams.filters.v1';
const PAGE = 30;
export const DEFAULT_FILTERS = {
  q: '', include: [], exclude: [], source: 'all', placing: 0, days: 0, minPlayers: 0,
  teamId: false, realSps: false, regulation: 'current', sort: 'placing',
};
const PLACINGS = [[0, 'Any placing'], [1, 'Winner'], [4, 'Top 4'], [8, 'Top 8'], [16, 'Top 16'], [32, 'Top 32']];
const DAYS = [[0, 'Any date'], [7, 'Last 7 days'], [14, 'Last 14 days'], [30, 'Last 30 days']];
const SIZES = [[0, 'Any size'], [32, '32+ players'], [64, '64+ players'], [128, '128+ players'], [256, '256+ players']];
const SORTS = [['placing', 'Best placing'], ['newest', 'Newest'], ['size', 'Biggest event']];

let library = null;

/** {teams, regulation, previous, sources, generatedAt}, each team's sets unpacked to team-builder sets. */
export function loadLibrary() {
  library ||= fetch('./ext/data/teams.json').then(res => {
    if (!res.ok) throw new Error('The team library is not available on the site yet.');
    return res.json();
  }).then(data => {
    for (const team of data.teams) {
      // Limitless events are listed once; a team's team-list link comes from its event and player.
      if (typeof team.event === 'string') team.event = data.events?.[team.event] || null;
      if (team.source === 'tournament' && team.playerId && team.event?.url && !team.links?.limitless) {
        team.links = {limitless: `${team.event.url}/player/${encodeURIComponent(team.playerId)}/teamlist`, ...team.links};
      }
      // Where each Pokémon's SPs come from: 'source', 'estimate' (usage data), 'none', or 'unknown'
      // (an older file marks estimates per team only; team sheets never have SPs, so theirs are estimates).
      team.spsFrom = team.sets.map(row => !row[4] ? 'none'
        : row[6] ? 'estimate'
        : data.setEstimates || !team.spsEstimated ? 'source'
        : team.source === 'tournament' ? 'estimate' : 'unknown');
      team.sets = team.sets.map(([species, item, ability, nature, sps, moves]) => ({
        species, nickname: '', item, ability, nature,
        sps: Object.fromEntries(STATS.map((s, i) => [s, sps ? sps[i] : 0])), moves: [...moves],
      }));
      team.search = [team.player, team.playerId, team.owner, team.title, team.event?.name, team.rank, team.teamId, team.country,
        ...team.sets.flatMap(s => [s.species, battleForme(s), s.item])].filter(Boolean).join(' ').toLowerCase();
      team.speciesIds = new Set(team.sets.map(s => toID(s.species)));
    }
    return data;
  }).catch(err => {
    library = null;
    throw err;
  });
  return library;
}

export function loadFilters() {
  try {
    return {...DEFAULT_FILTERS, ...JSON.parse(localStorage.getItem(FILTERS_KEY))};
  } catch (err) {
    return {...DEFAULT_FILTERS};
  }
}

function saveFilters(filters) {
  try {
    localStorage.setItem(FILTERS_KEY, JSON.stringify(filters));
  } catch (err) { /* only a preference */ }
}

/** The teams that pass the filters, sorted. */
export function filterTeams(data, f) {
  const words = f.q.toLowerCase().split(/\s+/).filter(Boolean);
  const include = f.include.map(toID);
  const exclude = f.exclude.map(toID);
  const since = f.days ? new Date(Date.now() - f.days * 86400000).toISOString().slice(0, 10) : '';
  const teams = data.teams.filter(t =>
    (f.regulation === 'all' || (f.regulation === 'current' ? t.regulation === data.regulation : t.regulation !== data.regulation)) &&
    (f.source === 'all' || t.source === f.source) &&
    (!f.placing || (t.placing != null && t.placing <= f.placing)) &&
    (!since || (t.date && t.date >= since)) &&
    (!f.minPlayers || (t.event?.players || 0) >= f.minPlayers) &&
    (!f.teamId || t.teamId) &&
    (!f.realSps || (!t.spsEstimated && !t.spsMissing)) &&
    include.every(id => t.speciesIds.has(id)) &&
    !exclude.some(id => t.speciesIds.has(id)) &&
    words.every(w => t.search.includes(w)));
  const placing = t => t.placing ?? 1e6;
  const players = t => t.event?.players || 0;
  const date = t => t.date || '';
  const by = {
    placing: (a, b) => placing(a) - placing(b) || players(b) - players(a) || date(b).localeCompare(date(a)),
    newest: (a, b) => date(b).localeCompare(date(a)) || placing(a) - placing(b),
    size: (a, b) => players(b) - players(a) || placing(a) - placing(b) || date(b).localeCompare(date(a)),
  }[f.sort] || ((a, b) => 0);
  return teams.sort(by);
}

/** A short name for a team: its title, or "player · event". */
export function teamName(team) {
  if (team.title) return team.title;
  return [team.player, team.event?.name].filter(Boolean).join(' · ') || 'Team';
}

const placingLabel = team => {
  if (team.rank) return team.rank;
  if (team.placing == null) return '';
  const n = team.placing;
  const suffix = n % 100 >= 11 && n % 100 <= 13 ? 'th' : {1: 'st', 2: 'nd', 3: 'rd'}[n % 10] || 'th';
  return `${n}${suffix}`;
};

/** The team's Pokémon whose SPs come from `from` (see spsFrom in loadLibrary). */
const spsFromNames = (team, from) => team.sets.filter((s, i) => team.spsFrom[i] === from).map(s => s.species);

/** Notes for a team added to the Team Builder: where it came from, and which SPs aren't the source's. */
function teamNotes(team) {
  const estimated = spsFromNames(team, 'estimate');
  const none = spsFromNames(team, 'none');
  return [
    team.event && `${team.event.name}${team.placing != null ? ` · ${placingLabel(team)}` : ''}${team.event.players ? ` (${team.event.players} players)` : ''}`,
    team.player && `Player: ${team.player}${team.owner ? ` (${team.owner})` : ''}`,
    ...Object.values(team.links || {}),
    estimated.length ? `Estimated Stat Points (not in the source): ${estimated.length === team.sets.length ? 'all' : estimated.join(', ')}.`
      : team.spsFrom.includes('unknown') ? 'Some Stat Points are estimates (not in the source).' : null,
    none.length ? `No Stat Points (none in the source and none to estimate from): ${none.join(', ')}.` : null,
  ].filter(Boolean).join('\n');
}

/**
 * Adds a team to the Team Builder (a new Doubles team). Saves before anything else changes, so a full
 * storage leaves the store as it was. Returns the new team's id.
 */
export function addToTeamBuilder(team) {
  const store = loadStore();
  const target = newTeam('Doubles', teamName(team).slice(0, 80));
  target.slots = structuredClone(team.sets);
  target.teamId = team.teamId || '';
  target.notes = teamNotes(team);
  touch(target);
  saveStore({...store, teams: [...store.teams, target]});
  return target.id;
}

// ---- UI ----

// Type colours for the move chips (the usual in-game palette).
const TYPE_COLOR = {
  Normal: '#9fa19f', Fire: '#e62829', Water: '#2980ef', Electric: '#fac000', Grass: '#3fa129', Ice: '#3dcef3',
  Fighting: '#ff8000', Poison: '#9141cb', Ground: '#915121', Flying: '#81b9ef', Psychic: '#ef4179', Bug: '#91a119',
  Rock: '#afa981', Ghost: '#704170', Dragon: '#5060e1', Dark: '#624d4e', Steel: '#60a1b8', Fairy: '#ef70ef',
};

/** One Pokémon of a team, laid out to read at a glance: who, item, ability, nature, SPs, moves. */
function setCard(set, from) {
  const forme = battleForme(set);
  const n = dex.natures[set.nature];
  const nature = n?.plus && n.plus !== n.minus
    ? [set.nature, ' ', h('span', {class: 'ext-lib-up'}, `+${STAT_LABEL[n.plus]}`), ' ', h('span', {class: 'ext-lib-down'}, `−${STAT_LABEL[n.minus]}`)]
    : [set.nature];
  const total = STATS.reduce((t, s) => t + (set.sps[s] || 0), 0);
  const sps = from === 'none' ? [h('span', {class: 'ext-lib-muted', title: 'None in the source, and no usage data to estimate them: they are 0'}, 'None in the source')]
    : !total ? [h('span', {class: 'ext-lib-muted'}, '0 SPs')]
    : [STATS.filter(s => set.sps[s]).map(s => h('span', {class: 'ext-lib-sp'}, h('b', null, set.sps[s]), ` ${STAT_LABEL[s]}`)),
      from === 'estimate' ? h('span', {class: 'ext-lib-est-tag', title: 'Not in the source: estimated from usage data'}, 'estimate') : null];
  return h('div', {class: 'ext-lib-set'},
    h('div', {class: 'ext-lib-set-head'},
      sprite(forme, 'sm'),
      h('div', null,
        h('div', {class: 'ext-lib-set-name'}, forme),
        h('div', {class: 'ext-lib-muted'}, set.item || 'No item'))),
    h('div', {class: 'ext-lib-set-line'}, h('span', {class: 'ext-lib-label'}, 'Ability'), set.ability || '—'),
    h('div', {class: 'ext-lib-set-line'}, h('span', {class: 'ext-lib-label'}, 'Nature'), nature),
    h('div', {class: 'ext-lib-set-line'}, h('span', {class: 'ext-lib-label'}, 'SPs'), sps),
    h('div', {class: 'ext-lib-moves'}, set.moves.filter(Boolean).map(m => {
      const type = dex.moves[m]?.type;
      return h('span', {class: 'ext-lib-move', style: `--type: ${TYPE_COLOR[type] || '#888'}`, title: type ? `${m} (${type}, ${dex.moves[m].category})` : m}, m);
    })));
}

/** What the "SP estimate" marks mean for this team, or null when every SP is the source's own. */
function spsNote(team) {
  if (team.spsFrom.includes('unknown')) return 'Some of these SPs are estimated from usage data (the paste has none for them).';
  if (!team.spsFrom.includes('estimate')) return null;
  return team.source === 'tournament'
    ? 'Team sheets have no SPs: the ones marked "estimate" come from usage data.'
    : 'SPs marked "estimate" aren\'t in the paste: they come from usage data.';
}

/** The team's six sets as cards (the "Sets" section of a team). */
function setsView(team) {
  const note = spsNote(team);
  return h('div', null,
    note ? h('p', {class: 'ext-lib-muted ext-lib-sets-note'}, note) : null,
    h('div', {class: 'ext-lib-set-grid'}, team.sets.map((set, i) => setCard(set, team.spsFrom[i]))));
}

function select(options, value, onChange, label) {
  const el = h('select', {class: 'ext-lib-input', 'aria-label': label, onchange: () => onChange(el.value)},
    options.map(([v, text]) => h('option', {value: String(v), selected: String(v) === String(value) || null}, text)));
  return el;
}

function checkbox(text, checked, onChange) {
  const input = h('input', {type: 'checkbox', checked: checked || null, onchange: () => onChange(input.checked)});
  return h('label', {class: 'ext-lib-check'}, input, text);
}

/** Pokémon chips with a datalist of the legal species: [chips..., input]. */
function speciesPicker(label, names, values, onChange) {
  const listId = `ext-lib-species-${label.replace(/\W/g, '')}`;
  const input = h('input', {class: 'ext-lib-input ext-lib-species-input', list: listId, placeholder: label, 'aria-label': label});
  const add = () => {
    const name = names.find(n => toID(n) === toID(input.value));
    if (name && !values.includes(name)) onChange([...values, name]);
    input.value = '';
  };
  input.addEventListener('change', add);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h('div', {class: 'ext-lib-species'},
    h('datalist', {id: listId}, names.map(n => h('option', {value: n}))),
    values.map(v => h('span', {class: 'ext-lib-chip'}, sprite(v, 'sm'), v,
      h('button', {class: 'ext-lib-chip-x', title: `Remove ${v}`, 'aria-label': `Remove ${v}`,
        onclick: () => onChange(values.filter(x => x !== v))}, '×'))),
    input);
}

/**
 * The library's search, filters and results in `container`.
 * actions: [{label, primary?, run(team, button)}] for each team card.
 */
export function renderLibrary(container, {actions, format}) {
  let data = null;
  let filters = loadFilters();
  let shown = PAGE;
  const controls = h('div', {class: 'ext-lib-controls'});
  const summary = h('p', {class: 'ext-lib-summary'});
  const list = h('div', {class: 'ext-lib-list'});
  const more = h('button', {class: 'ext-lib-btn ext-lib-more', hidden: true, onclick: () => { shown += PAGE; renderList(); }}, 'Show more');
  container.textContent = '';
  container.append(controls, summary, list, more);
  summary.textContent = 'Loading the team library…';

  const update = patch => {
    filters = {...filters, ...patch};
    saveFilters(filters);
    shown = PAGE;
    renderControls();
    renderList();
  };

  function renderControls() {
    const names = Object.keys(dex.species).filter(n => dex.species[n].formats.includes('Doubles')).sort();
    const search = h('input', {class: 'ext-lib-input ext-lib-search', type: 'search', value: filters.q,
      placeholder: 'Search players, events, creators, Pokémon, items…', 'aria-label': 'Search teams'});
    let timer = null;
    search.addEventListener('input', () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        filters = {...filters, q: search.value};
        saveFilters(filters);
        shown = PAGE;
        renderList();
      }, 150);
    });
    controls.textContent = '';
    controls.append(
      search,
      h('div', {class: 'ext-lib-row'},
        speciesPicker('With Pokémon', names, filters.include, include => update({include})),
        speciesPicker('Without Pokémon', names, filters.exclude, exclude => update({exclude}))),
      h('div', {class: 'ext-lib-row'},
        select([['all', 'All sources'], ['tournament', 'Tournaments (Limitless)'], ['pastes', 'Players & creators (VGCPastes)']],
          filters.source, source => update({source}), 'Source'),
        select(PLACINGS, filters.placing, v => update({placing: Number(v)}), 'Placing'),
        select(DAYS, filters.days, v => update({days: Number(v)}), 'Date'),
        select(SIZES, filters.minPlayers, v => update({minPlayers: Number(v)}), 'Event size'),
        select([['current', `Reg ${data?.regulation || ''}`], ...(data?.previous ? [['previous', `Reg ${data.previous} (previous)`]] : []), ['all', 'Both regulations']],
          filters.regulation, regulation => update({regulation}), 'Regulation'),
        select(SORTS, filters.sort, sort => update({sort}), 'Sort'),
        checkbox('Has Team ID', filters.teamId, teamId => update({teamId})),
        checkbox('Real SPs only', filters.realSps, realSps => update({realSps})),
        h('button', {class: 'ext-lib-btn', onclick: () => update({...DEFAULT_FILTERS})}, 'Reset')));
  }

  function card(team) {
    const status = h('span', {class: 'ext-lib-status'});
    const placing = placingLabel(team);
    const linkNames = {limitless: 'Team list', paste: 'PokePaste', source: 'Source', video: 'Video'};
    return h('article', {class: 'ext-lib-card'},
      h('div', {class: 'ext-lib-head'},
        h('div', {class: 'ext-lib-sprites'}, team.sets.map(s => {
          const img = sprite(battleForme(s), 'sm');
          img.title = `${s.species}${s.item ? ` @ ${s.item}` : ''}`;
          return img;
        })),
        h('div', {class: 'ext-lib-title'},
          h('strong', null, team.title || team.player || 'Team'),
          placing && !team.title ? h('span', {class: 'ext-lib-badge'}, placing) : null,
          team.regulation !== data.regulation ? h('span', {class: 'ext-lib-badge ext-lib-old'}, `Reg ${team.regulation}`) : null),
        h('div', {class: 'ext-lib-meta'}, [
          team.title && team.player ? team.player + (team.owner ? ` (${team.owner})` : '') : team.owner,
          team.event && `${team.event.name}${team.event.players ? ` · ${team.event.players} players` : ''}`,
          team.title && placing ? placing : null,
          team.record ? `${team.record[0]}-${team.record[1]}${team.record[2] ? `-${team.record[2]}` : ''}` : null,
          team.date,
          team.source === 'tournament' ? 'Limitless' : 'VGCPastes',
        ].filter(Boolean).join(' · '))),
      h('div', {class: 'ext-lib-extra'},
        team.teamId ? h('span', {class: 'ext-lib-teamid'}, 'Team ID ', h('code', null, team.teamId),
          h('button', {class: 'ext-lib-link', onclick: () => navigator.clipboard?.writeText(team.teamId).then(() => {
            status.textContent = 'Team ID copied.';
          })}, 'Copy')) : null,
        team.spsEstimated ? h('span', {class: 'ext-lib-badge ext-lib-est', title: team.source === 'tournament'
          ? 'The team sheet has no Stat Points: they are estimated from usage data'
          : 'The paste has no Stat Points for some Pokémon: theirs are estimated from usage data (Show sets marks which)'}, 'SP estimate') : null,
        team.spsMissing ? h('span', {class: 'ext-lib-badge ext-lib-old', title: 'No Stat Points for some of these Pokémon (none in the source, and no usage data to estimate them): they are 0'}, 'No SPs for some') : null,
        Object.entries(team.links || {}).map(([k, url]) => h('a', {class: 'ext-lib-link', href: url, target: '_blank', rel: 'noopener'}, linkNames[k] || k))),
      // Built when opened: a page of 30 teams would otherwise make 180 set cards up front.
      (() => {
        const details = h('details', {class: 'ext-lib-sets'}, h('summary', null, 'Show sets'));
        details.addEventListener('toggle', () => {
          if (details.open && details.children.length === 1) details.append(setsView(team));
        });
        return details;
      })(),
      h('div', {class: 'ext-lib-actions'},
        actions.map(a => {
          const button = h('button', {class: 'ext-lib-btn' + (a.primary ? ' ext-lib-primary' : ''), onclick: () => {
            try {
              const message = a.run(team, button);
              if (message) status.textContent = '';
              if (message) status.append(...[].concat(message));
            } catch (err) {
              status.textContent = err.message;
            }
          }}, a.label);
          return button;
        }),
        h('button', {class: 'ext-lib-btn', onclick: () => navigator.clipboard?.writeText(exportTeam({slots: team.sets})).then(() => {
          status.textContent = 'Copied as Showdown text.';
        })}, 'Copy as text'),
        status));
  }

  function renderList() {
    const teams = filterTeams(data, filters);
    list.textContent = '';
    list.append(...teams.slice(0, shown).map(card));
    more.hidden = teams.length <= shown;
    summary.textContent = '';
    summary.append(`${teams.length} of ${data.teams.length} teams`,
      format === 'Singles' ? ' · The team library is VGC (doubles) only: no public source has whole BSS teams.' : '',
      ' · From ', h('a', {href: data.sources.limitless?.url || 'https://play.limitlesstcg.com/', target: '_blank', rel: 'noopener'}, 'Limitless'),
      ' tournaments and the ', h('a', {href: data.sources.vgcpastes?.url || '#', target: '_blank', rel: 'noopener'}, 'VGCPastes Repository'),
      ` · updated ${data.generatedAt.slice(0, 10)}`);
  }

  loadLibrary().then(d => {
    data = d;
    renderControls();
    renderList();
  }).catch(err => {
    summary.textContent = err.message;
  });
}
