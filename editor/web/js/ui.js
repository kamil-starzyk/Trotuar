// Small DOM helpers and generic input widgets. Widgets never mutate data:
// they call onCommit(newValue) and the app turns that into a text patch.

export function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = !!v;
    else if (k === 'fid') el.dataset.fid = v;
    else if (k === 'html') el.innerHTML = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const c of children.flat(Infinity)) {
    if (c === null || c === undefined || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export const btn = (label, onClick, attrs = {}) => h('button', { type: 'button', ...attrs, onclick: (e) => { e.stopPropagation(); onClick(e); } }, label);
export const iconBtn = (icon, title, onClick, attrs = {}) => btn(icon, onClick, { class: 'icon ' + (attrs.class || ''), title, ...attrs, });

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'flabel' }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
}

let dlCounter = 0;
export function datalist(values) {
  const id = 'dl' + (++dlCounter);
  return { id, el: h('datalist', { id }, values.map(v => h('option', { value: v }))) };
}

export function textField(value, onCommit, o = {}) {
  const dl = o.suggest ? datalist(o.suggest) : null;
  const el = h(o.multiline ? 'textarea' : 'input', {
    fid: o.fid, class: o.class, placeholder: o.placeholder, rows: o.rows || (o.multiline ? autoRows(value) : null),
    list: dl?.id, spellcheck: o.multiline ? 'true' : 'false',
    onchange: () => { if (el.value !== (value ?? '')) onCommit(el.value); },
    oninput: o.multiline ? () => { el.rows = autoRows(el.value); } : null,
  });
  el.value = value ?? '';
  return dl ? h('span', { class: 'wrap' }, el, dl.el) : el;
}
const autoRows = (v) => Math.min(14, Math.max(2, Math.ceil(String(v ?? '').length / 70) + String(v ?? '').split('\n').length - 1));

export function numField(value, onCommit, o = {}) {
  const el = h('input', {
    fid: o.fid, class: 'num ' + (o.class || ''), inputmode: 'decimal', value: value ?? '', placeholder: o.placeholder,
    onchange: () => {
      const s = el.value.trim().replace(',', '.');
      if (s === '' && o.allowNull) return onCommit(null);
      const n = Number(s);
      if (s === '' || !Number.isFinite(n)) { el.classList.add('bad'); el.title = 'To nie jest liczba'; return; }
      if (n !== value) onCommit(n);
    },
  });
  return el;
}

export function boolField(value, onCommit, o = {}) {
  return h('input', { type: 'checkbox', fid: o.fid, checked: !!value, onchange: (e) => onCommit(e.target.checked) });
}

// options: array of values or {value,label}. Values keep their JS type.
export function selectField(value, options, onCommit, o = {}) {
  const opts = options.map(x => (typeof x === 'object' && x !== null && 'value' in x ? x : { value: x, label: String(x) }));
  const el = h('select', { fid: o.fid, class: o.class },
    o.empty !== undefined ? h('option', { value: '__empty' }, o.empty) : null,
    opts.map((x, i) => h('option', { value: String(i) }, x.label)));
  let idx = opts.findIndex(x => x.value === value);
  if (idx < 0 && value !== undefined && value !== null && value !== '' && !(o.empty !== undefined && value === o.emptyValue)) {
    el.append(h('option', { value: '__cur' }, `${value} (?)`));
    el.value = '__cur';
  } else el.value = idx < 0 ? '__empty' : String(idx);
  el.addEventListener('change', () => {
    if (el.value === '__empty') onCommit(o.emptyValue ?? null);
    else if (el.value !== '__cur') onCommit(opts[Number(el.value)].value);
  });
  return el;
}

export function tagsField(arr, onCommit, o = {}) {
  const list = Array.isArray(arr) ? arr : [];
  const dl = o.suggest ? datalist(o.suggest) : null;
  const input = h('input', {
    fid: o.fid, class: 'tag-input', placeholder: o.placeholder || '+ dodaj', list: dl?.id,
    onkeydown: (e) => {
      if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(); }
      else if (e.key === 'Backspace' && !input.value && list.length) onCommit(list.slice(0, -1));
    },
    onchange: () => add(),
  });
  function add() {
    const v = input.value.trim();
    if (!v) return;
    input.value = '';
    const val = o.numbers && Number.isFinite(Number(v)) ? Number(v) : v;
    if (!list.includes(val)) onCommit([...list, val]);
  }
  return h('div', { class: 'tags' },
    list.map((t, i) => h('span', { class: 'tag' }, String(t), h('button', { type: 'button', title: 'usuń', onclick: () => onCommit(list.filter((_, j) => j !== i)) }, '×'))),
    input, dl?.el);
}

// List of strings edited as a textarea, one entry per line.
export function linesField(arr, onCommit, o = {}) {
  const list = Array.isArray(arr) ? arr : [];
  const el = h('textarea', {
    fid: o.fid, rows: Math.max(2, list.length + 1), placeholder: o.placeholder || 'jedna pozycja w linii',
    onchange: () => {
      const v = el.value.split('\n').map(s => s.trim()).filter(Boolean);
      if (JSON.stringify(v) !== JSON.stringify(list)) onCommit(v);
    },
  });
  el.value = list.join('\n');
  return el;
}

