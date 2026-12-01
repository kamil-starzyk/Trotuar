import { h, btn, iconBtn, field, textField, numField, selectField, jsonField, card, modal, toast, hue } from './ui.js';
import { S, set, get, commit, copy, go, render } from './state.js';
import {
  DIRS, getIn, pathKey, isObj, squareIndex, walkMobs, newSquare, newNpc, newQuest, nextMobId, OBJECTIVE_TYPES,
  MILESTONE_CONDITIONS, MILESTONE_ACTIONS,
} from './model.js';
import { F, meta, itemList, itemForm, utilityList, mobForm, itemTitle } from './editors.js';

const LOC = () => S.nav.loc ?? 0;
const locPath = (li) => ['world', 'locations', li];

// ================================================================= MAP

const CELL = 96, GAP = 24;

function layerInfo(L) {
  const zs = [...new Set((L.squares || []).map(s => s.z))].sort((a, b) => a - b);
  if (!zs.length) zs.push(L.ground_level ?? 0);
  const xs = L.squares.map(s => s.x), ys = L.squares.map(s => s.y);
  const b = xs.length
    ? { minX: Math.min(...xs) - 1, maxX: Math.max(...xs) + 1, minY: Math.min(...ys) - 1, maxY: Math.max(...ys) + 1 }
    : { minX: -1, maxX: 3, minY: -1, maxY: 3 };
  return { zs, ...b };
}

export function mapView() {
  const li = LOC();
  const L = S.data.world.locations[li];
  if (!L) return h('div', { class: 'pad' }, 'Brak lokacji');
  const info = layerInfo(L);
  if (S.map.z === null || S.map.z === undefined || S.map.locFor !== li) {
    S.map.z = S.map.sel?.z ?? (li === 0 && S.data.player ? S.data.player.z : info.zs[0]);
    S.map.locFor = li;
  }
  const z = S.map.z;
  const index = new Map(L.squares.map((s, i) => [`${s.x},${s.y},${s.z}`, i]));
  const at = (x, y, zz) => { const i = index.get(`${x},${y},${zz}`); return i === undefined ? null : { s: L.squares[i], i }; };

  return h('div', { class: 'mapview' },
    h('div', { class: 'layers' }, layerStack(L, info, at), layerButtons(L, info)),
    h('div', { class: 'mapmain' }, mapToolbar(L, li), h('div', { class: 'mapscroll', 'data-scroll': 'map' }, grid(L, li, info, z, at))),
    h('div', { class: 'inspector', 'data-scroll': 'inspector' }, inspector(L, li, at)));
}

function mapToolbar(L, li) {
  const locs = S.data.world.locations;
  return h('div', { class: 'toolbar' },
    locs.length > 1 ? selectField(li, locs.map((l, i) => ({ value: i, label: l.name })), (i) => go({ view: 'map', loc: i })) : h('b', { class: 'locname' }, L.name),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.map.onion, onchange: (e) => { S.map.onion = e.target.checked; render(); } }), 'cień warstwy niżej'),
    h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.map.showMobs, onchange: (e) => { S.map.showMobs = e.target.checked; render(); } }), 'postacie'),
    h('span', { class: 'sep' }),
    h('span', { class: 'flabel' }, 'Obszar:'),
    selectField(S.map.area, (L.areas || []).map(a => a.name), (v) => { S.map.area = v; if (!v) S.map.paint = false; render(); }, { empty: '— żaden —', emptyValue: null }),
    S.map.area ? h('label', { class: 'chk paint ' + (S.map.paint ? 'on' : '') }, h('input', { type: 'checkbox', checked: S.map.paint, onchange: (e) => { S.map.paint = e.target.checked; render(); } }), '🖌 maluj obszar (klik = dodaj/usuń pole)') : null,
    h('span', { class: 'grow' }),
    h('span', { class: 'muted small' }, 'klik w łącznik = wyjście w obie strony · strzałki = ruch · PgUp/PgDn = warstwa'));
}

// ---- the 3D stack of layers
function layerStack(L, info, at) {
  const cs = 11; // mini cell size
  const W = (info.maxX - info.minX + 1) * cs, H = (info.maxY - info.minY + 1) * cs;
  const zmin = info.zs[0];
  const LG = 46; // gap between layers
  const sel = S.map.sel;
  const planes = info.zs.map(z => {
    const cells = L.squares.filter(s => s.z === z).map(s => {
      const isSel = sel && sel.x === s.x && sel.y === s.y && sel.z === s.z;
      const shaft = (s.exits || []).includes('u') ? h('div', { class: 'shaft ' + (at(s.x, s.y, z + 1) ? '' : 'broken'), style: { height: LG + 'px' } }) : null;
      return h('div', {
        class: 'mini' + (isSel ? ' sel' : '') + (S.map.area && inArea(L, S.map.area, s) ? ' area' : ''),
        style: { left: (s.x - info.minX) * cs + 'px', top: (s.y - info.minY) * cs + 'px', width: cs - 1 + 'px', height: cs - 1 + 'px' },
        title: `${s.name} (${s.x},${s.y},${s.z})`,
      }, shaft);
    });
    return h('div', {
      class: 'plane' + (z === S.map.z ? ' active' : ''),
      style: { width: W + 'px', height: H + 'px', transform: `translateZ(${(z - zmin) * LG}px)` },
      onclick: () => { S.map.z = z; render(); },
      'data-z': z,
    }, cells);
  });
  const height = H * 0.55 + (info.zs.length - 1) * LG * 0.6 + 60;
  return h('div', { class: 'stack', style: { height: Math.max(160, height) + 'px' } },
    h('div', { class: 'stack-inner', style: { width: W + 'px', height: H + 'px' } }, planes));
}

