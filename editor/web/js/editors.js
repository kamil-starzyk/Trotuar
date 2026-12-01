// Forms for the game's entities. Everything is addressed by a path into the
// data, edits go through state.commit / state.set.
import { h, btn, iconBtn, field, textField, numField, boolField, selectField, tagsField, linesField, kvField, jsonField, card, modal, hue } from './ui.js';
import { S, bind, set, get, commit, copy, go } from './state.js';
import {
  getIn, pathKey, isObj, ACTIVITY_TYPES, OBJECTIVE_TYPES, PARAM_KEYS, STAT_KEYS, SKILLS, DEFAULT_SLOTS, REQUIRED,
  newItem, newUtility, newActivity, newBlueprint, nextUtilityId, buildLibrary, knowledgeKeys, walkItems, walkMobs, stripAmount,
} from './model.js';

// ---------------------------------------------------------------- bound field helper

export function F(label, path, kind = 'text', o = {}) {
  const [v, setv] = bind(path);
  const fid = pathKey(path);
  const commitFn = o.onCommit || setv;
  let el;
  switch (kind) {
    case 'text': el = textField(v, commitFn, { fid, ...o }); break;
    case 'area': el = textField(v, commitFn, { fid, multiline: true, ...o }); break;
    case 'num': el = numField(v, commitFn, { fid, ...o }); break;
    case 'bool': el = boolField(v, commitFn, { fid }); break;
    case 'tags': el = tagsField(v, commitFn, { fid, ...o }); break;
    case 'lines': el = linesField(v, commitFn, { fid, ...o }); break;
    case 'kv': el = kvField(v, commitFn, { fid, ...o }); break;
    case 'json': el = jsonField(v, commitFn, { fid, ...o }); break;
    case 'select': el = selectField(v, o.options, commitFn, { fid, ...o }); break;
    default: throw new Error(kind);
  }
  return field(label, el, o.hint);
}
const row = (...els) => h('div', { class: 'row' }, ...els);

// Cached knowledge derived from the current text.
let metaCache = { text: null };
export function meta() {
  if (metaCache.text === S.text) return metaCache;
  const types = new Set(), attrs = new Set(), actions = new Set(), utypes = new Set(), uattrs = new Set(), uactions = new Set(), slots = new Set(DEFAULT_SLOTS);
  for (const { item } of walkItems(S.data)) {
    if (item.type) types.add(item.type);
    if (isObj(item.attr)) Object.keys(item.attr).forEach(k => attrs.add(k));
    if (isObj(item.actions)) Object.keys(item.actions).forEach(k => actions.add(k));
  }
  for (const L of S.data.world?.locations || []) for (const s of L.squares || []) for (const u of s.utilities || []) {
    if (u.type) utypes.add(u.type);
    if (isObj(u.attr)) Object.keys(u.attr).forEach(k => uattrs.add(k));
    if (isObj(u.actions)) Object.keys(u.actions).forEach(k => uactions.add(k));
  }
  for (const { mob } of walkMobs(S.data)) if (isObj(mob.slots)) Object.keys(mob.slots).forEach(k => slots.add(k));
  const sort = (s) => [...s].sort();
  metaCache = {
    text: S.text, types: sort(types), attrs: sort(attrs), actions: sort(actions), utypes: sort(utypes), uattrs: sort(uattrs), uactions: sort(uactions), slots: sort(slots),
    library: buildLibrary(S.data), knowledge: knowledgeKeys(S.data),
    races: sort(new Set([...walkMobs(S.data)].map(m => m.mob.race).filter(Boolean))),
    affiliations: sort(new Set([...walkMobs(S.data)].flatMap(m => m.mob.affiliation || []))),
    mobNames: sort(new Set([...walkMobs(S.data)].filter(m => m.kind !== 'player').flatMap(m => [m.mob.name, m.mob.base_name]))),
  };
  return metaCache;
}

// ---------------------------------------------------------------- items

