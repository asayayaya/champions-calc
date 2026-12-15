// Teams: the team library (VGC teams from Limitless tournaments and the VGCPastes Repository), with
// search and filters; each team goes into the Team Builder or becomes the calc's opponent in one click.

import {loadData} from '../tb/data.js';
import {applyTheme, h} from '../tb/dom.js';
import {addToTeamBuilder, renderLibrary, teamName} from '../tb/library.js';
import {setOpponent} from '../tb/store.js';

const root = document.getElementById('app');
const SELECTED_KEY = 'ext.tb.selected';

function render() {
  root.textContent = '';
  const body = h('div', {class: 'ext-lib'});
  root.append(
    h('div', {class: 'tb-col-head'}, h('h2', null, 'Teams')),
    h('div', null,
      h('p', {class: 'tb-small tb-muted ext-lib-intro'},
        'Whole teams from tournaments (every player’s team sheet on Limitless) and from top players and content ' +
        'creators (the VGCPastes Repository), updated daily. Add one to the Team Builder, or make it the calculator’s opponent.')),
    body);
  renderLibrary(body, {
    format: window.Ext.getFormat(),
    actions: [
      {label: 'Add to Team Builder', primary: true, run: team => {
        const id = addToTeamBuilder(team);
        return ['Added to the Team Builder. ', h('a', {href: './teambuilder.html', onclick: () => {
          localStorage.setItem(SELECTED_KEY, id);
        }}, 'Open it')];
      }},
      {label: 'Use as opponent', run: team => {
        setOpponent(teamName(team).slice(0, 80), structuredClone(team.sets));
        // The library is VGC: open the calculator in Doubles.
        if (window.Ext.getFormat() !== 'Doubles') window.Ext.setFormat('Doubles');
        location.href = './index.html';
        return 'Opening the calculator…';
      }},
    ],
  });
}

applyTheme();
loadData().then(() => {
  render();
  window.Ext.onFormatChange(() => render());
}).catch(err => {
  root.textContent = `Could not load data: ${err.message}`;
});
