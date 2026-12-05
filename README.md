# Champions Calc

Pokémon Champions damage calculator + team builder, built on top of
[smogon/damage-calc](https://github.com/smogon/damage-calc) (MIT).

Live site: https://asayayaya.github.io/champions-calc/

## How it works

This repo does **not** contain a copy of the Smogon calc. Every build fetches the latest
`smogon/damage-calc` master into `upstream/`, builds it with its own build script, then applies our
extensions on top:

- `tools/transform.mjs`: turns upstream's Champions page into our site (header, Champions-only, no analytics).
- `web/`: our own CSS/JS, served at `site/ext/`.
- `state/regulation.json`: the current regulation and the day it was first seen on Pokémon Showdown.

Because nothing upstream is edited, upstream changes can never conflict with ours. If upstream reshapes
its HTML so a transform no longer matches, the build fails loudly instead of shipping a broken page.

## Daily automation (`.github/workflows/daily.yml`)

1. Detect the newest Champions regulation on Pokémon Showdown.
2. Rebuild from the latest smogon/damage-calc and run its engine tests.
3. Sanity-check the result (page wiring, engine data, sample damage calc, no big drop vs. the live site).
4. Deploy to GitHub Pages. On any failure the previous version stays live and GitHub emails you.
5. If a new regulation is live but the calc engine hasn't changed since, the run fails on purpose
   (email) and the site shows a yellow warning banner.

## Local commands

```
npm run build        # fetch latest upstream, install, build into site/
npm run build:quick  # rebuild without fetching or reinstalling
npm run check        # sanity checks on site/
npm run serve        # preview site/ at http://localhost:8080
```

See [SPEC.md](SPEC.md) for the product decisions.