function layerButtons(L, info) {
  return h('div', { class: 'layerbtns' },
    [...info.zs].reverse().map(z => {
      const n = L.squares.filter(s => s.z === z).length;
      return h('button', {
        type: 'button', class: 'layerbtn' + (z === S.map.z ? ' on' : ''),
        onclick: () => { S.map.z = z; render(); },
        onmouseenter: () => document.querySelector(`.plane[data-z="${z}"]`)?.classList.add('hover'),
        onmouseleave: () => document.querySelector(`.plane[data-z="${z}"]`)?.classList.remove('hover'),
      }, h('b', null, `z = ${z}`), h('span', { class: 'muted' }, ` ${n} pól`), z === L.ground_level ? h('span', { class: 'badge' }, 'ground_level') : null);
    }),
    btn('+ nowa warstwa nad', () => { S.map.z = info.zs[info.zs.length - 1] + 1; S.map.sel = null; render(); }, { class: 'small' }),
    btn('+ nowa warstwa pod', () => { S.map.z = info.zs[0] - 1; S.map.sel = null; render(); }, { class: 'small' }));
}

const inArea = (L, name, s) => {
  const a = (L.areas || []).find(a => a.name === name);
  return a && (a.squares || []).some(c => c.x === s.x && c.y === s.y && c.z === s.z);
};

// ---- the 2D grid of the active layer
function grid(L, li, info, z, at) {
  const cols = info.maxX - info.minX + 1, rows = info.maxY - info.minY + 1;
  const px = (x) => (x - info.minX) * (CELL + GAP) + GAP / 2;
  const py = (y) => (y - info.minY) * (CELL + GAP) + GAP / 2;
  const els = [];
  const sel = S.map.sel;
  const mobsAt = new Map();
  if (S.map.showMobs) {
    for (const { mob, kind, loc } of walkMobs(S.data)) {
      if (kind === 'passenger' || loc !== li) continue;
      const k = `${mob.x},${mob.y},${mob.z}`;
      if (!mobsAt.has(k)) mobsAt.set(k, []);
      mobsAt.get(k).push({ mob, kind });
    }
  }
  const area = S.map.area ? (L.areas || []).find(a => a.name === S.map.area) : null;
  const passages = L.secret_passages || [];

  for (let y = info.minY; y <= info.maxY; y++) for (let x = info.minX; x <= info.maxX; x++) {
    const here = at(x, y, z);
    const isSel = sel && sel.x === x && sel.y === y && sel.z === z;
    const style = { left: px(x) + 'px', top: py(y) + 'px', width: CELL + 'px', height: CELL + 'px' };
    const click = () => {
      if (S.map.paint && area && here) return toggleArea(li, area.name, here.s);
      S.map.sel = { x, y, z }; render();
    };
    if (!here) {
      const below = S.map.onion ? at(x, y, z - 1) : null;
      els.push(h('div', { class: 'cell empty' + (isSel ? ' sel' : '') + (below ? ' ghost' : ''), style, onclick: click, title: `(${x},${y},${z}) – puste` },
        below ? h('span', { class: 'ghostname' }, below.s.name) : h('span', { class: 'plus' }, '+')));
      continue;
    }
    const s = here.s;
    const ex = s.exits || [];
    const mobs = mobsAt.get(`${x},${y},${z}`) || [];
    const prob = S.problems.filter(p => p.nav?.view === 'map' && p.nav.x === x && p.nav.y === y && p.nav.z === z && p.nav.loc === li);
    const inA = area && (area.squares || []).some(c => c.x === x && c.y === y && c.z === z);
    const isRef = area && area.reference_coordinate && area.reference_coordinate.x === x && area.reference_coordinate.y === y && area.reference_coordinate.z === z;
    const vMark = (dir) => {
      if (!ex.includes(dir)) return null;
      const t = at(x, y, z + DIRS[dir].dz);
      return h('span', {
        class: 'vexit ' + (t ? '' : 'broken'), title: t ? `${dir === 'u' ? 'w górę' : 'w dół'} → ${t.s.name}` : 'prowadzi donikąd!',
        onclick: (e) => { e.stopPropagation(); S.map.z = z + DIRS[dir].dz; S.map.sel = { x, y, z: S.map.z }; render(); },
      }, dir === 'u' ? '▲' : '▼');
    };
    const secret = passages.filter(p => p.x === x && p.y === y && p.z === z);
    els.push(h('div', {
      class: 'cell' + (isSel ? ' sel' : '') + (inA ? ' inarea' : '') + (prob.some(p => p.level === 'error') ? ' err' : prob.length ? ' warn' : ''),
      style, onclick: click, title: `${s.name} (${x},${y},${z})\n${s.description}`,
    },
    h('div', { class: 'cname' }, s.name),
    h('div', { class: 'cfoot' },
      s.items?.length ? h('span', { class: 'chip', title: s.items.map(i => i.name).join(', ') }, '📦' + s.items.length) : null,
      s.utilities?.length ? h('span', { class: 'chip', title: s.utilities.map(u => u.name).join(', ') }, '⚙' + s.utilities.length) : null,
      secret.length ? h('span', { class: 'chip', title: secret.map(p => `tajne przejście ${p.direction}: ${p.condition}`).join('\n') }, '🗝') : null,
      h('span', { class: 'grow' }), vMark('u'), vMark('d')),
    mobs.length ? h('div', { class: 'mobs' }, mobs.map(({ mob, kind }) => h('span', {
      class: 'mobdot' + (kind === 'player' ? ' player' : ''), title: mob.name,
      style: kind === 'player' ? null : { background: `hsl(${hue(mob.mob_id)} 55% 45%)` },
      onclick: (e) => { e.stopPropagation(); go(kind === 'player' ? { view: 'player' } : { view: 'mobs', loc: li, mobId: mob.mob_id }); },
    }, kind === 'player' ? '★' : (mob.name || '?')[0]))) : null,
    isRef ? h('span', { class: 'refmark', title: 'reference_coordinate obszaru' }, '◎') : null,
    h('span', { class: 'coord' }, `${x},${y}`)));
  }

  // connectors between horizontally / vertically adjacent cells
  const conn = (ax, ay, bx, by, dir) => {
    const a = at(ax, ay, z), b = at(bx, by, z);
    if (!a && !b) return;
    const opp = DIRS[dir].opp;
    const ab = a && (a.s.exits || []).includes(dir), ba = b && (b.s.exits || []).includes(opp);
    const secretAB = passages.some(p => p.x === ax && p.y === ay && p.z === z && p.direction === dir) || passages.some(p => p.x === bx && p.y === by && p.z === z && p.direction === opp);
    let state = 'none';
    if ((ab && !b) || (ba && !a)) state = 'broken';
    else if (ab && ba) state = 'both';
    else if (ab || ba) state = 'oneway';
    if (state === 'none' && (!a || !b) && !secretAB) return;
    const horiz = dir === 'e';
    const style = horiz
      ? { left: px(ax) + CELL + 'px', top: py(ay) + CELL / 2 - 9 + 'px', width: GAP + 'px', height: '18px' }
      : { left: px(ax) + CELL / 2 - 9 + 'px', top: py(ay) + CELL + 'px', width: '18px', height: GAP + 'px' };
    const arrow = state === 'oneway' ? (horiz ? (ab ? '→' : '←') : (ab ? '↓' : '↑')) : state === 'broken' ? '✕' : '';
    els.push(h('div', {
      class: `conn ${horiz ? 'h' : 'v'} ${state}${secretAB ? ' secret' : ''}`, style,
      title: { none: 'kliknij: połącz w obie strony', both: 'przejście w obie strony – kliknij aby usunąć', oneway: 'jednokierunkowe – kliknij aby zrobić dwukierunkowe', broken: 'wyjście prowadzi donikąd – kliknij aby usunąć' }[state] + (secretAB ? '\n(tu jest tajne przejście)' : ''),
      onclick: () => commit(d => {
        const sq = d.world.locations[LOC()].squares;
        const A = a ? sq[a.i] : null, B = b ? sq[b.i] : null;
        const rm = (s, dd) => { if (s) s.exits = s.exits.filter(e => e !== dd); };
        const add = (s, dd) => { if (s && !s.exits.includes(dd)) s.exits.push(dd); };
        if (state === 'none' || state === 'oneway') { add(A, dir); add(B, opp); } else { rm(A, dir); rm(B, opp); }
      }),
    }, arrow));
  };
  for (let y = info.minY; y <= info.maxY; y++) for (let x = info.minX; x <= info.maxX; x++) {
    if (x < info.maxX) conn(x, y, x + 1, y, 'e');
    if (y < info.maxY) conn(x, y, x, y + 1, 's');
  }
  return h('div', { class: 'grid', style: { width: cols * (CELL + GAP) + 'px', height: rows * (CELL + GAP) + 'px' } }, els);
}