// o.sync: other item paths that receive the same edit (library "edit all copies").
// Each copy keeps its own attr.amount.
export function itemForm(path, o = {}) {
  const m = meta();
  const it = get(path);
  if (!isObj(it)) return h('div', { class: 'muted' }, 'To nie jest przedmiot');
  const sync = o.sync || [];
  const IF = (label, rel, kind, opts = {}) => F(label, [...path, ...rel], kind, sync.length ? {
    ...opts,
    onCommit: (v) => commit(d => {
      for (const base of [path, ...sync]) {
        let nv = structuredClone(v);
        if (rel.length === 1 && rel[0] === 'attr' && isObj(nv)) {
          const own = getIn(d, [...base, 'attr']);
          if (isObj(own) && 'amount' in own && 'amount' in nv) nv.amount = own.amount;
        }
        if (rel.join() === 'attr,amount' && base !== path) continue;
        const parent = getIn(d, [...base, ...rel.slice(0, -1)]);
        if (isObj(parent)) parent[rel[rel.length - 1]] = nv;
      }
    }),
  } : opts);
  const missing = REQUIRED.item.filter(k => !(k in it));
  return h('div', { class: 'form' },
    sync.length ? h('div', { class: 'infobox' }, `Zmiany trafią do wszystkich ${sync.length + 1} kopii tego przedmiotu (ilość każdej kopii zostaje bez zmian).`) : null,
    missing.length ? h('div', { class: 'warnbox' }, `Brakuje pól: ${missing.join(', ')} `, btn('Uzupełnij', () => commit(d => { const t = getIn(d, path); for (const k of missing) t[k] = newItem()[k]; }))) : null,
    row(IF('Nazwa', ['name']), IF('Typ', ['type'], 'text', { suggest: m.types, class: 'short' })),
    IF('Aliasy (po nich gracz odwołuje się do przedmiotu)', ['alias'], 'tags'),
    IF('Opis', ['description'], 'area'),
    row(IF('Waga', ['weight'], 'num'), IF('Cena', ['price'], 'num'),
      'amount' in (it.attr || {}) ? IF('Ilość (attr.amount)', ['attr', 'amount'], 'num') : null),
    IF('Atrybuty (attr)', ['attr'], 'kv', { keys: m.attrs, hint: 'amount = przedmiot stackowalny · body_part = slot do założenia · material / tool = do przepisów' }),
    IF('Akcje (actions)', ['actions'], 'kv', { keys: m.actions }),
  );
}

function itemTitle(it) {
  const amount = it?.attr?.amount;
  return h('span', null, h('b', null, it?.name ?? '(bez nazwy)'), amount > 1 ? h('span', { class: 'badge' }, `×${amount}`) : null,
    h('span', { class: 'badge t' }, it?.type ?? '?'));
}

// Editable list of items stored at `path` (an array).
export function itemList(path, o = {}) {
  const list = get(path);
  if (!Array.isArray(list)) return h('div', { class: 'err' }, `To pole powinno być listą (jest: ${JSON.stringify(list)})`);
  const cards = list.map((it, i) => {
    const p = [...path, i];
    return card(pathKey(p), itemTitle(it), () => itemForm(p), {
      openSet: S.open, class: 'item',
      actions: [
        iconBtn('⧉', 'Kopiuj (do schowka edytora)', () => copy('item', it, it.name)),
        i > 0 ? iconBtn('↑', 'W górę', () => commit(d => { const a = getIn(d, path); [a[i - 1], a[i]] = [a[i], a[i - 1]]; })) : null,
        iconBtn('🗑', 'Usuń', () => commit(d => { getIn(d, path).splice(i, 1); }), { class: 'danger' }),
      ],
    });
  });
  return h('div', { class: 'itemlist' },
    cards.length ? cards : h('div', { class: 'muted small' }, o.empty || 'brak'),
    itemAddBar((item) => commit(d => { getIn(d, path).push(item); })));
}

export function itemAddBar(onAdd) {
  const clip = S.clipboard?.kind === 'item' ? S.clipboard : null;
  return h('div', { class: 'addbar' },
    btn('+ Nowy', () => onAdd(newItem())),
    clip ? btn(`📋 Wklej „${clip.label}”`, () => onAdd(structuredClone(clip.value)), { class: 'primary' }) : null,
    btn('📚 Z biblioteki…', () => pickFromLibrary(onAdd)));
}

