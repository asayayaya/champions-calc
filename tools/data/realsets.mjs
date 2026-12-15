// Real Doubles sets from tournament open team sheets (Limitless, play.limitlesstcg.com public API).
//
// Rules (SPEC.md):
//   - tournaments of the current regulation with at least 32 players in the last 30 days;
//     every player's team counts, not just the top cut
//   - same item + ability + 4 moves (any order) = the same set; nature = its most common one
//   - up to 3 sets per Pokémon (each used by at least 2 teams)
//   - team sheets have no Stat Points: the most common in-game ranked spread that suits the set's
//     nature (raises a stat the spread invests in), else the most common Smogon ladder spread with
//     the same nature, is used, marked as an estimate
//   - until the current regulation has 100 teams, the previous regulation's sets are used (labelled)
//
// Limitless doesn't tag every tournament with its regulation (many current ones say "CUSTOM"), so a
// tournament counts as the current regulation if its format says so, or its name says so, or (when
// neither says anything) at least 10% of its teams use something only legal since this regulation.

import {fetchSmogon, parseSpread} from './usage.mjs';
import {natureFits} from './battledata.mjs';
import {MIN_PLAYERS, MIN_TEAMS_FOR_CURRENT, WINDOW_DAYS, makeResolver, normalize} from './limitless.mjs';

const MIN_SET_TEAMS = 2;
const SETS_PER_POKEMON = 3;

function aggregate(teams, resolve, ourDex) {
  const byForme = {};
  for (const team of teams) {
    for (const mon of team) {
      const n = normalize(mon, resolve, ourDex);
      if (!n) continue;
      const entry = byForme[n.forme] ||= {count: 0, sets: {}};
      entry.count++;
      const key = [n.item, n.ability, [...n.moves].sort().join('/')].join('|');
      const set = entry.sets[key] ||= {count: 0, natures: {}, item: n.item, ability: n.ability, moves: n.moves};
      set.count++;
      if (n.nature) set.natures[n.nature] = (set.natures[n.nature] || 0) + 1;
    }
  }
  return byForme;
}

/** 'atk' / 'spa' when a set only has physical / only special attacks, else null. */
export function attackSide(moves, ourDex) {
  const cats = new Set(moves.map(m => ourDex.moves[m]?.category).filter(c => c && c !== 'Status'));
  return cats.size === 1 ? (cats.has('Physical') ? 'atk' : 'spa') : null;
}

/**
 * SPs for a set from its nature: the most common in-game spread that suits it (points in the stat
 * the nature raises, none in the one it lowers, and the set's attacking stat over the other one),
 * else the most common Smogon spread with that exact nature (this regulation's ladder, then last
 * regulation's). In-game lists are per species, so a Mega forme reads its species' list.
 */
export function estimateSpread(forme, nature, moves, smogonSources, inGame, ourDex, natures) {
  const lists = inGame?.pokemon[forme] || inGame?.pokemon[ourDex.formes[forme]?.base];
  const n = natures[nature];
  const side = attackSide(moves, ourDex);
  const other = side === 'atk' ? 'spa' : 'atk';
  if (lists && n) {
    const match = lists.spreadData.find(({sps}) => natureFits(n, sps) && (!side || sps[side] >= sps[other]));
    if (match) return {sps: match.sps, from: inGame.regulation, source: 'in-game'};
  }
  for (const source of smogonSources) {
    const rows = source.data?.pokemon?.[forme]?.spreads;
    if (!rows) continue;
    const match = rows.map(([s]) => parseSpread(s)).find(p => p && p.nature === nature);
    if (match) return {sps: match.sps, from: source.regulation, source: 'smogon'};
  }
  return null;
}

/**
 * (forme, nature, moves) => {sps, from, source} | null. In-game spreads (this regulation's) only for
 * this regulation's sets (current: true); Smogon's (this regulation's ladder, then last one's) for all.
 */
export async function spreadEstimator({sim, ourDex, info, battleData, current}) {
  const dex = sim.Dex.mod('champions');
  const smogonSources = [
    {regulation: info.regulation, data: await fetchSmogon(info.formats.Doubles, dex)},
    info.previous ? {regulation: info.previous, data: await fetchSmogon(info.previousFormats.Doubles, dex)} : null,
  ].filter(Boolean);
  const inGame = current && battleData?.formats.Doubles
    ? {pokemon: battleData.formats.Doubles.pokemon, regulation: info.regulation} : null;
  const natures = Object.fromEntries(dex.natures.all().map(n => [n.name, n]));
  return (forme, nature, moves) => estimateSpread(forme, nature, moves, smogonSources, inGame, ourDex, natures);
}

/** tournaments: collectTournaments() from limitless.mjs. */
export async function buildRealSets({sim, ourDex, info, battleData = null, tournaments}) {
  const resolve = makeResolver(ourDex);
  const bucket = list => ({
    tournaments: list.map(x => ({id: x.tournament.id, name: x.tournament.name, date: x.tournament.date, players: x.tournament.players})),
    teams: list.flatMap(x => x.rows.map(r => r.decklist)),
  });
  const buckets = {current: bucket(tournaments.current), previous: bucket(tournaments.previous)};

  const usePrevious = buckets.current.teams.length < MIN_TEAMS_FOR_CURRENT && buckets.previous.teams.length > 0;
  const chosen = usePrevious ? buckets.previous : buckets.current;
  const regulation = usePrevious ? info.previous : info.regulation;

  const estimateFor = await spreadEstimator({sim, ourDex, info, battleData, current: !usePrevious});
  const byForme = aggregate(chosen.teams, resolve, ourDex);
  const pokemon = {};
  for (const [forme, entry] of Object.entries(byForme)) {
    const sets = Object.values(entry.sets)
      .filter(s => s.count >= MIN_SET_TEAMS)
      .sort((a, b) => b.count - a.count)
      .slice(0, SETS_PER_POKEMON)
      .map((s, i) => {
        const nature = Object.entries(s.natures).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
        const spread = nature ? estimateFor(forme, nature, s.moves) : null;
        const set = {species: forme, item: s.item, ability: s.ability, moves: s.moves, nature: nature || 'Hardy'};
        if (spread) set.sps = spread.sps;
        return {rank: i + 1, teams: s.count, share: Math.round((s.count / entry.count) * 1000) / 10,
          regulation, spreadFrom: spread ? spread.from : null, spreadSource: spread ? spread.source : null, set};
      });
    if (sets.length) pokemon[forme] = sets;
  }
  const result = {
    regulation,
    usingPrevious: usePrevious,
    tournaments: chosen.tournaments.length,
    teams: chosen.teams.length,
    tournamentList: chosen.tournaments,
    currentTeams: buckets.current.teams.length,
    windowDays: WINDOW_DAYS,
    minPlayers: MIN_PLAYERS,
    pokemon,
  };
  console.log(`Doubles real sets: ${Object.keys(pokemon).length} Pokémon from ${result.teams} teams in ` +
    `${result.tournaments} Reg ${regulation} tournaments (current regulation so far: ${result.currentTeams} teams)`);
  return result;
}
