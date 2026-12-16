# Champions Calc

A damage calculator and team builder for **Pokémon Champions**, covering the current regulation in
both formats: VGC (doubles) and BSS (singles). It is built on top of
[smogon/damage-calc](https://github.com/smogon/damage-calc) and updates itself every day.

**Live site: https://asayayaya.github.io/champions-calc/**

## What's on the site

### Calculator
- Smogon's damage engine in Champions mode: level 50 and Stat Points (SPs) instead of EVs, with up
  to 66 in total and 32 per stat. SP presets include your own saved presets.
- The set list holds this regulation's **usage sets**:
  - **Usage Composite:** the most common item, ability, moves, nature and spread.
  - **Tournament sets:** VGC only.

  Each set is labelled with where it came from.
- **Your team** (left) and **Opponent** (right) strips sit beside the two Pokémon:
  - One click loads a slot, and a Mega holding its stone loads as its Mega forme.
  - *Save to team* writes your changes back.
  - The opponent's team can come from a PokePaste link or Showdown text, from the usage list, or
    from a **team preview screenshot**. The screenshot import recognises each Pokémon from its
    type icons, its gender and its picture.
- A VGC / BSS switch at the top applies to every page.

### Team Builder
- Teams are stored in your browser, with backup to and restore from a JSON file.
- **Import:**
  - a PokePaste link or Showdown text;
  - **in-game screenshots** of the team screen, in any of the game's 9 languages. The text is read
    in your browser (Tesseract.js) and matched against official names. Natures are worked out from
    the stat numbers.
- **Export:**
  - copy as text;
  - a PokePaste link.
- **Legality:** only legal choices for the current regulation are offered. Species Clause, Item
  Clause and SP limit problems are flagged.
- **Usage panel:**
  - tournament sets and Usage Composite sets for the selected Pokémon;
  - *Apply* (whole set or chosen parts) with Undo;
  - the most used Pokémon for an empty slot.

### Teams
A searchable library of whole VGC teams collected daily: every player's team sheet from Limitless
tournaments, and top-player and content-creator teams from the VGCPastes Repository (with real SPs and
in-game Team IDs).
- **Search** players, events, creators, Pokémon and items.
- **Filter** by Pokémon to include or exclude, source, placing, date, event size, Team ID, real SPs
  and regulation. **Sort** by best placing, newest or biggest event.
- **One click** to add a team to the Team Builder, or to make it the calculator's opponent (also
  from the calc's "Find team" button).

VGC only: no public source has whole BSS teams.

### Patch notes
What each regulation added and changed, newest first, from the launch regulation on:
- new Pokémon, Mega Evolutions, items, moves and abilities;
- balance changes to moves (power, accuracy, PP as the game shows it, effect chances and more),
  abilities and items, with the description before and after;
- moves added to or removed from Pokémon's movepools, grouped by move;
- anything no longer allowed.

A search finds a Pokémon, move, ability or item across every regulation. Each regulation links to
Serebii's page and patch notes. Worked out daily from Pokémon Showdown's data (see below), so a new
regulation gets its notes on its own.

### Speed Tiers
Your team's Speed among the most used Pokémon, built from their real Speed spreads. Options:
- Trick Room;
- Tailwind;
- stat stages;
- paralysis;
- Choice Scarf;
- weather and terrain abilities.

### Matchups
A threat matrix of your six Pokémon against the top opponents:
- Damage is calculated both ways with the calc's engine.
- Each cell shows KO chances and who moves first.
- Click a cell to open it in the calculator.

### Header
- Shows the regulation, when the calc engine was last updated and when the site was last checked.
- If a new regulation has started but the engine hasn't been updated since, a warning banner
  appears.

All dialogs close when you click outside them. There is no analytics, and screenshots never leave
your computer.

## Data sources

| Source | Used for |
|---|---|
| [Pokémon Showdown](https://github.com/smogon/pokemon-showdown) | What is legal (species, moves per species, items, abilities) and their descriptions; detecting a new regulation; the patch notes (its data for each regulation) |
| [Serebii](https://www.serebii.net/pokemonchampions/) | Regulation dates and game versions for the patch notes (checked by hand, linked from each regulation) |
| [Pikalytics](https://www.pikalytics.com/) | Daily VGC usage %, moves, items, abilities |
| [Smogon usage stats](https://www.smogon.com/stats/) | Monthly ladder stats with nature + SP spreads (published after each month ends) |
| [Pokémon Champions Battle Data](https://championsbattledata.com/) | The game's own ranked battle data, VGC and BSS, from a regulation's first day: moves, items, abilities, natures, SP spreads and ranking |
| [Limitless](https://play.limitlesstcg.com/) | Open team sheets of VGC tournaments (32+ players, last 30 days): tournament sets and the team library |
| [VGCPastes Repository](https://docs.google.com/spreadsheets/d/1axlwmzPA49rYkqXh7zHvAtSP-TKbM0ijGYBPRflLSWw/edit) + [PokePaste](https://pokepast.es/) | Top-player and content-creator teams with real SPs and Team IDs (team library) |
| [PokéAPI](https://pokeapi.co/) | Official names in 9 languages (screenshot import); Pokémon HOME renders (team preview recognition) |
| [Tesseract.js](https://github.com/naptha/tesseract.js) | Text recognition in the browser (loaded from jsDelivr on first use) |

Battle data provided by Pokémon Champions Battle Data (https://championsbattledata.com/), as its
terms require; the site shows this credit in its header.

**How sources combine for a Usage Composite set:**
- **Moves, items and abilities:** Pikalytics, then Smogon, then in-game data.
- **Nature and SPs:** in-game data first, then this regulation's Smogon stats, then last
  regulation's.
- **Pokémon with no current data yet:** they keep last regulation's set, labelled as such.

The in-game data has a ranking instead of a usage %, so those Pokémon show as "#N in-game".
[SPEC.md](SPEC.md) has every rule. It is written in Chinese and also lists the sources that were
checked and rejected.

## How it works

This repo does **not** contain a copy of the Smogon calc. Every build fetches the latest
`smogon/damage-calc` into `upstream/`, builds it with its own build script, and then applies our
extensions on top:

- **`tools/transform.mjs`** turns upstream's Champions page into our site:
  - Champions only, with our header and no analytics.
  - Builds the Team Builder and the tool pages from `pages/`.
  - Adds a content hash to every one of our script URLs, including the imports between our
    modules, so a browser never mixes old and new files.

  Every edit to upstream's HTML must match exactly. If upstream changes its layout, the build fails
  loudly instead of shipping a broken page.
- **`web/`** is our own CSS and JS (plain ES modules, no build step), served at `site/ext/`.
- **`state/regulation.json`** holds the current regulation and the day it was first seen on Showdown.
- **`state/regulations/`** keeps a snapshot of each past regulation for the patch notes, plus
  `info.json` (dates, game versions and links, checked by hand).

Nothing upstream is edited, so upstream changes never conflict with ours.

### Data pipeline (`tools/data/`, `npm run data`)

| File | Writes | What it does |
|---|---|---|
| `showdown.mjs`, `legality.mjs` | `dex.json` | Fetches Pokémon Showdown into `showdown/`. Its own validator decides what is legal, Mega formes are mapped from the stones, and genders are recorded. |
| `usage.mjs` | `usage.json` | Usage Composite sets per format, merged from Pikalytics, Smogon and in-game data. |
| `battledata.mjs` | (used by usage/realsets) | The in-game data: picks the right season, falls back to the GitHub mirror, pairs natures with spreads, keeps a 3-day cache. |
| `realsets.mjs` | `usage.json` → `formats.Doubles.real` | Tournament sets from Limitless team sheets. SPs are estimated from in-game or ladder spreads that suit each set. |
| `limitless.mjs` | (used by realsets/teams) | Limitless tournaments of this regulation and their standings (player, placing, record, team sheet), cached once finished. |
| `teams.mjs` | `teams.json` | The team library: Limitless teams (SPs estimated) and VGCPastes teams (PokePastes cached forever), deduplicated. |
| `patchnotes.mjs` | `patch-notes.json` | Each regulation compared with the one before: snapshots of what was legal and how it worked (species, Megas, items, moves, abilities), kept in `state/regulations/` once a regulation ends. |
| `names.mjs` | `names/<lang>.json` | Official names in 9 languages for the screenshot import. |
| `sprites.mjs` | `sprites.json` | A small shape and colour descriptor of each legal Pokémon's HOME render, for the team preview import. |
| `update.mjs` | | Runs all of the above. The optional sources (Pikalytics, in-game data, Limitless, names, pictures) can fail without failing the update. |

Output goes to `data-cache/` (git-ignored). The build copies it to `site/ext/data/` and also writes
`usage-sets.js` in the calc's own set format.

## Daily automation (`.github/workflows/daily.yml`)

**When it runs:** every day at 03:30 UTC (regulations change on Wednesdays at 02:00 UTC), on every
push to `main`, and manually from the Actions tab.

1. Detect the newest Champions regulation on Pokémon Showdown, and commit `state/regulation.json` if
   it changed.
2. Restore the cache: tournament standings, PokePastes, the team library, names, picture
   descriptors, the last in-game data and the day's regulation snapshot.
   Only new things get downloaded.
3. Regenerate the data. On the day a regulation changes, the one that ended is kept in
   `state/regulations/` (from the cached snapshot of the day before) and committed.
4. Rebuild from the latest smogon/damage-calc and run its engine tests.
5. Sanity-check the result:
   - page wiring;
   - engine data and a sample damage calc;
   - every usage and tournament set is legal and within SP limits;
   - no sudden drop in usage sets compared with the live site.
6. Deploy to GitHub Pages, retrying once if the deploy fails.
7. If a new regulation is live but the calc engine hasn't changed since, the run fails on purpose. GitHub then sends an email, and the site shows the warning banner.

If any step fails, nothing is deployed, the previous version stays live and GitHub emails the repo
owner.

## Repository layout

```
.github/workflows/daily.yml   daily update & deploy
pages/                        HTML templates: teambuilder.html, tool.html (Speed Tiers, Matchups, Teams, Patch notes)
state/regulation.json         current regulation
state/regulations/            past regulations' snapshots and their dates (patch notes)
tools/                        build, transform, sanity checks, local server, regulation check,
                              regulation-snapshot.mjs (a past regulation from Showdown's history)
tools/data/                   data pipeline (see above)
web/                          our CSS/JS, served at site/ext/
  ext.js, sets.js, sp.js        calc page: header, set labels, SP presets
  calc-teams.js                 calc page: your team / opponent strips and dialogs
  tb/                           Team Builder (data, legality, store, text import/export, UI)
  tb/shot/                      screenshot reading: team screen (layout, ocr, read, ui), team preview (preview)
  tb/library.js                 team library search, filters and cards (Teams page + calc dialog)
  pages/                        Speed Tiers, Matchups, Teams and Patch notes
SPEC.md                       product decisions and data rules (Chinese)
```

Git-ignored: `upstream/` (smogon/damage-calc checkout), `showdown/` (Pokémon Showdown checkout),
`showdown-history/` (older Showdown versions, for past regulations), `data-cache/` (generated data
and caches), `site/` (the built site).

## Local development

Needs Node 22 or newer and git.

```
npm run data                  # fetch Showdown + all data sources, regenerate data-cache/
npm run data -- --offline     # same, reusing the Showdown checkout and the cached in-game data
npm run build                 # fetch latest upstream, install it, build site/ (add -- --test for its engine tests)
npm run build:quick           # rebuild site/ without fetching or reinstalling upstream
npm run check                 # sanity checks on site/
npm run serve                 # preview site/ at http://localhost:8080
```

A first build needs `npm run data` and then `npm run build`. After that, `npm run build:quick` and
`npm run check` are enough for changes under `web/`, `pages/` or `tools/transform.mjs`.

## Credits

- Damage engine and calculator UI: [smogon/damage-calc](https://github.com/smogon/damage-calc) (MIT).
- Legality data and sprites: [Pokémon Showdown](https://pokemonshowdown.com/).
- Data from the sources listed above.

Pokémon and Pokémon Champions are trademarks of Nintendo, Creatures Inc., GAME FREAK inc. and The Pokémon
Company. This is an unofficial fan project, not affiliated with or endorsed by them.