export function pickFromLibrary(onPick) {
  const lib = meta().library;
  const list = h('div', { class: 'picklist' });
  const search = h('input', { placeholder: 'Szukaj przedmiotu…', class: 'search', oninput: () => fill() });
  let dlg;
  function fill() {
    const q = search.value.toLowerCase();
    list.replaceChildren(...lib.filter(g => !q || g.name.toLowerCase().includes(q) || g.variants.some(v => (v.item.alias || []).join(' ').toLowerCase().includes(q)))
      .flatMap(g => g.variants.map((v, vi) => h('button', {
        type: 'button', class: 'pick',
        onclick: () => { onPick(structuredClone(v.item)); dlg.close(); },
      }, h('b', null, g.name), g.variants.length > 1 ? h('span', { class: 'badge warn' }, `wariant ${vi + 1}`) : null,
      h('span', { class: 'badge t' }, v.item.type), h('span', { class: 'muted small' }, ` ${v.item.description?.slice(0, 80) || ''}`)))));
  }
  fill();
  dlg = modal('Dodaj przedmiot z biblioteki', h('div', null, search, list));
  search.focus();
}

// ---------------------------------------------------------------- utilities

export function utilityForm(path, squarePath) {
  const m = meta();
  const u = get(path);
  const siblings = (get([...squarePath, 'utilities']) || []).filter(x => x !== u);
  return h('div', { class: 'form' },
    row(F('Nazwa', [...path, 'name']), F('Typ', [...path, 'type'], 'text', { suggest: m.utypes, class: 'short' }), F('id', [...path, 'id'], 'num', { hint: 'unikalne' })),
    F('Aliasy', [...path, 'alias'], 'tags'),
    F('Opis (po „zobacz”)', [...path, 'description'], 'area'),
    F('Doklejka do opisu pola (square_description)', [...path, 'square_description'], 'area', { hint: 'gra dokleja ten tekst do opisu pola przy wczytaniu' }),
    row(
      F('Sprzężone z (coupled_utility)', [...path, 'coupled_utility'], 'select', { options: siblings.map(s => ({ value: s.id, label: `${s.name} (#${s.id})` })), empty: '— brak —', emptyValue: null }),
      F('Zamek (lock)', [...path, 'lock'], 'text', { class: 'short' }),
      F('Otwarte', [...path, 'opened'], 'select', { options: [{ value: 0, label: '0 – nie' }, { value: 1, label: '1 – tak' }] }),
      F('Pieniądze', [...path, 'money'], 'num')),
    F('Atrybuty (attr)', [...path, 'attr'], 'kv', { keys: m.uattrs }),
    F('Akcje (actions)', [...path, 'actions'], 'kv', { keys: m.uactions, hint: 'search/take = można przeszukać i wyjmować, sleep = łóżko, read = attr.text…' }),
    h('div', { class: 'sub' }, h('h4', null, 'Zawartość (items)'), itemList([...path, 'items'])));
}

export function utilityList(squarePath) {
  const path = [...squarePath, 'utilities'];
  const list = get(path) || [];
  const clip = S.clipboard?.kind === 'utility' ? S.clipboard : null;
  return h('div', { class: 'itemlist' },
    list.map((u, i) => card(pathKey([...path, i]),
      h('span', null, h('b', null, u.name), h('span', { class: 'badge t' }, u.type), h('span', { class: 'badge' }, '#' + u.id), u.items?.length ? h('span', { class: 'badge' }, `📦 ${u.items.length}`) : null),
      () => utilityForm([...path, i], squarePath), {
        openSet: S.open, class: 'utility',
        actions: [
          iconBtn('⧉', 'Kopiuj', () => copy('utility', u, u.name)),
          iconBtn('🗑', 'Usuń', () => commit(d => { getIn(d, path).splice(i, 1); }), { class: 'danger' }),
        ],
      })),
    h('div', { class: 'addbar' },
      btn('+ Nowe urządzenie', () => commit(d => { getIn(d, path).push(newUtility(nextUtilityId(d))); })),
      clip ? btn(`📋 Wklej „${clip.label}” (nowe id)`, () => commit(d => { const v = structuredClone(clip.value); v.id = nextUtilityId(d); v.coupled_utility = null; getIn(d, path).push(v); }), { class: 'primary' }) : null));
}