function toggleArea(li, name, s) {
  commit(d => {
    const a = d.world.locations[li].areas.find(a => a.name === name);
    const i = a.squares.findIndex(c => c.x === s.x && c.y === s.y && c.z === s.z);
    if (i >= 0) a.squares.splice(i, 1); else a.squares.push({ x: s.x, y: s.y, z: s.z });
  });
}

// ---- right panel
function inspector(L, li, at) {
  const sel = S.map.sel;
  if (sel && sel.z === S.map.z) {
    const here = at(sel.x, sel.y, sel.z);
    if (here) return squareEditor(L, li, here.i);
    return emptyCell(L, li, sel, at);
  }
  return locationEditor(L, li);
}

function emptyCell(L, li, sel, at) {
  const nbrs = ['n', 'e', 's', 'w'].map(d => [d, at(sel.x + DIRS[d].dx, sel.y + DIRS[d].dy, sel.z)]).filter(([, t]) => t);
  if (S.map.connect === undefined) S.map.connect = true;
  return h('div', { class: 'pad' },
    h('h2', null, `Puste miejsce (${sel.x}, ${sel.y}, ${sel.z})`),
    nbrs.length ? h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked: S.map.connect, onchange: (e) => { S.map.connect = e.target.checked; } }),
      `połącz z sąsiadami: ${nbrs.map(([, t]) => t.s.name).join(', ')}`) : null,
    h('div', { class: 'addbar' }, btn('+ Utwórz pole', () => commit(d => {
      const Ld = d.world.locations[li];
      const s = newSquare(sel.x, sel.y, sel.z);
      if (S.map.connect) for (const [dir, t] of nbrs) { s.exits.push(dir); const o = Ld.squares[t.i]; if (!o.exits.includes(DIRS[dir].opp)) o.exits.push(DIRS[dir].opp); }
      Ld.squares.push(s);
    }), { class: 'primary' })),
    h('p', { class: 'muted small' }, 'Nowe pole jest dopisywane na końcu listy squares, więc w pliku pojawi się tylko ten jeden blok.'));
}

