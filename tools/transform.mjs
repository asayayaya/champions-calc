// Turns upstream's built site into Champions Calc, without editing any upstream source file.
// Every structural replacement uses mustReplace(), so if upstream reshapes its HTML the daily build
// fails (and the old site stays live) instead of silently shipping a broken page.

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {ROOT, mustReplace} from './lib.mjs';
import {writeSiteData} from './site-data.mjs';

const WEB = path.join(ROOT, 'web');

// Upstream pages we don't serve: other generations and modes.
const DROP_FILES = ['honkalculate.html', 'randoms.html', 'oms.html', 'shared.template.html'];

// Our scripts (paths under site/ext/), loaded in this order after all of upstream's scripts.
export const SCRIPTS = ['data/usage-sets.js', 'ext.js', 'sets.js', 'sp.js'];
// ES modules for the calc page (run after the classic scripts, before the page's ready handlers).
export const MODULES = ['calc-teams.js'];

const PAGES = [
  {href: './index.html', label: 'Calculator'},
  {href: './teambuilder.html', label: 'Team Builder'},
  {href: './speed.html', label: 'Speed Tiers'},
  {href: './matchups.html', label: 'Matchups'},
  {href: './teams.html', label: 'Teams'},
  {href: './patch-notes.html', label: 'Patch notes'},
];

// Our tool pages (pages/tool.html): title, ES module, and whether they run the damage engine.
// (Teams: the team library. Patch notes: what each regulation added and changed.)
export const TOOL_PAGES = [
  {file: 'speed.html', title: 'Speed Tiers', module: 'pages/speed.js', engine: false},
  {file: 'matchups.html', title: 'Matchups', module: 'pages/matchups.js', engine: true},
  {file: 'teams.html', title: 'Teams', module: 'pages/teams.js', engine: false},
  {file: 'patch-notes.html', title: 'Patch notes', module: 'pages/patch-notes.js', engine: false},
];

function header(active) {
  const links = PAGES.map(p =>
    `<a href="${p.href}"${p.href === active ? ' class="ext-nav-active"' : ''}>${p.label}</a>`).join('\n        ');
  return `<header class="ext-header">
    <a class="ext-brand" href="./index.html">Champions Calc</a>
    <nav class="ext-nav">
        ${links}
    </nav>
    <span id="ext-format" class="ext-format" role="radiogroup" aria-label="Battle format"></span>
    <span id="ext-status" class="ext-status"></span>
</header>`;
}

// Same rule as upstream's own head script (localStorage "darkTheme": 'true' | 'false' | '' = follow
// the system), so our theme matches the calc's from the first paint.
const THEME_SCRIPT = `<script>(function () { var p = localStorage.getItem('darkTheme');
    var dark = p === 'true' || (p !== 'false' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('ext-dark', dark); })();</script>`;

function statusScript(status) {
  return `<script type="text/javascript">window.EXT_STATUS = ${JSON.stringify(status)};</script>`;
}

function hashOf(file) {
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex').slice(0, 8);
}