// ---------------------------------------------------------------- activities & schedule

export function activityForm(path, loc, o = {}) {
  const a = get(path);
  const L = S.data.world.locations[loc];
  if (!isObj(a) || !Object.keys(a).length) {
    return h('div', { class: 'row' }, h('span', { class: 'muted' }, 'brak ({})'),
      selectField(null, ACTIVITY_TYPES, (t) => set(path, newActivity(t)), { empty: '+ ustaw aktywność…' }));
  }
  const t = a.type;
  const has = (k) => k in a;
  const sel = S.map.sel;
  const areaOpts = (L.areas || []).map(x => x.name);
  const destEl = (has('destination') || ['following_path', 'stays_at_place', 'works_in_forge', 'prepares_workshop'].includes(t))
    ? field('Cel (destination)', isObj(a.destination)
      ? h('div', { class: 'row tight' }, ['x', 'y', 'z'].map(k => numField(a.destination[k], (v) => set([...path, 'destination', k], v), { fid: pathKey([...path, 'destination', k]), class: 'xs', placeholder: k })),
        sel ? btn(`← zaznaczone (${sel.x},${sel.y},${sel.z})`, () => set([...path, 'destination'], { x: sel.x, y: sel.y, z: sel.z }), { class: 'small' }) : null,
        btn('🗺', () => go({ view: 'map', loc, x: a.destination.x, y: a.destination.y, z: a.destination.z }), { title: 'pokaż na mapie', class: 'small' }))
      : btn('+ ustaw cel', () => set([...path, 'destination'], sel ? { x: sel.x, y: sel.y, z: sel.z } : { x: 0, y: 0, z: 0 })))
    : null;
  return h('div', { class: 'form activity' },
    row(
      F('Typ', [...path, 'type'], 'select', { options: ACTIVITY_TYPES }),
      F('Ważność', [...path, 'importance'], 'num', { class: 'xs' }),
      (has('area') || t === 'random_walk') ? F('Obszar', [...path, 'area'], 'select', { options: areaOpts, empty: '—', emptyValue: null }) : null,
      (has('utility_id') || t === 'works_in_forge') ? F('utility_id', [...path, 'utility_id'], 'num', { class: 'xs' }) : null,
      (has('mob_id') || t === 'fight') ? F('mob_id', [...path, 'mob_id'], 'num', { class: 'xs' }) : null,
      o.onRemove ? iconBtn('🗑', 'Usuń aktywność', o.onRemove, { class: 'danger' }) : iconBtn('⊘', 'Wyczyść (ustaw {})', () => set(path, {}))),
    F('Opisy (losowany jeden, po linii)', [...path, 'description'], 'lines'),
    destEl);
}

const DAYS = ['pn', 'wt', 'śr', 'cz', 'pt', 'sb', 'nd'];
export function scheduleEditor(path, loc) {
  const sch = get(path);
  if (!isObj(sch)) return jsonField(sch, (v) => set(path, v));
  const renameKey = (obj, oldK, newK) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k === oldK ? newK : k, v]));
  return h('div', { class: 'schedule' },
    Object.entries(sch).map(([days, acts]) => h('div', { class: 'sched-group' },
      h('div', { class: 'row' },
        h('span', { class: 'flabel' }, 'Dni:'),
        DAYS.map((dn, i) => {
          const d = String(i + 1); const on = days.includes(d);
          return btn(dn, () => {
            const nd = (on ? days.replace(d, '') : [...days, d].sort().join(''));
            if (!nd || nd in sch) return;
            set(path, renameKey(sch, days, nd));
          }, { class: 'day ' + (on ? 'on' : '') });
        }),
        h('code', { class: 'muted' }, `"${days}"`),
        iconBtn('🗑', 'Usuń grupę dni', () => commit(d => { delete getIn(d, path)[days]; }), { class: 'danger' })),
      Object.keys(acts || {}).map((time) => h('div', { class: 'sched-entry' },
        h('input', {
          class: 'time', value: time, fid: pathKey([...path, days, time, 'time']), title: 'GG:MM, np. 07:00',
          onchange: (e) => { const nt = e.target.value.trim(); if (nt && nt !== time && !(nt in acts)) set([...path, days], renameKey(acts, time, nt)); },
        }),
        activityForm([...path, days, time], loc, { onRemove: () => commit(d => { delete getIn(d, [...path, days])[time]; }) }))),
      btn('+ godzina', () => commit(d => { const g = getIn(d, [...path, days]); let t = 8; while (`${String(t).padStart(2, '0')}:00` in g) t++; g[`${String(t).padStart(2, '0')}:00`] = newActivity(); }), { class: 'small' }))),
    btn('+ grupa dni', () => commit(d => { const s = getIn(d, path); const key = ['1234567', '12345', '67', '1', '2', '3', '4', '5', '6', '7'].find(k => !(k in s)); if (key) s[key] = {}; })));
}

