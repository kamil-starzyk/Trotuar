// Application state. The file text is the source of truth; `data` is always
// JSON.parse(text). Every edit goes through commit(), which applies the change
// to a copy of the data and patches the text minimally.
import { parse, patchText } from './jsonsrc.js';
import { validate } from './validate.js';
import { getIn, setIn } from './model.js';
import { toast } from './ui.js';

export const S = {
  path: null,          // file path relative to the game dir
  text: '',            // current text
  savedText: '',       // text as on disk
  baseHash: null,      // hash of the file on disk when loaded / saved
  data: null,
  dupKeys: [],
  problems: [],
  undo: [], redo: [],
  open: new Set(),     // open cards
  nav: { view: 'map', loc: 0 },
  map: { z: null, sel: null, onion: true, area: null, paint: false, showMobs: true },
  clipboard: null,     // { kind: 'item'|'utility'|'mob', value, label }
};

let renderFn = () => {};
export const setRenderer = (fn) => { renderFn = fn; };

let pending = false;
export function render() {
  if (pending) return;
  pending = true;
  // Deferred so that focus can move to the next field before we rebuild.
  setTimeout(() => {
    pending = false;
    const active = document.activeElement;
    const fid = active?.dataset?.fid;
    const sel = fid && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;
    const scrolls = [...document.querySelectorAll('[data-scroll]')].map(e => [e.dataset.scroll, e.scrollTop]);
    renderFn();
    for (const [k, t] of scrolls) { const e = document.querySelector(`[data-scroll="${k}"]`); if (e) e.scrollTop = t; }
    if (S.scrollToSel) { S.scrollToSel = false; document.querySelector('.cell.sel')?.scrollIntoView({ block: 'center', inline: 'center' }); }
    if (fid) {
      const el = document.querySelector(`[data-fid="${CSS.escape(fid)}"]`);
      if (el) { el.focus({ preventScroll: true }); if (sel && el.setSelectionRange) try { el.setSelectionRange(...sel); } catch { /* */ } }
    }
  }, 0);
}

export function loadText(text, path, hash) {
  const root = parse(text); // throws on syntax error
  S.text = text; S.savedText = text; S.path = path; S.baseHash = hash;
  S.data = JSON.parse(text);
  S.dupKeys = root.dupKeys;
  S.undo = []; S.redo = [];
  revalidate();
}

export function revalidate() {
  try { S.problems = validate(S.data, S.dupKeys); } catch (e) { console.error(e); S.problems = [{ level: 'error', msg: 'Walidator się wysypał: ' + e.message, nav: { view: 'problems' } }]; }
}

function setText(newText) {
  S.text = newText;
  S.data = JSON.parse(newText);
  S.dupKeys = parse(newText).dupKeys;
  revalidate();
  render();
}

// commit(d => { d.player.name = 'x' })
export function commit(mutator) {
  const draft = structuredClone(S.data);
  try {
    const r = mutator(draft);
    if (r === false) return false;
    const newText = patchText(S.text, draft);
    if (newText === S.text) return false;
    S.undo.push(S.text);
    if (S.undo.length > 300) S.undo.shift();
    S.redo = [];
    setText(newText);
    return true;
  } catch (e) {
    console.error(e);
    toast('Nie udało się zapisać zmiany: ' + e.message, 'error');
    render();
    return false;
  }
}

export const set = (path, value) => commit(d => { setIn(d, path, value); });
export const get = (path) => getIn(S.data, path);
// bind(path) -> [value, setter]
export const bind = (path) => [getIn(S.data, path), (v) => set(path, v)];

export function undo() {
  if (!S.undo.length) return;
  S.redo.push(S.text);
  setText(S.undo.pop());
}
export function redo() {
  if (!S.redo.length) return;
  S.undo.push(S.text);
  setText(S.redo.pop());
}
export const dirty = () => S.text !== S.savedText;

export function go(nav) {
  S.nav = { ...nav };
  if (nav.view === 'map') {
    if (nav.z !== undefined) S.map.z = nav.z;
    if (nav.x !== undefined) { S.map.sel = { x: nav.x, y: nav.y, z: nav.z }; S.map.z = nav.z; S.scrollToSel = true; }
    if (nav.area !== undefined) S.map.area = nav.area;
  }
  render();
}

export function copy(kind, value, label) {
  S.clipboard = { kind, value: structuredClone(value), label };
  try { navigator.clipboard?.writeText(JSON.stringify(value, null, 2))?.catch(() => {}); } catch { /* not important */ }
  toast(`Skopiowano: ${label}`);
  render();
}