function squareEditor(L, li, si) {
  const p = [...locPath(li), 'squares', si];
  const s = L.squares[si];
  const preview = [s.description, ...(s.utilities || []).map(u => u.square_description).filter(Boolean)].join(' ');
  const mobsHere = L.mobs.filter(m => m.x === s.x && m.y === s.y && m.z === s.z);
  const playerHere = li === 0 && S.data.player.x === s.x && S.data.player.y === s.y && S.data.player.z === s.z;
  const passages = (L.secret_passages || []).map((ps, i) => [ps, i]).filter(([ps]) => ps.x === s.x && ps.y === s.y && ps.z === s.z);
  const probs = S.problems.filter(x => x.nav?.view === 'map' && x.nav.loc === li && x.nav.x === s.x && x.nav.y === s.y && x.nav.z === s.z);
  const sec = (k, t, body, open = true) => card(pathKey(p) + '#' + k, t, body, { openSet: S.open, defaultOpen: open });

  return h('div', { class: 'pad square' },
    h('div', { class: 'row' }, h('h2', { class: 'grow' }, s.name, h('span', { class: 'muted' }, `  (${s.x}, ${s.y}, ${s.z})`)),
      iconBtn('🗑', 'Usuń pole', () => deleteSquare(li, si), { class: 'danger' })),
    probs.length ? h('div', { class: 'probs' }, probs.map(x => h('div', { class: 'prob ' + x.level }, x.msg))) : null,
    F('Nazwa', [...p, 'name']),
    F('Opis', [...p, 'description'], 'area'),
    s.utilities?.some(u => u.square_description) ? h('div', { class: 'preview' }, h('span', { class: 'flabel' }, 'W grze (opis + doklejki urządzeń):'), preview) : null,
    field('Wyjścia', exitsEditor(L, li, si)),
    sec('mobs', `Postacie tutaj (${mobsHere.length + (playerHere ? 1 : 0)})`, () => h('div', null,
      playerHere ? h('div', { class: 'moblink' }, h('span', { class: 'mobdot player' }, '★'), btn('Gracz – ' + S.data.player.name, () => go({ view: 'player' }), { class: 'link' })) : null,
      mobsHere.map(m => h('div', { class: 'moblink' }, h('span', { class: 'mobdot', style: { background: `hsl(${hue(m.mob_id)} 55% 45%)` } }, m.name[0]),
        btn(m.name, () => go({ view: 'mobs', loc: li, mobId: m.mob_id }), { class: 'link' }), h('span', { class: 'muted small' }, ` #${m.mob_id}`))),
      h('div', { class: 'addbar' },
        selectField(null, L.mobs.filter(m => !mobsHere.includes(m)).map(m => ({ value: m.mob_id, label: m.name })),
          (id) => commit(d => { const m = d.world.locations[li].mobs.find(m => m.mob_id === id); Object.assign(m, { x: s.x, y: s.y, z: s.z }); }), { empty: 'przenieś tu postać…' }),
        btn('+ nowa postać tutaj', () => { let id; commit(d => { id = nextMobId(d); d.world.locations[li].mobs.push(newNpc(id, s.x, s.y, s.z)); }); go({ view: 'mobs', loc: li, mobId: id }); }),
        S.clipboard?.kind === 'mob' ? btn(`📋 Wklej „${S.clipboard.label}”`, () => commit(d => { const m = structuredClone(S.clipboard.value); m.mob_id = nextMobId(d); Object.assign(m, { x: s.x, y: s.y, z: s.z }); d.world.locations[li].mobs.push(m); }), { class: 'primary' }) : null))),
    sec('items', `Przedmioty na ziemi (${s.items?.length || 0})`, () => itemList([...p, 'items'])),
    sec('utils', `Urządzenia / obiekty (${s.utilities?.length || 0})`, () => utilityList(p)),
    (L.areas || []).length ? sec('areas', 'Obszary', () => h('div', { class: 'row wrap' }, L.areas.map(a => h('label', { class: 'chk' },
      h('input', { type: 'checkbox', checked: (a.squares || []).some(c => c.x === s.x && c.y === s.y && c.z === s.z), onchange: () => toggleArea(li, a.name, s) }), a.name))), false) : null,
    sec('secret', `Tajne przejścia stąd (${passages.length})`, () => h('div', null,
      passages.map(([ps, i]) => h('div', { class: 'row' },
        F('Kierunek', [...locPath(li), 'secret_passages', i, 'direction'], 'select', { options: Object.keys(DIRS) }),
        F('Wymagana wiedza (condition)', [...locPath(li), 'secret_passages', i, 'condition'], 'text', { suggest: meta().knowledge }),
        iconBtn('🗑', 'usuń', () => commit(d => { d.world.locations[li].secret_passages.splice(i, 1); }), { class: 'danger' }))),
      btn('+ tajne przejście', () => commit(d => { d.world.locations[li].secret_passages.push({ x: s.x, y: s.y, z: s.z, direction: 'n', condition: '' }); }), { class: 'small' })), false),
    sec('raw', 'Surowy JSON pola', () => jsonField(s, (v) => set(p, v)), false));
}

function exitsEditor(L, li, si) {
  const s = L.squares[si];
  if (S.map.twoWay === undefined) S.map.twoWay = true;
  const ex = s.exits || [];
  return h('div', null,
    h('div', { class: 'exits' }, Object.entries(DIRS).map(([dir, d]) => {
      const ti = squareIndex(L, s.x + d.dx, s.y + d.dy, s.z + d.dz);
      const t = ti >= 0 ? L.squares[ti] : null;
      const on = ex.includes(dir);
      const back = t && (t.exits || []).includes(d.opp);
      const cls = on ? (t ? (back ? 'on' : 'on oneway') : 'on broken') : (t ? 'avail' : 'off');
      return h('button', {
        type: 'button', class: 'exit ' + cls,
        title: `${d.label}: ${t ? t.name : 'brak pola'}${on && t && !back ? ' (jednokierunkowe)' : ''}`,
        onclick: () => commit(dd => {
          const sq = dd.world.locations[li].squares;
          const A = sq[si];
          if (on) A.exits = A.exits.filter(e => e !== dir); else A.exits.push(dir);
          if (S.map.twoWay && ti >= 0) {
            const B = sq[ti];
            if (on) B.exits = B.exits.filter(e => e !== d.opp); else if (!B.exits.includes(d.opp)) B.exits.push(d.opp);
          }
        }),
      }, h('b', null, dir), h('small', null, t ? t.name : '—'));
    })),
    h('label', { class: 'chk small' }, h('input', { type: 'checkbox', checked: S.map.twoWay, onchange: (e) => { S.map.twoWay = e.target.checked; } }), 'zmieniaj też wyjście powrotne sąsiada'));
}