const typeOfVal = (v) => (v === null ? 'json' : Array.isArray(v) ? 'json' : typeof v === 'object' ? 'json' : typeof v);
function parseLoose(s) {
  const t = s.trim();
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (t !== '' && Number.isFinite(Number(t))) return Number(t);
  if (/^[[{]/.test(t) || t === 'null') { try { return JSON.parse(t); } catch { /* string */ } }
  return s;
}

// Key/value object editor; preserves key order, renames in place.
export function kvField(obj, onCommit, o = {}) {
  const value = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
  const entries = Object.entries(value);
  const rebuild = (fn) => { const e = entries.map(([k, v]) => [k, v]); fn(e); onCommit(Object.fromEntries(e)); };
  const keyDl = o.keys ? datalist(o.keys) : null;
  const rows = entries.map(([k, v], i) => {
    const t = typeOfVal(v);
    let valEl;
    if (t === 'boolean') valEl = boolField(v, (nv) => rebuild(e => { e[i][1] = nv; }), { fid: `${o.fid}:v:${k}` });
    else if (t === 'number') valEl = numField(v, (nv) => rebuild(e => { e[i][1] = nv; }), { fid: `${o.fid}:v:${k}` });
    else if (t === 'string') valEl = textField(v, (nv) => rebuild(e => { e[i][1] = nv; }), { fid: `${o.fid}:v:${k}`, multiline: v.length > 60 });
    else valEl = jsonField(v, (nv) => rebuild(e => { e[i][1] = nv; }), { fid: `${o.fid}:v:${k}`, compact: true });
    const keyEl = h('input', {
      class: 'kkey', value: k, fid: `${o.fid}:k:${k}`, list: keyDl?.id,
      onchange: (ev) => {
        const nk = ev.target.value.trim();
        if (!nk || nk === k) return;
        if (nk in value) { ev.target.classList.add('bad'); ev.target.title = 'Taki klucz już istnieje'; return; }
        rebuild(e => { e[i][0] = nk; });
      },
    });
    return h('div', { class: 'kv-row' }, keyEl, h('span', { class: 'kv-type', title: 'typ wartości' }, t === 'number' ? '#' : t === 'boolean' ? '✓' : t === 'string' ? 'T' : '{}'), valEl,
      iconBtn('×', 'usuń', () => rebuild(e => { e.splice(i, 1); })));
  });
  const nk = h('input', { class: 'kkey', placeholder: o.keyPlaceholder || 'nowy klucz', list: keyDl?.id, fid: `${o.fid}:newk` });
  const nv = h('input', { placeholder: o.valuePlaceholder || 'wartość (liczba, true/false, tekst, JSON)', fid: `${o.fid}:newv` });
  const add = () => {
    const k = nk.value.trim();
    if (!k) return;
    if (k in value) { nk.classList.add('bad'); return; }
    rebuild(e => { e.push([k, o.numbers ? Number(nv.value) || 0 : parseLoose(nv.value)]); });
  };
  nv.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  nk.addEventListener('keydown', (e) => { if (e.key === 'Enter') nv.focus(); });
  return h('div', { class: 'kv' }, rows, h('div', { class: 'kv-row kv-new' }, nk, h('span', { class: 'kv-type' }, '+'), nv, iconBtn('＋', 'dodaj', add)), keyDl?.el);
}

// Raw JSON textarea for any value.
export function jsonField(value, onCommit, o = {}) {
  const txt = JSON.stringify(value, null, 2) ?? 'null';
  const err = h('div', { class: 'err' });
  const el = h('textarea', {
    class: 'code', fid: o.fid, spellcheck: 'false',
    rows: o.compact ? Math.min(6, txt.split('\n').length) : Math.min(30, Math.max(3, txt.split('\n').length)),
    onchange: () => {
      let v;
      try { v = JSON.parse(el.value); } catch (e) { err.textContent = 'Błąd JSON: ' + e.message; el.classList.add('bad'); return; }
      err.textContent = ''; el.classList.remove('bad');
      onCommit(v);
    },
  });
  el.value = txt;
  return h('div', { class: 'jsonfield' }, el, err);
}

// Collapsible card whose open state survives re-renders.
export function card(key, title, body, o = {}) {
  const open = o.openSet ? (o.openSet.has(key) || (o.defaultOpen && !o.openSet.has('!' + key))) : o.defaultOpen;
  const d = h('details', { class: 'card ' + (o.class || ''), open: open || null, 'data-key': key });
  d.addEventListener('toggle', () => {
    if (!o.openSet) return;
    if (d.open) { o.openSet.add(key); o.openSet.delete('!' + key); } else { o.openSet.delete(key); o.openSet.add('!' + key); }
  });
  d.append(h('summary', null, h('span', { class: 'ctitle' }, title), o.actions ? h('span', { class: 'cactions', onclick: (e) => e.preventDefault() }, o.actions) : null));
  const content = h('div', { class: 'cbody' });
  // lazy body: only build when open
  const fill = () => { if (!content.childNodes.length) append(content, [typeof body === 'function' ? body() : body]); };
  if (d.open) fill();
  d.addEventListener('toggle', () => { if (d.open) fill(); });
  d.append(content);
  return d;
}

export function modal(title, body, buttons = []) {
  const close = () => back.remove();
  const back = h('div', { class: 'modal-back', onclick: (e) => { if (e.target === back) close(); } },
    h('div', { class: 'modal' },
      h('div', { class: 'modal-head' }, h('h2', null, title), iconBtn('×', 'zamknij', close)),
      h('div', { class: 'modal-body' }, body),
      buttons.length ? h('div', { class: 'modal-foot' }, buttons.map(b => btn(b.label, () => { if (b.onClick() !== false) close(); }, { class: b.class }))) : null));
  document.body.append(back);
  const onKey = (e) => { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onKey); } };
  document.addEventListener('keydown', onKey);
  return { close, el: back };
}

export function toast(msg, kind = 'info') {
  const t = h('div', { class: 'toast ' + kind }, msg);
  document.body.append(t);
  setTimeout(() => t.classList.add('show'), 10);
  setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 300); }, kind === 'error' ? 6000 : 2500);
}

export function hue(n) { return (Math.abs(Number(n) || 0) * 137.508) % 360; }
