import { h, btn, modal, toast } from './ui.js';
import { S, setRenderer, render, loadText, undo, redo, dirty, go } from './state.js';
import { lineDiff, JsonSyntaxError } from './jsonsrc.js';
import { mapView, mobsView, playerView, itemsView, questsView, milestonesView, problemsView, treeView } from './views.js';

const VIEWS = [
  { id: 'map', icon: '🗺', label: 'Mapa', fn: mapView },
  { id: 'mobs', icon: '👥', label: 'Postacie', fn: mobsView },
  { id: 'player', icon: '★', label: 'Gracz', fn: playerView },
  { id: 'items', icon: '📚', label: 'Przedmioty', fn: itemsView },
  { id: 'quests', icon: '📜', label: 'Zadania', fn: questsView },
  { id: 'milestones', icon: '🏁', label: 'Kamienie milowe', fn: milestonesView },
  { id: 'problems', icon: '⛔', label: 'Problemy', fn: problemsView },
  { id: 'tree', icon: '{}', label: 'Surowy JSON', fn: treeView },
];

const root = document.getElementById('app');
let files = [];

function shell() {
  const v = VIEWS.find(v => v.id === S.nav.view) || VIEWS[0];
  const errs = S.problems.filter(p => p.level === 'error').length;
  const warns = S.problems.length - errs;
  const diff = dirty() ? lineDiff(S.savedText, S.text, 0) : null;
  document.title = (dirty() ? '● ' : '') + 'Trotuar – edytor';
  return h('div', { class: 'shell' },
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, 'Trotuar', h('span', null, 'edytor danych')),
      h('select', { class: 'filesel', onchange: (e) => openFile(e.target.value) }, files.map(f => h('option', { value: f, selected: f === S.path || null }, f))),
      btn('↶', undo, { class: 'icon', title: 'Cofnij (Ctrl+Z)', disabled: !S.undo.length || null }),
      btn('↷', redo, { class: 'icon', title: 'Ponów (Ctrl+Y)', disabled: !S.redo.length || null }),
      h('span', { class: 'grow' }),
      S.clipboard ? h('span', { class: 'clip', title: 'schowek edytora' }, '📋 ', S.clipboard.label, h('button', { type: 'button', onclick: () => { S.clipboard = null; render(); } }, '×')) : null,
      h('button', { type: 'button', class: 'probbtn ' + (errs ? 'bad' : warns ? 'warn' : 'ok'), onclick: () => go({ view: 'problems' }) },
        errs ? `⛔ ${errs}` : '✓', warns ? ` ⚠ ${warns}` : ''),
      btn(diff ? `Zmiany +${diff.added} −${diff.removed}` : 'Brak zmian', showDiff, { class: 'changes', disabled: !diff || null }),
      btn('Zapisz', save, { class: 'primary save', disabled: !dirty() || null, title: 'Ctrl+S' })),
    h('nav', { class: 'side' }, VIEWS.map(x => h('button', {
      type: 'button', class: 'nav' + (x.id === v.id ? ' on' : ''), onclick: () => go({ view: x.id, loc: S.nav.loc }),
    }, h('span', { class: 'ni' }, x.icon), h('span', null, x.label), x.id === 'problems' && errs ? h('span', { class: 'badge bad' }, errs) : null))),
    h('main', { class: 'main' }, v.fn()));
}

function renderAll() {
  if (!S.data) return;
  root.replaceChildren(shell());
}
setRenderer(renderAll);

// ---------------------------------------------------------------- file io

async function openFile(path) {
  if (dirty() && !confirm('Masz niezapisane zmiany. Porzucić je?')) { render(); return; }
  const r = await fetch('/api/file?path=' + encodeURIComponent(path));
  const j = await r.json();
  if (j.error) { toast(j.error, 'error'); return; }
  try {
    loadText(j.text, path, j.hash);
  } catch (e) {
    root.replaceChildren(h('div', { class: 'pad' }, h('h2', null, 'Nie da się wczytać ' + path), h('pre', { class: 'err' }, e.message),
      e instanceof JsonSyntaxError ? h('pre', { class: 'code' }, j.text.split(/\r?\n/).slice(Math.max(0, e.line - 4), e.line + 2).join('\n')) : null,
      h('p', null, 'Popraw błąd składni w pliku i odśwież stronę.')));
    return;
  }
  try { localStorage.setItem('trotuar.file', path); } catch { /* */ }
  render();
}