function deleteSquare(li, si) {
  const s = S.data.world.locations[li].squares[si];
  if (!confirm(`Usunąć pole „${s.name}” (${s.x},${s.y},${s.z})?\nWyjścia sąsiadów prowadzące tutaj i wpisy w obszarach też zostaną usunięte.`)) return;
  commit(d => {
    const L = d.world.locations[li];
    for (const [dir, dd] of Object.entries(DIRS)) {
      const ti = squareIndex(L, s.x + dd.dx, s.y + dd.dy, s.z + dd.dz);
      if (ti >= 0 && L.squares[ti].exits.includes(dd.opp)) L.squares[ti].exits = L.squares[ti].exits.filter(e => e !== dd.opp);
    }
    for (const a of L.areas || []) {
      const i = a.squares.findIndex(c => c.x === s.x && c.y === s.y && c.z === s.z);
      if (i >= 0) a.squares.splice(i, 1);
    }
    L.squares.splice(si, 1);
  });
  S.map.sel = null;
}

function locationEditor(L, li) {
  const p = locPath(li);
  const sel = S.map.sel;
  return h('div', { class: 'pad' },
    h('h2', null, 'Lokacja: ', L.name),
    h('p', { class: 'muted small' }, 'Kliknij pole na mapie, aby je edytować, albo puste miejsce, aby dodać nowe.'),
    F('Nazwa', [...p, 'name']),
    F('Opis', [...p, 'description'], 'area'),
    h('div', { class: 'row' }, F('size_x', [...p, 'size_x'], 'num', { class: 'xs' }), F('size_y', [...p, 'size_y'], 'num', { class: 'xs' }), F('size_z', [...p, 'size_z'], 'num', { class: 'xs' }), F('ground_level', [...p, 'ground_level'], 'num', { class: 'xs' })),
    card('areas' + li, `Obszary (${(L.areas || []).length})`, () => h('div', null,
      (L.areas || []).map((a, ai) => h('div', { class: 'areacard' },
        h('div', { class: 'row' },
          textField(a.name, (v) => renameArea(li, a.name, v), { fid: `area-name-${ai}` }),
          h('span', { class: 'muted small' }, `${a.squares.length} pól · ref (${a.reference_coordinate?.x},${a.reference_coordinate?.y},${a.reference_coordinate?.z})`),
          btn('🖌 maluj', () => { S.map.area = a.name; S.map.paint = true; render(); }, { class: 'small' }),
          sel ? btn('◎ = zaznaczone', () => set([...p, 'areas', ai, 'reference_coordinate'], { x: sel.x, y: sel.y, z: sel.z }), { class: 'small', title: 'ustaw reference_coordinate na zaznaczone pole' }) : null,
          iconBtn('🗑', 'usuń obszar', () => { if (confirm('Usunąć obszar ' + a.name + '?')) commit(d => { d.world.locations[li].areas.splice(ai, 1); }); }, { class: 'danger' })))),
      btn('+ obszar', () => commit(d => {
        const Ld = d.world.locations[li]; let n = 1; while (Ld.areas.some(a => a.name === 'Obszar ' + n)) n++;
        const c = sel || { x: Ld.squares[0].x, y: Ld.squares[0].y, z: Ld.squares[0].z };
        Ld.areas.push({ name: 'Obszar ' + n, reference_coordinate: { x: c.x, y: c.y, z: c.z }, squares: [{ x: c.x, y: c.y, z: c.z }] });
      }), { class: 'small' })), { openSet: S.open, defaultOpen: true }),
    card('passages' + li, `Wszystkie tajne przejścia (${(L.secret_passages || []).length})`, () => h('div', null,
      (L.secret_passages || []).map(ps => h('div', { class: 'moblink' }, btn(`(${ps.x},${ps.y},${ps.z}) ${ps.direction} – „${ps.condition}”`, () => go({ view: 'map', loc: li, x: ps.x, y: ps.y, z: ps.z }), { class: 'link' })))), { openSet: S.open }));
}

function renameArea(li, oldName, newName) {
  newName = newName.trim();
  if (!newName || newName === oldName) return;
  commit(d => {
    const L = d.world.locations[li];
    if (L.areas.some(a => a.name === newName)) { toast('Taki obszar już istnieje', 'error'); return false; }
    L.areas.find(a => a.name === oldName).name = newName;
    // keep references consistent
    for (const m of L.mobs) {
      if (m.area === oldName) m.area = newName;
      for (const a of [m.current_activity, m.next_activity, ...Object.values(m.schedule || {}).flatMap(g => Object.values(g || {}))]) if (isObj(a) && a.area === oldName) a.area = newName;
    }
  });
  if (S.map.area === oldName) S.map.area = newName;
}

// ================================================================= MOBS