// Relative module imports: `from './x.js'`, `import './x.js'`, `import('./x.js')`.
const IMPORT = /(\bfrom\s*|\bimport\s*\(?\s*)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g;

/**
 * Pages load our entry modules with a content hash (?abcd1234) so a new release is never mixed with
 * an old cached copy. Their imports need the same, or a browser can run a new main.js against an
 * old cached dom.js. Each import gets the hash of the imported file *after* its own imports were
 * rewritten, so a change anywhere changes the URL of everything that depends on it.
 */
function versionModuleImports(dir) {
  const hashes = new Map();
  const visiting = new Set();
  const finalHash = file => {
    if (hashes.has(file)) return hashes.get(file);
    if (visiting.has(file)) throw new Error(`import cycle through ${path.relative(dir, file)}`);
    visiting.add(file);
    const text = fs.readFileSync(file, 'utf8').replace(IMPORT, (match, before, quote, spec) => {
      const target = path.resolve(path.dirname(file), spec);
      if (!fs.existsSync(target)) throw new Error(`${path.relative(dir, file)} imports missing ${spec}`);
      return `${before}${quote}${spec}?${finalHash(target)}${quote}`;
    });
    fs.writeFileSync(file, text);
    visiting.delete(file);
    const hash = crypto.createHash('md5').update(text).digest('hex').slice(0, 8);
    hashes.set(file, hash);
    return hash;
  };
  const walk = d => fs.readdirSync(d, {withFileTypes: true}).flatMap(e =>
    e.isDirectory() ? walk(path.join(d, e.name)) : e.name.endsWith('.js') ? [path.join(d, e.name)] : []);
  for (const file of walk(dir)) finalHash(file);
}

function transformCalcPage(html, status, site) {
  const tag = file => `./ext/${file}?${hashOf(path.join(site, 'ext', file))}`;
  // Upstream's Google Analytics tag would report our visits to Smogon's analytics account.
  html = mustReplace(
    html,
    /\s*<!-- Global site tag \(gtag\.js\)[\s\S]*?<\/script>\s*<script>[\s\S]*?window\.onerror[\s\S]*?<\/script>/,
    '',
    'remove analytics'
  );
  html = mustReplace(html, /<title>[\s\S]*?<\/title>/, '<title>Champions Calc</title>', 'title');
  html = mustReplace(html, /<header>[\s\S]*?<\/header>/, header('./index.html'), 'header');
  html = mustReplace(
    html,
    /<\/head>/,
    `    <link type="text/css" rel="stylesheet" href="${tag('ext.css')}" />\n` +
    `    <link type="text/css" rel="stylesheet" href="${tag('theme.css')}" />\n    ${THEME_SCRIPT}\n</head>`,
    'inject css'
  );
  const scripts = [
    statusScript(status),
    ...SCRIPTS.map(file => `<script type="text/javascript" src="${tag(file)}"></script>`),
    ...MODULES.map(file => `<script type="module" src="${tag(file)}"></script>`),
  ].join('\n');
  html = mustReplace(html, /<\/body>/, `${scripts}\n</body>`, 'inject js');
  return html;
}

// Our own page (pages/teambuilder.html), so plain placeholders are enough.
function teamBuilderPage(status, site) {
  const tag = file => `./ext/${file}?${hashOf(path.join(site, 'ext', file))}`;
  const template = fs.readFileSync(path.join(ROOT, 'pages', 'teambuilder.html'), 'utf8');
  return template
    .replace('{{STYLES}}', [
      `<link type="text/css" rel="stylesheet" href="${tag('ext.css')}" />`,
      `<link type="text/css" rel="stylesheet" href="${tag('tb/tb.css')}" />`,
      THEME_SCRIPT,
    ].join('\n    '))
    .replace('{{HEADER}}', header('./teambuilder.html'))
    .replace('{{SCRIPTS}}', [
      statusScript(status),
      `<script type="text/javascript" src="${tag('ext.js')}"></script>`,
      `<script type="module" src="${tag('tb/main.js')}"></script>`,
    ].join('\n'));
}

// The damage engine's script tags (and the tiny CommonJS shim before them) from upstream's page, so tool
// pages run exactly the engine the calc runs.
function engineScripts(html) {
  const shim = html.match(/<script type="text\/javascript">\s*this\.__createBinding[\s\S]*?<\/script>/);
  const tags = html.match(/<script type="text\/javascript" src="\.\/calc\/[^"]+"><\/script>/g);
  if (!shim || !tags || !tags.some(t => t.includes('/calc/index.js'))) {
    throw new Error('transform: could not find the calc engine scripts in champions.html (upstream changed?)');
  }
  return [shim[0], ...tags].join('\n');
}

function toolPage(page, status, site, engine) {
  const tag = file => `./ext/${file}?${hashOf(path.join(site, 'ext', file))}`;
  const template = fs.readFileSync(path.join(ROOT, 'pages', 'tool.html'), 'utf8');
  return template
    .replace('{{TITLE}}', page.title)
    .replace('{{STYLES}}', [
      `<link type="text/css" rel="stylesheet" href="${tag('ext.css')}" />`,
      `<link type="text/css" rel="stylesheet" href="${tag('tb/tb.css')}" />`,
      `<link type="text/css" rel="stylesheet" href="${tag('pages/pages.css')}" />`,
      THEME_SCRIPT,
    ].join('\n    '))
    .replace('{{HEADER}}', header('./' + page.file))
    .replace('{{ENGINE}}', page.engine ? engine : '')
    .replace('{{SCRIPTS}}', [
      statusScript(status),
      `<script type="text/javascript" src="${tag('ext.js')}"></script>`,
      `<script type="module" src="${tag(page.module)}"></script>`,
    ].join('\n'));
}

export function transformSite(site, status) {
  fs.cpSync(WEB, path.join(site, 'ext'), {recursive: true});
  versionModuleImports(path.join(site, 'ext'));
  const {usage, dexGeneratedAt} = writeSiteData(site);
  status.data = {
    usageGeneratedAt: usage.generatedAt,
    dexGeneratedAt,
    sources: Object.fromEntries(Object.entries(usage.formats).map(([f, u]) => [f, u.sources])),
  };

  const champions = fs.readFileSync(path.join(site, 'champions.html'), 'utf8');
  const page = transformCalcPage(champions, status, site);
  // index.html is the Champions calc; champions.html stays too because upstream code links to it.
  fs.writeFileSync(path.join(site, 'index.html'), page);
  fs.writeFileSync(path.join(site, 'champions.html'), page);
  fs.writeFileSync(path.join(site, 'teambuilder.html'), teamBuilderPage(status, site));
  const engine = engineScripts(champions);
  for (const toolPageInfo of TOOL_PAGES) {
    fs.writeFileSync(path.join(site, toolPageInfo.file), toolPage(toolPageInfo, status, site, engine));
  }

  for (const file of DROP_FILES) fs.rmSync(path.join(site, file), {force: true});
  console.log('Applied Champions Calc extensions to', path.relative(ROOT, site));
}