async function save() {
  if (!dirty()) return;
  const errs = S.problems.filter(p => p.level === 'error').length;
  const r = await fetch('/api/save', { method: 'POST', body: JSON.stringify({ path: S.path, text: S.text, baseHash: S.baseHash }) });
  const j = await r.json();
  if (j.error) { toast(j.error, 'error'); return; }
  S.savedText = S.text; S.baseHash = j.hash;
  toast(errs ? `Zapisano (uwaga: ${errs} błędów do poprawienia)` : 'Zapisano ✓', errs ? 'warn' : 'ok');
  render();
}

function showDiff() {
  const d = lineDiff(S.savedText, S.text, 3);
  const body = h('div', { class: 'diff' },
    d.hunks.map(hk => h('div', { class: 'hunk' }, hk.lines.map(([op, line, a, b]) => h('div', { class: 'dl ' + (op === '+' ? 'add' : op === '-' ? 'del' : '') },
      h('span', { class: 'ln' }, a === null ? '' : a + 1), h('span', { class: 'ln' }, b === null ? '' : b + 1), h('span', { class: 'op' }, op), h('span', { class: 'tx' }, line))))));
  modal(`Zmiany względem pliku na dysku (+${d.added} −${d.removed})`, body, [
    { label: 'Odrzuć wszystkie zmiany', class: 'danger', onClick: () => { if (!confirm('Na pewno porzucić wszystkie niezapisane zmiany?')) return false; S.undo.push(S.text); loadText(S.savedText, S.path, S.baseHash); render(); } },
    { label: 'Zapisz', class: 'primary', onClick: () => { save(); } },
  ]);
}

// ---------------------------------------------------------------- keyboard

document.addEventListener('keydown', (e) => {
  const inField = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName);
  const mod = e.ctrlKey || e.metaKey;
  if (mod && e.key.toLowerCase() === 's') { e.preventDefault(); document.activeElement?.blur?.(); setTimeout(save, 10); return; }
  if (mod && !inField && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); return; }
  if (mod && !inField && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); return; }
  if (inField || S.nav.view !== 'map' || document.querySelector('.modal-back')) return;
  const L = S.data.world.locations[S.nav.loc ?? 0];
  const zs = [...new Set(L.squares.map(s => s.z))].sort((a, b) => a - b);
  if (e.key === 'PageUp' || e.key === 'PageDown') {
    e.preventDefault();
    const i = zs.indexOf(S.map.z);
    const nz = e.key === 'PageUp' ? zs[Math.min(zs.length - 1, i + 1)] : zs[Math.max(0, i - 1)];
    S.map.z = nz ?? S.map.z;
    if (S.map.sel) S.map.sel = { ...S.map.sel, z: S.map.z };
    render();
  }
  const mv = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key];
  if (mv) {
    e.preventDefault();
    const s = S.map.sel || { x: S.data.player.x, y: S.data.player.y, z: S.map.z };
    S.map.sel = { x: s.x + mv[0], y: s.y + mv[1], z: S.map.z };
    render();
  }
  if (e.key === 'Escape') { S.map.sel = null; S.map.paint = false; render(); }
});

window.addEventListener('beforeunload', (e) => { if (dirty()) { e.preventDefault(); e.returnValue = ''; } });

// ---------------------------------------------------------------- start

(async () => {
  try {
    files = (await (await fetch('/api/files')).json()).files || [];
  } catch {
    root.replaceChildren(h('div', { class: 'pad' }, h('h2', null, 'Brak serwera'), h('p', null, 'Uruchom edytor poleceniem: ', h('code', null, 'py editor/server.py'))));
    return;
  }
  let start = 'data/init/demo.json';
  try { const last = localStorage.getItem('trotuar.file'); if (last && files.includes(last)) start = last; } catch { /* */ }
  if (!files.includes(start)) start = files[0];
  await openFile(start);
})();