export function mobsView() {
  const li = LOC();
  const L = S.data.world.locations[li];
  const q = (S.mobFilter || '').toLowerCase();
  const id = S.nav.mobId ?? L.mobs[0]?.mob_id;
  const mi = L.mobs.findIndex(m => m.mob_id === id);
  const list = L.mobs.map((m, i) => [m, i]).filter(([m]) => !q || `${m.name} ${m.base_name} ${m.proficiency} ${m.mob_id}`.toLowerCase().includes(q));
  return h('div', { class: 'split' },
    h('div', { class: 'listpane', 'data-scroll': 'moblist' },
      h('input', { class: 'search', placeholder: 'Szukaj postaci…', value: S.mobFilter || '', fid: 'mobsearch', oninput: (e) => { S.mobFilter = e.target.value; render(); } }),
      list.map(([m]) => {
        const sq = L.squares.find(s => s.x === m.x && s.y === m.y && s.z === m.z);
        const nprob = S.problems.filter(p => p.nav?.view === 'mobs' && p.nav.mobId === m.mob_id && p.nav.loc === li).length;
        return h('button', { type: 'button', class: 'listitem' + (m.mob_id === id ? ' on' : ''), onclick: () => go({ view: 'mobs', loc: li, mobId: m.mob_id }) },
          h('span', { class: 'mobdot', style: { background: `hsl(${hue(m.mob_id)} 55% 45%)` } }, (m.name || '?')[0]),
          h('span', { class: 'grow' }, h('b', null, m.name), h('br'), h('span', { class: 'muted small' }, `#${m.mob_id} · ${sq ? sq.name : '–'}`)),
          nprob ? h('span', { class: 'badge warn' }, nprob) : null);
      }),
      h('div', { class: 'addbar' },
        btn('+ Nowa', () => { let nid; commit(d => { nid = nextMobId(d); const p = d.player; const s = S.map.sel || { x: p.x, y: p.y, z: p.z }; d.world.locations[li].mobs.push(newNpc(nid, s.x, s.y, s.z)); }); go({ view: 'mobs', loc: li, mobId: nid }); }),
        mi >= 0 ? btn('Duplikuj', () => { let nid; commit(d => { nid = nextMobId(d); const c = structuredClone(d.world.locations[li].mobs[mi]); c.mob_id = nid; c.name += ' (kopia)'; d.world.locations[li].mobs.splice(mi + 1, 0, c); }); go({ view: 'mobs', loc: li, mobId: nid }); }) : null,
        mi >= 0 ? btn('Kopiuj', () => copy('mob', L.mobs[mi], L.mobs[mi].name), { title: 'skopiuj, potem wklej na dowolnym polu mapy' }) : null,
        mi >= 0 ? btn('Usuń', () => { if (confirm(`Usunąć postać „${L.mobs[mi].name}”?`)) { commit(d => { d.world.locations[li].mobs.splice(mi, 1); }); S.nav.mobId = undefined; } }, { class: 'danger' }) : null)),
    h('div', { class: 'detail', 'data-scroll': 'mobdetail' }, mi >= 0 ? mobForm([...locPath(li), 'mobs', mi], 'npc', li) : h('p', { class: 'pad muted' }, 'Wybierz postać')));
}

export function playerView() {
  return h('div', { class: 'detail full', 'data-scroll': 'player' }, mobForm(['player'], 'player', 0));
}

// ================================================================= ITEM LIBRARY

export function itemsView() {
  const lib = meta().library;
  const q = (S.itemFilter || '').toLowerCase();
  const typ = S.itemType || '';
  const groups = lib.filter(g => (!q || g.name.toLowerCase().includes(q) || g.variants.some(v => (v.item.alias || []).join(' ').toLowerCase().includes(q)))
    && (!typ || g.variants.some(v => v.item.type === typ)));
  return h('div', { class: 'detail full', 'data-scroll': 'items' },
    h('div', { class: 'pad' },
      h('h2', null, 'Biblioteka przedmiotów'),
      h('p', { class: 'muted' }, 'Wszystkie przedmioty, które występują gdziekolwiek w pliku (ekwipunek, sloty, sprzedaż, ziemia, skrzynie, przepisy). „Kopiuj” zapamiętuje przedmiot, a „📋 Wklej” pojawia się przy każdej liście przedmiotów.'),
      h('div', { class: 'row' },
        h('input', { class: 'search', placeholder: 'Szukaj po nazwie lub aliasie…', value: S.itemFilter || '', fid: 'itemsearch', oninput: (e) => { S.itemFilter = e.target.value; render(); } }),
        selectField(typ, meta().types, (v) => { S.itemType = v || ''; render(); }, { empty: 'wszystkie typy', emptyValue: '' }),
        h('span', { class: 'muted' }, `${groups.length} / ${lib.length}`)),
      groups.map(g => card('lib:' + g.name, h('span', null, h('b', null, g.name),
        h('span', { class: 'badge t' }, [...new Set(g.variants.map(v => v.item.type))].join('/')),
        h('span', { class: 'badge' }, `${g.variants.reduce((n, v) => n + v.occurrences.length, 0)}×`),
        g.variants.length > 1 ? h('span', { class: 'badge warn' }, `${g.variants.length} różne definicje`) : null),
      () => h('div', null, g.variants.map((v, vi) => h('div', { class: 'variant' },
        g.variants.length > 1 ? h('h4', null, `Wariant ${vi + 1}`) : null,
        h('div', { class: 'row wrap' },
          btn('⧉ Kopiuj', () => copy('item', v.item, v.item.name), { class: 'primary' }),
          g.variants.length > 1 ? btn('Użyj tej wersji wszędzie', () => unifyVariant(g, v)) : null),
        h('div', { class: 'occ' }, h('span', { class: 'flabel' }, 'Występuje w:'), v.occurrences.map(o => btn(o.where + (o.item.attr?.amount > 1 ? ` (×${o.item.attr.amount})` : ''), () => go(o.nav), { class: 'link' }))),
        card('libedit:' + g.name + vi, v.occurrences.length > 1 ? `Edytuj wszystkie ${v.occurrences.length} kopie` : 'Edytuj',
          () => itemForm(v.occurrences[0].path, { sync: v.occurrences.slice(1).map(o => o.path) }), { openSet: S.open })))),
      { openSet: S.open, defaultOpen: !!q && groups.length <= 3 }))));
}