// ---------------------------------------------------------------- conversations

const OPT_FIELDS = {
  condition: { label: 'Warunek (wymaga wiedzy)', def: '' },
  knowledge: { label: 'Daje wiedzę', def: {} },
  forget: { label: 'Zapomina wiedzę', def: '' },
  quest_id: { label: 'Rozpoczyna zadanie', def: 1 },
  milestone: { label: 'Aktywuje kamień milowy', def: '' },
  journal: { label: 'Dziennik (journal)', def: {} },
  special_event: { label: 'Zdarzenie specjalne', def: { type: 'pay_price' } },
};

export function conversationEditor(path) {
  const c = get(path);
  if (!isObj(c) || !Object.keys(c).length) {
    return h('div', null, h('p', { class: 'muted' }, 'Ta postać nie rozmawia.'), btn('+ Utwórz rozmowę', () => set(path, { greeting: 'Witaj!', options: [{ text: 'Do widzenia', response: 'Bywaj.' }], farewell: 'Do zobaczenia' })));
  }
  return h('div', { class: 'conv' },
    F('Powitanie (greeting)', [...path, 'greeting'], 'area'),
    optionsEditor(path, 0),
    'farewell' in c ? F('Pożegnanie (farewell)', [...path, 'farewell'], 'text') : null);
}

