// Turns upstream's built site into Champions Calc, without editing any upstream source file.
// Every structural replacement uses mustReplace(), so if upstream reshapes its HTML the daily build
// fails (and the old site stays live) instead of silently shipping a broken page.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT, mustReplace} from './lib.mjs';

const WEB = path.join(ROOT, 'web');

// Upstream pages we don't serve: other generations and modes.
const DROP_FILES = ['honkalculate.html', 'randoms.html', 'oms.html', 'shared.template.html'];

// Our scripts, loaded in this order after all of upstream's scripts.
export const SCRIPTS = ['ext.js', 'sets.js', 'sp.js'];

const HEADER = `<header class="ext-header">
    <a class="ext-brand" href="./index.html">Champions Calc</a>
    <nav class="ext-nav">
        <a href="./index.html" class="ext-nav-active">Calculator</a>
    </nav>
    <span id="ext-format" class="ext-format" role="radiogroup" aria-label="Battle format"></span>
    <span id="ext-status" class="ext-status"></span>
</header>`;

function hashOf(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
}

function transformCalcPage(html, status) {
  const tag = file => `./ext/${file}?${hashOf(path.join(WEB, file))}`;
  // Upstream's Google Analytics tag would report our visits to Smogon's analytics account.
  html = mustReplace(
    html,
    /\s*<!-- Global site tag \(gtag\.js\)[\s\S]*?<\/script>\s*<script>[\s\S]*?window\.onerror[\s\S]*?<\/script>/,
    '',
    'remove analytics'
  );
  html = mustReplace(html, /<title>[\s\S]*?<\/title>/, '<title>Champions Calc</title>', 'title');
  html = mustReplace(html, /<header>[\s\S]*?<\/header>/, HEADER, 'header');
  html = mustReplace(
    html,
    /<\/head>/,
    `    <link type="text/css" rel="stylesheet" href="${tag('ext.css')}" />\n</head>`,
    'inject css'
  );
  const scripts = [
    `<script type="text/javascript">window.EXT_STATUS = ${JSON.stringify(status)};</script>`,
    ...SCRIPTS.map(file => `<script type="text/javascript" src="${tag(file)}"></script>`),
  ].join('\n');
  html = mustReplace(html, /<\/body>/, `${scripts}\n</body>`, 'inject js');
  return html;
}

export function transformSite(site, status) {
  fs.cpSync(WEB, path.join(site, 'ext'), {recursive: true});

  const champions = fs.readFileSync(path.join(site, 'champions.html'), 'utf8');
  const page = transformCalcPage(champions, status);
  // index.html is the Champions calc; champions.html stays too because upstream code links to it.
  fs.writeFileSync(path.join(site, 'index.html'), page);
  fs.writeFileSync(path.join(site, 'champions.html'), page);

  for (const file of DROP_FILES) fs.rmSync(path.join(site, file), {force: true});
  console.log('Applied Champions Calc extensions to', path.relative(ROOT, site));
}