function unifyVariant(g, v) {
  const n = g.variants.filter(x => x !== v).reduce((s, x) => s + x.occurrences.length, 0);
  if (!confirm(`Zastąpić ${n} kopii „${g.name}” tą wersją? (ilości zostaną zachowane)`)) return;
  commit(d => {
    for (const other of g.variants) if (other !== v) for (const o of other.occurrences) {
      const nv = structuredClone(v.item);
      const amt = getIn(d, o.path)?.attr?.amount;
      if (amt !== undefined && isObj(nv.attr)) nv.attr.amount = amt;
      const parent = getIn(d, o.path.slice(0, -1));
      parent[o.path[o.path.length - 1]] = nv;
    }
  });
}

// ================================================================= QUESTS

export function questsView() {
  const quests = S.data.quests || [];
  const idx = Math.min(S.nav.idx ?? 0, quests.length - 1);
  const m = meta();
  const p = ['quests', idx];
  const q = quests[idx];
  return h('div', { class: 'split' },
    h('div', { class: 'listpane' },
      quests.map((x, i) => h('button', { type: 'button', class: 'listitem' + (i === idx ? ' on' : ''), onclick: () => go({ view: 'quests', idx: i }) },
        h('span', { class: 'badge' }, x.id), h('b', { class: 'grow' }, x.name))),
      h('div', { class: 'addbar' }, btn('+ Nowe zadanie', () => { commit(d => { d.quests.push(newQuest(Math.max(0, ...d.quests.map(q => q.id)) + 1)); }); go({ view: 'quests', idx: quests.length }); }),
        q ? btn('Usuń', () => { if (confirm('Usunąć zadanie ' + q.name + '?')) commit(d => { d.quests.splice(idx, 1); }); }, { class: 'danger' }) : null)),
    h('div', { class: 'detail', 'data-scroll': 'quest' }, q ? h('div', { class: 'pad form' },
      h('div', { class: 'row' }, F('id', [...p, 'id'], 'num', { class: 'xs' }), F('Nazwa', [...p, 'name']), F('Status', [...p, 'status'], 'select', { options: [{ value: 0, label: '0 – nie podjęte' }, { value: 1, label: '1 – aktywne' }, { value: 2, label: '2 – ukończone' }] })),
      F('Opis', [...p, 'description'], 'area'),
      F('Wpis wiedzy po ukończeniu (knowledge_entry)', [...p, 'knowledge_entry'], 'text'),
      F('Nagroda (reward)', [...p, 'reward'], 'kv', { keys: ['money', 'exp'], numbers: true }),
      h('h3', null, 'Cele (objectives)'),
      (q.objectives || []).map((o, oi) => h('div', { class: 'objective' },
        h('div', { class: 'row' },
          F('Typ', [...p, 'objectives', oi, 'type'], 'select', { options: OBJECTIVE_TYPES }),
          F('Nazwa celu', [...p, 'objectives', oi, 'name']),
          iconBtn('🗑', 'usuń cel', () => commit(d => { d.quests[idx].objectives.splice(oi, 1); }), { class: 'danger' })),
        h('div', { class: 'row' },
          ('item' in o || ['item_in_eq', 'return_item'].includes(o.type)) ? F('Przedmiot (name)', [...p, 'objectives', oi, 'item'], 'text', { suggest: m.library.map(g => g.name) }) : null,
          ('npc' in o || ['return_item', 'mobs_killed', 'talk_to_npc'].includes(o.type)) ? F(o.type === 'mobs_killed' ? 'Postać (base_name)' : 'Postać (name)', [...p, 'objectives', oi, 'npc'], 'text', { suggest: m.mobNames }) : null,
          F('Postęp', [...p, 'objectives', oi, 'progress'], 'num', { class: 'xs' }),
          F('Ilość', [...p, 'objectives', oi, 'amount'], 'num', { class: 'xs' })))),
      btn('+ cel', () => commit(d => { d.quests[idx].objectives.push({ type: 'item_in_eq', name: 'Nowy cel', item: '', progress: 0, amount: 1 }); }), { class: 'small' }),
      card('questraw' + idx, 'Surowy JSON', () => jsonField(q, (v) => set(p, v)), { openSet: S.open })) : h('p', { class: 'pad muted' }, 'Brak zadań')));
}

// ================================================================= MILESTONES

