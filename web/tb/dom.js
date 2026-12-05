// Small DOM helpers shared by the team builder and the tool pages (Speed Tiers, Matchups).

import {spriteUrls} from './data.js';

/** h('div', {class: 'x', onclick: fn}, child, 'text', [more children]) */
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'value') el.value = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
  return el;
}

/** A Pokémon sprite that falls back through the sprite sets Showdown has for it. */
export function sprite(name, size = 'md') {
  const urls = spriteUrls(name);
  const img = h('img', {class: `tb-sprite tb-sprite-${size}`, src: urls.shift(), alt: '', loading: 'lazy'});
  img.addEventListener('error', () => {
    if (urls.length) img.src = urls.shift();
    else img.style.visibility = 'hidden';
  });
  return img;
}

/** Same rule as the calc's own theme menu (localStorage "darkTheme"). */
export function applyTheme() {
  const pref = localStorage.getItem('darkTheme');
  const dark = pref === 'true' || (pref !== 'false' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('ext-dark', dark);
}