function optionsEditor(stepPath, depth) {
  const path = [...stepPath, 'options'];
  const opts = get(path) || [];
  const m = meta();
  const quests = (S.data.quests || []).map(q => ({ value: q.id, label: `${q.id}. ${q.name}` }));
  const milestones = Object.keys(S.data.milestones || {});
  return h('div', { class: 'options depth' + (depth % 4) },
    opts.map((o, i) => {
      const p = [...path, i];
      const extras = Object.keys(OPT_FIELDS).filter(k => !(k in o));
      const title = h('span', null,
        o.condition ? h('span', { class: 'badge cond', title: 'warunek' }, '🔒 ' + o.condition) : null,
        h('b', null, '„' + (o.text || '…') + '”'),
        o.quest_id !== undefined ? h('span', { class: 'badge q' }, '📜 ' + o.quest_id) : null,
        o.milestone ? h('span', { class: 'badge q' }, '🏁') : null,
        o.knowledge ? h('span', { class: 'badge k' }, '💡') : null,
        o.next_step ? h('span', { class: 'badge' }, `↳ ${(o.next_step.options || []).length}`) : null);
      return card(pathKey(p), title, () => h('div', { class: 'form' },
        F('Gracz mówi (text)', [...p, 'text'], 'area'),
        F('Odpowiedź (response)', [...p, 'response'], 'area'),
        'condition' in o ? optRow(p, 'condition', F(OPT_FIELDS.condition.label, [...p, 'condition'], 'text', { suggest: m.knowledge })) : null,
        'knowledge' in o ? optRow(p, 'knowledge', F(OPT_FIELDS.knowledge.label, [...p, 'knowledge'], 'kv', { keys: m.knowledge })) : null,
        'forget' in o ? optRow(p, 'forget', F(OPT_FIELDS.forget.label, [...p, 'forget'], 'text', { suggest: m.knowledge })) : null,
        'quest_id' in o ? optRow(p, 'quest_id', F(OPT_FIELDS.quest_id.label, [...p, 'quest_id'], 'select', { options: quests })) : null,
        'milestone' in o ? optRow(p, 'milestone', F(OPT_FIELDS.milestone.label, [...p, 'milestone'], 'select', { options: milestones })) : null,
        'journal' in o ? optRow(p, 'journal', F(OPT_FIELDS.journal.label, [...p, 'journal'], 'json')) : null,
        'special_event' in o ? optRow(p, 'special_event', F(OPT_FIELDS.special_event.label, [...p, 'special_event'], 'json')) : null,
        extras.length ? h('div', { class: 'row' }, selectField(null, extras.map(k => ({ value: k, label: OPT_FIELDS[k].label })),
          (k) => set([...p, k], structuredClone(OPT_FIELDS[k].def)), { empty: '+ dodaj pole…' })) : null,
        o.next_step
          ? h('div', { class: 'sub' }, h('h4', null, 'Dalsze opcje (next_step) ', iconBtn('🗑', 'usuń dalsze opcje', () => commit(d => { delete getIn(d, p).next_step; }), { class: 'danger' })), optionsEditor([...p, 'next_step'], depth + 1))
          : btn('+ dalsze opcje (next_step)', () => set([...p, 'next_step'], { options: [{ text: '…', response: '…' }] }), { class: 'small' }),
      ), {
        openSet: S.open, class: 'opt',
        actions: [
          i > 0 ? iconBtn('↑', 'W górę', () => commit(d => { const a = getIn(d, path); [a[i - 1], a[i]] = [a[i], a[i - 1]]; })) : null,
          i < opts.length - 1 ? iconBtn('↓', 'W dół', () => commit(d => { const a = getIn(d, path); [a[i + 1], a[i]] = [a[i], a[i + 1]]; })) : null,
          iconBtn('⧉', 'Duplikuj', () => commit(d => { const a = getIn(d, path); a.splice(i + 1, 0, structuredClone(a[i])); })),
          iconBtn('🗑', 'Usuń', () => commit(d => { getIn(d, path).splice(i, 1); }), { class: 'danger' }),
        ],
      });
    }),
    btn('+ opcja', () => commit(d => { const st = getIn(d, stepPath); (st.options ||= []).push({ text: 'Nowa opcja', response: '' }); }), { class: 'small' }));
}
const optRow = (p, key, el) => h('div', { class: 'optrow' }, el, iconBtn('×', 'usuń pole', () => commit(d => { delete getIn(d, p)[key]; })));

// ---------------------------------------------------------------- blueprints

export function blueprintList(path) {
  const list = get(path) || [];
  return h('div', { class: 'itemlist' },
    list.map((b, i) => card(pathKey([...path, i]), h('span', null, h('b', null, b.name), h('span', { class: 'badge t' }, b.type)), () => blueprintForm([...path, i]), {
      openSet: S.open, actions: [iconBtn('🗑', 'Usuń', () => commit(d => { getIn(d, path).splice(i, 1); }), { class: 'danger' })],
    })),
    btn('+ przepis', () => commit(d => { getIn(d, path).push(newBlueprint()); }), { class: 'small' }));
}
function blueprintForm(p) {
  return h('div', { class: 'form' },
    row(F('Nazwa', [...p, 'name']), F('Typ', [...p, 'type'], 'text', { class: 'short' }), F('Czas [s]', [...p, 'time'], 'num'), F('Liczba sztuk', [...p, 'number_of_items'], 'num')),
    F('Treść', [...p, 'content'], 'area'),
    row(F('Umiejętności', [...p, 'skills_needed'], 'kv', { keys: SKILLS }), F('Materiały (attr.material)', [...p, 'materials_needed'], 'kv')),
    F('Narzędzia (attr.tool)', [...p, 'tools_needed'], 'tags'),
    F('Urządzenia', [...p, 'utilities_needed'], 'json'),
    F('Opisy wykonania', [...p, 'action_descriptions'], 'lines'),
    h('div', { class: 'sub' }, h('h4', null, 'Wynik (resulting_item)'), itemForm([...p, 'resulting_item'])));
}

