# Champions Calc

Pokémon Champions damage calculator + team builder, built on top of
[smogon/damage-calc](https://github.com/smogon/damage-calc) (MIT).

Live site: https://asayayaya.github.io/champions-calc/

## How it works

This repo does **not** contain a copy of the Smogon calc. Every build fetches the latest
`smogon/damage-calc` master into `upstream/`, builds it with its own build script, then applies our
extensions on top:

- `tools/transform.mjs`: turns upstream's Champions page into our site (header, Champions-only, no analytics)
  and builds the team builder page from `pages/teambuilder.html` and the tool pages (Speed Tiers, Matchups)
  from `pages/tool.html`. Matchups gets the same engine script tags as the calc page.
- `web/`: our own CSS/JS, served at `site/ext/`. `web/tb/` is the team builder and `web/pages/` the tool
  pages (plain ES modules, no build step).
- `state/regulation.json`: the current regulation and the day it was first seen on Pokémon Showdown.

## Data (`tools/data/`, `npm run data`)

- **Legality** (`dex.json`): Pokémon Showdown master is fetched into `showdown/` and its own team validator
  decides which species, moves (per species), items and abilities are legal in the current VGC and BSS formats.
- **Usage Composite sets** (`usage.json`): per format, the most common item, ability, 4 moves and
  nature + SP spread. Pikalytics (daily) for items/abilities/moves where available; Smogon monthly ladder
  stats (1630+, or 1500+ when thin) for spreads and anything Pikalytics lacks. Pokémon with no data yet in
  the current regulation keep the previous regulation's set, labelled as such.
- **Tournament sets** (Doubles, `usage.json` → `formats.Doubles.real`): real sets from open team sheets of
  32+ player tournaments in the last 30 days (Limitless public API), up to 3 per Pokémon, with SPs estimated
  from the ladder. Finished tournaments' sheets are cached in `data-cache/limitless/` (and in GitHub Actions).
- Output goes to `data-cache/`; the build copies it to `site/ext/data/` and also writes `usage-sets.js` in the
  calc's own set format.

Because nothing upstream is edited, upstream changes can never conflict with ours. If upstream reshapes
its HTML so a transform no longer matches, the build fails loudly instead of shipping a broken page.

## Daily automation (`.github/workflows/daily.yml`)

1. Detect the newest Champions regulation on Pokémon Showdown.
2. Regenerate the data (legality + usage sets).
3. Rebuild from the latest smogon/damage-calc and run its engine tests.
4. Sanity-check the result (page wiring, engine data, sample damage calc, legal usage sets, no big drop
   vs. the live site).
5. Deploy to GitHub Pages. On any failure the previous version stays live and GitHub emails you.
6. If a new regulation is live but the calc engine hasn't changed since, the run fails on purpose
   (email) and the site shows a yellow warning banner.

## Local commands

```
npm run data         # fetch Showdown + usage stats, regenerate data-cache/
npm run build        # fetch latest upstream, install, build into site/
npm run build:quick  # rebuild without fetching or reinstalling
npm run check        # sanity checks on site/
npm run serve        # preview site/ at http://localhost:8080
```

See [SPEC.md](SPEC.md) for the product decisions.