export function milestonesView() {
  const ms = S.data.milestones || {};
  const keys = Object.keys(ms);
  const key = keys.includes(S.nav.key) ? S.nav.key : keys[0];
  const m = ms[key];
  const p = ['milestones', key];
  const nexts = new Map(); keys.forEach(k => { if (ms[k]?.next_milestone) nexts.set(ms[k].next_milestone, k); });
  return h('div', { class: 'split' },
    h('div', { class: 'listpane' },
      keys.map(k => h('button', { type: 'button', class: 'listitem' + (k === key ? ' on' : ''), onclick: () => go({ view: 'milestones', key: k }) },
        h('span', { class: 'status s' + ms[k]?.status }, ms[k]?.status), h('span', { class: 'grow' }, nexts.has(k) ? '↳ ' : '', k))),
      h('div', { class: 'addbar' }, btn('+ Nowy', () => {
        const name = prompt('Nazwa nowego kamienia milowego:'); if (!name || name in ms) return;
        commit(d => { d.milestones[name] = { status: 0, conditions: null, actions: [], next_milestone: null }; }); go({ view: 'milestones', key: name });
      }))),
    h('div', { class: 'detail', 'data-scroll': 'milestone' }, m ? h('div', { class: 'pad form' },
      h('h2', null, key),
      h('div', { class: 'row' },
        F('Status', [...p, 'status'], 'select', { options: [{ value: 0, label: '0 – nieaktywny' }, { value: 1, label: '1 – aktywny' }, { value: 2, label: '2 – zakończony' }] }),
        F('Następny (next_milestone)', [...p, 'next_milestone'], 'select', { options: keys.filter(k => k !== key), empty: '— brak —', emptyValue: null }),
        iconBtn('🗑', 'Usuń', () => { if (confirm('Usunąć ' + key + '?')) commit(d => { delete d.milestones[key]; }); }, { class: 'danger' })),
      h('p', { class: 'muted small' }, `Warunki: ${MILESTONE_CONDITIONS.join(', ')} · Akcje: ${MILESTONE_ACTIONS.join(', ')}`),
      F('Warunki (conditions – null = brak)', [...p, 'conditions'], 'json'),
      h('h3', null, 'Akcje'),
      (m.actions || []).map((a, ai) => card(pathKey([...p, 'actions', ai]), h('span', null, h('span', { class: 'badge t' }, a.type), ' ', (a.message || a.text || '').slice(0, 70)),
        () => h('div', { class: 'form' },
          F('Typ', [...p, 'actions', ai, 'type'], 'select', { options: MILESTONE_ACTIONS }),
          'text' in a ? F('Tekst', [...p, 'actions', ai, 'text'], 'area') : null,
          'message' in a ? F('Komunikat', [...p, 'actions', ai, 'message'], 'text') : null,
          F('Całość (JSON)', [...p, 'actions', ai], 'json')),
        { openSet: S.open, actions: [iconBtn('🗑', 'usuń', () => commit(d => { d.milestones[key].actions.splice(ai, 1); }), { class: 'danger' })] })),
      btn('+ akcja', () => commit(d => { (d.milestones[key].actions ||= []).push({ type: 'wrap_text', text: '' }); }), { class: 'small' }),
    ) : h('p', { class: 'pad muted' }, 'Brak')));
}

// ================================================================= PROBLEMS

export function problemsView() {
  const errs = S.problems.filter(p => p.level === 'error'), warns = S.problems.filter(p => p.level === 'warn');
  const list = (arr) => arr.map(p => h('button', { type: 'button', class: 'prob ' + p.level, onclick: () => go(p.nav) }, p.level === 'error' ? '⛔ ' : '⚠ ', p.msg));
  return h('div', { class: 'detail full', 'data-scroll': 'problems' }, h('div', { class: 'pad' },
    h('h2', null, 'Problemy'),
    h('p', { class: 'muted' }, 'Błędy (⛔) prawie na pewno wysypią grę. Ostrzeżenia (⚠) to rzeczy, które mogą działać inaczej niż zamierzasz. Kliknij, aby przejść do miejsca problemu.'),
    h('div', { class: 'row' }, btn('▶ Wczytaj plik kodem gry (Python)', () => gameCheck(), { class: 'primary' }), h('span', { class: 'muted small' }, 'uruchamia Player/World/Quest.from_dict i to_dict na bieżącej (niezapisanej) wersji')),
    h('div', { id: 'gamecheck' }),
    h('h3', null, `Błędy (${errs.length})`), errs.length ? list(errs) : h('p', { class: 'ok' }, '✓ brak'),
    h('h3', null, `Ostrzeżenia (${warns.length})`), warns.length ? list(warns) : h('p', { class: 'ok' }, '✓ brak')));
}

async function gameCheck() {
  const box = document.getElementById('gamecheck');
  box.replaceChildren(h('p', { class: 'muted' }, 'Uruchamiam…'));
  try {
    const r = await (await fetch('/api/gamecheck', { method: 'POST', body: JSON.stringify({ text: S.text }) })).json();
    box.replaceChildren(h('div', { class: 'gamecheck ' + (r.ok ? 'ok' : 'bad') },
      h('b', null, r.ok ? '✓ Gra wczytuje ten plik bez błędów' : '⛔ Gra nie wczyta tego pliku'),
      (r.steps || []).map(s => h('div', null, s.ok ? '✓ ' : '✗ ', s.name, s.error ? h('div', null, h('code', null, s.error), h('details', null, h('summary', null, 'traceback'), h('pre', null, s.trace))) : null))));
  } catch (e) { box.replaceChildren(h('p', { class: 'err' }, 'Błąd: ' + e.message)); }
}

// ================================================================= RAW TREE

export function treeView() {
  const path = S.nav.path || [];
  const v = get(path);
  const crumbs = [h('button', { type: 'button', class: 'link', onclick: () => go({ view: 'tree', path: [] }) }, 'plik')];
  path.forEach((k, i) => crumbs.push(' › ', h('button', { type: 'button', class: 'link', onclick: () => go({ view: 'tree', path: path.slice(0, i + 1) }) }, String(k))));
  const children = isObj(v) ? Object.entries(v) : Array.isArray(v) ? v.map((x, i) => [i, x]) : [];
  const label = (x) => (isObj(x) ? (x.name ? `{…} ${x.name}` : `{${Object.keys(x).length}}`) : Array.isArray(x) ? `[${x.length}]` : JSON.stringify(x).slice(0, 80));
  return h('div', { class: 'detail full', 'data-scroll': 'tree' }, h('div', { class: 'pad' },
    h('h2', null, 'Zaawansowane: surowy JSON'),
    h('div', { class: 'crumbs' }, crumbs),
    children.length && JSON.stringify(v).length > 4000
      ? h('div', { class: 'treelist' }, children.map(([k, x]) => h('button', { type: 'button', class: 'listitem', onclick: () => go({ view: 'tree', path: [...path, k] }) }, h('b', null, String(k)), h('span', { class: 'muted grow' }, ' ', label(x)))))
      : jsonField(v, (nv) => set(path, nv)),
    h('p', { class: 'muted small' }, 'Edycja tutaj też zmienia w pliku tylko to, co faktycznie się zmieniło.')));
}

export { itemTitle };