// ---------------------------------------------------------------- mobs

const MOB_KNOWN = new Set([...REQUIRED.npc, 'schedule']);

export function mobForm(path, kind, loc) {
  const mob = get(path);
  const m = meta();
  const L = S.data.world.locations[loc] || S.data.world.locations[0];
  const isNpc = kind !== 'player';
  const sec = (key, title, body, open) => card(pathKey(path) + '#' + key, title, body, { openSet: S.open, defaultOpen: open });
  const other = Object.keys(mob).filter(k => !MOB_KNOWN.has(k));
  const onSquare = (L.squares || []).find(s => s.x === mob.x && s.y === mob.y && s.z === mob.z);

  return h('div', { class: 'mobform' },
    h('div', { class: 'mobhead' },
      h('span', { class: 'avatar', style: { background: `hsl(${hue(mob.mob_id)} 55% 45%)` } }, (mob.name || '?')[0]),
      h('div', null, h('h2', null, mob.name), h('div', { class: 'muted' }, `mob_id ${mob.mob_id} · ${onSquare ? onSquare.name : 'poza mapą'} (${mob.x},${mob.y},${mob.z})`)),
      h('div', { class: 'grow' }),
      btn('🗺 Pokaż na mapie', () => go({ view: 'map', loc, x: mob.x, y: mob.y, z: mob.z }))),
    sec('basic', 'Podstawowe', () => h('div', { class: 'form' },
      row(F('Imię (name)', [...path, 'name']), F('Nazwa bazowa (base_name)', [...path, 'base_name'], 'text', { hint: 'używana w zadaniach „zabij”' }), F('mob_id', [...path, 'mob_id'], 'num', { class: 'xs' })),
      F('Aliasy', [...path, 'alias'], 'tags'),
      F('Opis', [...path, 'description'], 'area'),
      row(F('Rasa', [...path, 'race'], 'text', { suggest: m.races }), F('Profesja', [...path, 'proficiency']),
        F('Poziom', [...path, 'lvl'], 'num', { class: 'xs' }), F('Exp', [...path, 'exp'], 'num', { class: 'xs' }), F('Waga', [...path, 'weight'], 'num', { class: 'xs' }), F('Pieniądze', [...path, 'money'], 'num', { class: 'xs' })),
      row(field('Pozycja x / y / z', h('div', { class: 'row tight' }, ['x', 'y', 'z'].map(k => numField(mob[k], (v) => set([...path, k], v), { fid: pathKey([...path, k]), class: 'xs' })),
        S.map.sel ? btn(`← zaznaczone pole (${S.map.sel.x},${S.map.sel.y},${S.map.sel.z})`, () => commit(d => { const t = getIn(d, path); Object.assign(t, { x: S.map.sel.x, y: S.map.sel.y, z: S.map.sel.z }); }), { class: 'small' }) : null)),
      isNpc ? F('Obszar (area)', [...path, 'area'], 'select', { options: (L.areas || []).map(a => a.name), empty: '— brak —', emptyValue: '' }) : null),
      F('Przynależność (affiliation)', [...path, 'affiliation'], 'tags', { suggest: m.affiliations }),
      isNpc ? row(F('Można zabić', [...path, 'killable'], 'bool'), F('Pojedynek', [...path, 'can_duel'], 'bool'), F('Agresywny', [...path, 'is_aggressive'], 'bool'), F('Sojusznik', [...path, 'can_ally'], 'bool')) : null,
    ), true),
    sec('stats', 'Parametry, statystyki, umiejętności', () => h('div', { class: 'form' },
      h('div', { class: 'grid3' },
        F('Parametry (params)', [...path, 'params'], 'kv', { keys: PARAM_KEYS, numbers: true }),
        F('Statystyki (stats, 0–50)', [...path, 'stats'], 'kv', { keys: STAT_KEYS, numbers: true }),
        F('Umiejętności (skills)', [...path, 'skills'], 'kv', { keys: SKILLS, numbers: true })),
      isNpc ? F('Uczy (teacher_of)', [...path, 'teacher_of'], 'tags', { suggest: [...STAT_KEYS, ...SKILLS] }) : null)),
    sec('eq', `Ekwipunek (${(mob.equipment || []).length})`, () => itemList([...path, 'equipment']), true),
    sec('slots', 'Ubrane / w rękach (slots)', () => slotsEditor(path)),
    isNpc ? sec('trade', `Handel ${mob.can_trade ? '✓' : ''}`, () => h('div', { class: 'form' },
      F('Handluje (can_trade)', [...path, 'can_trade'], 'bool'),
      h('div', { class: 'sub' }, h('h4', null, 'Na sprzedaż (items_to_sell)'), itemList([...path, 'items_to_sell'])),
      F('Chce kupić (wants_to_buy)', [...path, 'wants_to_buy'], 'tags', { suggest: m.library.map(g => g.name) }))) : null,
    isNpc ? sec('conv', 'Rozmowa', () => conversationEditor([...path, 'conversations'])) : null,
    isNpc ? sec('act', 'Aktywności i harmonogram', () => h('div', { class: 'form' },
      h('h4', null, 'Bieżąca (current_activity)'), activityForm([...path, 'current_activity'], loc),
      h('h4', null, 'Następna (next_activity)'), activityForm([...path, 'next_activity'], loc),
      h('h4', null, 'Harmonogram (schedule)'), scheduleEditor([...path, 'schedule'], loc),
      F('Ścieżka (path)', [...path, 'path'], 'json', { compact: true }))) : null,
    sec('know', 'Wiedza i dziennik', () => h('div', { class: 'form' },
      F('Wiedza (knowledge)', [...path, 'knowledge'], 'kv', { keys: m.knowledge }),
      F('Dziennik (journal)', [...path, 'journal'], 'json'))),
    sec('bp', `Przepisy (${(mob.blueprints || []).length})`, () => blueprintList([...path, 'blueprints'])),
    other.length ? sec('other', 'Inne pola', () => h('div', { class: 'form' }, other.map(k => F(k, [...path, k], 'json')))) : null,
    sec('raw', 'Surowy JSON', () => jsonField(mob, (v) => set(path, v))));
}

