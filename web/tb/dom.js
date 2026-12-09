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

/**
 * Opens a <dialog> as a modal that a click outside it (on the dimmed backdrop) closes, like Escape
 * does. Only a click that starts and ends outside counts: selecting text in the dialog and letting
 * go outside it doesn't close it. Every dialog on the site opens through this.
 */
export function showDialog(dialog) {
  const outside = e => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  // Clicks on the backdrop arrive at the dialog element itself.
  let pressedOutside = false;
  dialog.addEventListener('pointerdown', e => {
    pressedOutside = e.target === dialog && outside(e);
  });
  dialog.addEventListener('click', e => {
    if (pressedOutside && e.target === dialog && outside(e)) dialog.close();
    pressedOutside = false;
  });
  dialog.showModal();
}

/** Same rule as the calc's own theme menu (localStorage "darkTheme"). */
export function applyTheme() {
  const pref = localStorage.getItem('darkTheme');
  const dark = pref === 'true' || (pref !== 'false' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('ext-dark', dark);
}
