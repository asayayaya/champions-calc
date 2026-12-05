// A searchable dropdown that always opens directly below its input (the browser's own <datalist>
// popup jumps above, below or beside the field depending on space, which is disorienting).
//
//   combobox(input, () => [{value, hint}], value => commit(value))
//
// Typing filters the list (matches at the start of the name or of any word first). Arrow keys move,
// Enter or a click picks, Escape closes. The value is committed when an option is picked or when
// the field loses focus with a changed value, so free text still works (and gets flagged if illegal).

const MAX_SHOWN = 200;

function score(text, query) {
  if (!query) return 0;
  const t = text.toLowerCase();
  if (t.startsWith(query)) return 0;
  if (t.split(/[\s-]+/).some(word => word.startsWith(query))) return 1;
  if (t.includes(query)) return 2;
  return -1;
}

export function combobox(input, getOptions, onCommit) {
  const wrapper = document.createElement('span');
  wrapper.className = 'tb-combo';
  if (input.parentNode) input.replaceWith(wrapper);
  wrapper.append(input);
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-expanded', 'false');

  const list = document.createElement('ul');
  list.className = 'tb-combo-list';
  list.setAttribute('role', 'listbox');
  list.hidden = true;
  wrapper.append(list);

  let shown = [];
  let active = -1;
  let committed = input.value;

  function render(query) {
    const q = query.trim().toLowerCase();
    shown = getOptions()
      .map((option, i) => ({option, s: score(option.value, q), i}))
      .filter(x => x.s >= 0)
      .sort((a, b) => a.s - b.s || a.i - b.i)
      .slice(0, MAX_SHOWN)
      .map(x => x.option);
    list.textContent = '';
    shown.forEach((option, i) => {
      const li = document.createElement('li');
      li.className = 'tb-combo-option';
      li.setAttribute('role', 'option');
      const name = document.createElement('span');
      name.textContent = option.value;
      li.append(name);
      if (option.hint) {
        const hint = document.createElement('span');
        hint.className = 'tb-combo-hint';
        hint.textContent = option.hint;
        li.append(hint);
        li.title = option.hint;
      }
      // mousedown (not click) so the input keeps focus and doesn't commit the half-typed text first
      li.addEventListener('mousedown', e => { e.preventDefault(); pick(i); });
      li.addEventListener('mousemove', () => setActive(i, false));
      list.append(li);
    });
    if (!shown.length) {
      const li = document.createElement('li');
      li.className = 'tb-combo-empty';
      li.textContent = 'No matches';
      list.append(li);
    }
    setActive(shown.findIndex(o => o.value.toLowerCase() === q) >= 0 ?
      shown.findIndex(o => o.value.toLowerCase() === q) : (q ? 0 : -1), true);
  }

  function setActive(i, scroll) {
    active = i;
    [...list.children].forEach((li, j) => li.classList.toggle('tb-combo-active', j === i));
    if (scroll && i >= 0) list.children[i]?.scrollIntoView({block: 'nearest'});
  }

  function open(query) {
    render(query);
    const wasHidden = list.hidden;
    list.hidden = false;
    input.setAttribute('aria-expanded', 'true');
    // Still always below the field: scroll the page a little if the list would end off-screen.
    if (wasHidden) {
      const overflow = list.getBoundingClientRect().bottom - window.innerHeight + 12;
      if (overflow > 0) window.scrollBy({top: overflow, behavior: 'smooth'});
    }
  }

  function close() {
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
  }

  function commit() {
    if (input.value !== committed) {
      committed = input.value;
      onCommit(input.value);
    }
  }

  function pick(i) {
    const option = shown[i];
    if (!option) return;
    input.value = option.value;
    close();
    commit();
  }

  // On focus, show the whole list (the current value highlighted) so you can browse.
  input.addEventListener('focus', () => {
    committed = input.value;
    const exact = getOptions().some(o => o.value === input.value);
    open(exact ? '' : input.value);
    if (exact) setActive(shown.findIndex(o => o.value === input.value), true);
  });
  input.addEventListener('input', () => open(input.value));
  input.addEventListener('blur', () => { close(); commit(); });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (list.hidden) open(input.value);
      const next = active + (e.key === 'ArrowDown' ? 1 : -1);
      setActive(Math.max(0, Math.min(shown.length - 1, next)), true);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!list.hidden && active >= 0) pick(active);
      else { close(); commit(); }
    } else if (e.key === 'Escape') {
      close();
    }
  });
  return wrapper;
}