function slotsEditor(path) {
  const slots = get([...path, 'slots']);
  if (!isObj(slots)) return jsonField(slots, (v) => set([...path, 'slots'], v));
  const eq = get([...path, 'equipment']) || [];
  const clip = S.clipboard?.kind === 'item' ? S.clipboard : null;
  return h('div', { class: 'slots' },
    Object.entries(slots).map(([slot, it]) => {
      const p = [...path, 'slots', slot];
      const filled = isObj(it) && Object.keys(it).length;
      const candidates = eq.map((x, i) => [x, i]).filter(([x]) => x?.attr?.body_part === slot);
      return h('div', { class: 'slot' },
        h('div', { class: 'slotname' }, slot),
        filled
          ? card(pathKey(p), itemTitle(it), () => itemForm(p), {
            openSet: S.open, actions: [
              iconBtn('⧉', 'Kopiuj', () => copy('item', it, it.name)),
              iconBtn('⤓', 'Zdejmij do ekwipunku', () => commit(d => { const mob = getIn(d, path); mob.equipment.push(mob.slots[slot]); mob.slots[slot] = {}; })),
              iconBtn('🗑', 'Usuń', () => set(p, {}), { class: 'danger' })],
          })
          : h('div', { class: 'row' }, h('span', { class: 'muted' }, 'pusty'),
            candidates.length ? selectField(null, candidates.map(([x, i]) => ({ value: i, label: x.name })), (i) => commit(d => { const mob = getIn(d, path); mob.slots[slot] = mob.equipment.splice(i, 1)[0]; }), { empty: 'załóż z ekwipunku…' }) : null,
            clip ? btn(`📋 Wklej „${clip.label}”`, () => set(p, structuredClone(clip.value)), { class: 'small' }) : null));
    }));
}

export { itemTitle, stripAmount };
