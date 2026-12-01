// Format-preserving JSON engine.
//
// The raw file text is the single source of truth. `parse` builds a concrete
// syntax tree with source offsets; `patchText` takes the desired new data and
// turns the difference into minimal text splices, so everything that was not
// changed keeps its exact original formatting (indentation, key order, line
// endings, odd spacing like `"a":1`, number formats like `1.0`, ...).

export class JsonSyntaxError extends Error {
  constructor(msg, pos, text) {
    const { line, col } = lineCol(text, pos);
    super(`${msg} (line ${line}, column ${col})`);
    this.pos = pos; this.line = line; this.col = col;
  }
}

export function lineCol(text, pos) {
  let line = 1, last = -1;
  for (let i = 0; i < pos && i < text.length; i++) if (text.charCodeAt(i) === 10) { line++; last = i; }
  return { line, col: pos - last };
}

// ---------------------------------------------------------------- parser

export function parse(text) {
  let i = 0;
  const n = text.length;
  const dupKeys = [];

  const ws = () => {
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === 32 || c === 10 || c === 13 || c === 9) i++; else break;
    }
  };
  const fail = (msg) => { throw new JsonSyntaxError(msg, i, text); };

  function parseString() {
    const start = i;
    i++; // opening quote
    let out = '';
    let chunk = i;
    while (true) {
      if (i >= n) fail('Unterminated string');
      const c = text.charCodeAt(i);
      if (c === 34) { out += text.slice(chunk, i); i++; break; }
      if (c === 92) {
        out += text.slice(chunk, i);
        const e = text[i + 1];
        const map = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' };
        if (e in map) { out += map[e]; i += 2; }
        else if (e === 'u') {
          const hex = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) fail('Bad unicode escape');
          out += String.fromCharCode(parseInt(hex, 16)); i += 6;
        } else fail('Bad escape');
        chunk = i;
        continue;
      }
      if (c < 32) fail('Control character in string');
      i++;
    }
    return { type: 'string', start, end: i, value: out };
  }

  function parseValue(path) {
    ws();
    if (i >= n) fail('Unexpected end of file');
    const c = text[i];
    if (c === '{') return parseObject(path);
    if (c === '[') return parseArray(path);
    if (c === '"') return parseString();
    const start = i;
    if (text.startsWith('true', i)) { i += 4; return { type: 'bool', start, end: i, value: true }; }
    if (text.startsWith('false', i)) { i += 5; return { type: 'bool', start, end: i, value: false }; }
    if (text.startsWith('null', i)) { i += 4; return { type: 'null', start, end: i, value: null }; }
    const m = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
    m.lastIndex = i;
    const r = m.exec(text);
    if (!r || r[0] === '' || r[0] === '-') fail(`Unexpected character '${c}'`);
    i += r[0].length;
    return { type: 'number', start, end: i, value: Number(r[0]) };
  }

  function parseObject(path) {
    const node = { type: 'object', start: i, end: 0, props: [] };
    const seen = new Set();
    i++; ws();
    if (text[i] === '}') { i++; node.end = i; return node; }
    while (true) {
      ws();
      if (text[i] !== '"') fail('Expected property name');
      const k = parseString();
      ws();
      if (text[i] !== ':') fail("Expected ':'");
      i++;
      if (seen.has(k.value)) dupKeys.push({ path: [...path, k.value], pos: k.start });
      seen.add(k.value);
      const v = parseValue([...path, k.value]);
      node.props.push({ key: k.value, keyStart: k.start, keyEnd: k.end, value: v });
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === '}') { i++; break; }
      fail("Expected ',' or '}'");
    }
    node.end = i;
    return node;
  }

  function parseArray(path) {
    const node = { type: 'array', start: i, end: 0, items: [] };
    i++; ws();
    if (text[i] === ']') { i++; node.end = i; return node; }
    while (true) {
      node.items.push(parseValue([...path, node.items.length]));
      ws();
      if (text[i] === ',') { i++; continue; }
      if (text[i] === ']') { i++; break; }
      fail("Expected ',' or ']'");
    }
    node.end = i;
    return node;
  }

  const root = parseValue([]);
  ws();
  if (i < n) fail('Unexpected content after end of JSON');
  root.dupKeys = dupKeys;
  return root;
}

// Effective property lookup (last duplicate wins, like JSON.parse / Python).
function propMap(node) {
  const m = new Map();
  node.props.forEach((p, idx) => m.set(p.key, idx));
  return m;
}

export function nodeAt(root, path) {
  let node = root;
  for (const seg of path) {
    if (!node) return null;
    if (node.type === 'object') { const idx = propMap(node).get(seg); node = idx === undefined ? null : node.props[idx].value; }
    else if (node.type === 'array') node = node.items[seg] || null;
    else return null;
  }
  return node;
}

// ---------------------------------------------------------------- style detection

export function detectStyle(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const m = /\n([ \t]+)\S/.exec(text);
  const unit = m ? m[1] : '  ';
  return { eol, unit };
}

// ---------------------------------------------------------------- serializer (python json.dump(indent=2, ensure_ascii=False) look)

export function serialize(value, indent, style) {
  const { eol, unit } = style;
  if (value === null || typeof value !== 'object') return prim(value);
  if (Array.isArray(value)) {
    if (!value.length) return '[]';
    const inner = indent + unit;
    return '[' + eol + value.map(v => inner + serialize(v, inner, style)).join(',' + eol) + eol + indent + ']';
  }
  const keys = Object.keys(value);
  if (!keys.length) return '{}';
  const inner = indent + unit;
  return '{' + eol + keys.map(k => inner + JSON.stringify(k) + ': ' + serialize(value[k], inner, style)).join(',' + eol) + eol + indent + '}';
}

export function serializeInline(value) {
  if (value === null || typeof value !== 'object') return prim(value);
  if (Array.isArray(value)) return '[' + value.map(serializeInline).join(', ') + ']';
  return '{' + Object.keys(value).map(k => JSON.stringify(k) + ': ' + serializeInline(value[k])).join(', ') + '}';
}

function prim(v) {
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('Cannot store NaN/Infinity in JSON');
    return String(v);
  }
  if (v === undefined) return 'null';
  return JSON.stringify(v);
}

// ---------------------------------------------------------------- helpers

export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let k = 0; k < a.length; k++) if (!deepEqual(a[k], b[k])) return false;
    return true;
  }
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) { if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false; }
  return true;
}

function nodeValue(node, text) {
  // Cheap: values are JSON so just parse the slice.
  return JSON.parse(text.slice(node.start, node.end));
}

function lineIndent(text, pos) {
  let s = pos;
  while (s > 0 && text[s - 1] !== '\n') s--;
  let e = s;
  while (e < text.length && (text[e] === ' ' || text[e] === '\t')) e++;
  return text.slice(s, e);
}

function wsBefore(text, pos) {
  let s = pos;
  while (s > 0 && /[ \t\r\n]/.test(text[s - 1])) s--;
  return text.slice(s, pos);
}

const isContainer = (v) => v !== null && typeof v === 'object';
const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v === 'object' ? 'object' : typeof v);
const nodeKind = (n) => (n.type === 'bool' ? 'boolean' : n.type);

// ---------------------------------------------------------------- diff -> single edit

// Returns the first edit {start, end, insert} needed to move `node` towards
// `target`, or null when they are equal.
function firstEdit(text, node, target, style) {
  const kind = kindOf(target);
  if (nodeKind(node) !== kind) return replaceNode(text, node, target, style);

  if (kind === 'object') return objectEdit(text, node, target, style);
  if (kind === 'array') return arrayEdit(text, node, target, style);

  // primitive
  if (node.value === target) return null;
  return replaceNode(text, node, target, style);
}

function replaceNode(text, node, target, style) {
  return { start: node.start, end: node.end, insert: serialize(target, lineIndent(text, node.start), style) };
}

function objectEdit(text, node, target, style) {
  const pm = propMap(node);
  const effective = node.props.filter((p, idx) => pm.get(p.key) === idx);
  const tKeys = Object.keys(target);

  const has = (k) => Object.prototype.hasOwnProperty.call(target, k);
  // 1. removed keys (shadowed duplicates are left alone unless the key is removed)
  for (let idx = 0; idx < node.props.length; idx++) {
    if (!has(node.props[idx].key)) return removeMember(text, node, node.props, idx, style);
  }
  // 2. changed values
  for (const p of effective) {
    if (has(p.key)) {
      const e = firstEdit(text, p.value, target[p.key], style);
      if (e) return e;
    }
  }
  // 3. added keys
  for (let k = 0; k < tKeys.length; k++) {
    const key = tKeys[k];
    if (pm.has(key)) continue;
    // anchor: previous key in target order that exists in the node
    let after = null;
    for (let j = k - 1; j >= 0; j--) { if (pm.has(tKeys[j])) { after = node.props[pm.get(tKeys[j])]; break; } }
    return insertMember(text, node, node.props, after ? node.props.indexOf(after) + 1 : 0, { key, value: target[key] }, style);
  }
  return null;
}

function arrayEdit(text, node, target, style) {
  const items = node.items;
  const n = items.length, m = target.length;
  const vals = items.map(it => nodeValue(it, text));
  let p = 0;
  while (p < n && p < m && deepEqual(vals[p], target[p])) p++;
  if (p === n && p === m) return null;
  let s = 0;
  while (s < n - p && s < m - p && deepEqual(vals[n - 1 - s], target[m - 1 - s])) s++;
  const a = n - p - s, b = m - p - s;
  if (a > 0 && b > 0) {
    // element-wise edit of the first changed element, preserves its formatting
    return firstEdit(text, items[p], target[p], style);
  }
  if (a > 0) return removeMember(text, node, items, p, style);
  return insertMember(text, node, items, p, { value: target[p] }, style);
}

// Members are either object props ({key, keyStart, value: node}) or array item nodes.
const isProp = (m) => m.keyStart !== undefined;
function memberStart(m) { return isProp(m) ? m.keyStart : m.start; }
function memberEnd(m) { return isProp(m) ? m.value.end : m.end; }

function removeMember(text, node, members, idx, style) {
  if (members.length === 1) {
    return { start: node.start, end: node.end, insert: node.type === 'object' ? '{}' : '[]' };
  }
  if (idx < members.length - 1) {
    return { start: memberStart(members[idx]), end: memberStart(members[idx + 1]), insert: '' };
  }
  return { start: memberEnd(members[idx - 1]), end: memberEnd(members[idx]), insert: '' };
}

function memberText(member, indent, inline, style) {
  const v = inline ? serializeInline(member.value) : serialize(member.value, indent, style);
  return member.key !== undefined ? JSON.stringify(member.key) + ': ' + v : v;
}

function insertMember(text, node, members, idx, member, style) {
  if (members.length === 0) {
    const obj = node.type === 'object' ? { [member.key]: member.value } : [member.value];
    return { start: node.start, end: node.end, insert: serialize(obj, lineIndent(text, node.start), style) };
  }
  const ref = members[Math.min(idx, members.length - 1)];
  const sep = wsBefore(text, memberStart(ref));
  const inline = !sep.includes('\n');
  const indent = inline ? lineIndent(text, memberStart(ref)) : sep.slice(sep.lastIndexOf('\n') + 1);
  const body = memberText(member, indent, inline, style);
  if (idx < members.length) {
    const at = memberStart(members[idx]);
    return { start: at, end: at, insert: body + ',' + sep };
  }
  const at = memberEnd(members[members.length - 1]);
  return { start: at, end: at, insert: ',' + sep + body };
}

// ---------------------------------------------------------------- public patch

export function applyEdit(text, e) {
  return text.slice(0, e.start) + e.insert + text.slice(e.end);
}

// Rewrites `text` so that it parses to `target`, touching as little as possible.
export function patchText(text, target, maxSteps = 20000) {
  const style = detectStyle(text);
  for (let step = 0; step < maxSteps; step++) {
    const root = parse(text);
    const e = firstEdit(text, root, target, style);
    if (!e) return text;
    text = applyEdit(text, e);
  }
  throw new Error('patchText: too many steps');
}

// ---------------------------------------------------------------- line diff (for the "changes" view)

export function lineDiff(aText, bText, context = 3) {
  const a = aText.split(/\r?\n/), b = bText.split(/\r?\n/);
  let pre = 0;
  while (pre < a.length && pre < b.length && a[pre] === b[pre]) pre++;
  let suf = 0;
  while (suf < a.length - pre && suf < b.length - pre && a[a.length - 1 - suf] === b[b.length - 1 - suf]) suf++;
  const am = a.slice(pre, a.length - suf), bm = b.slice(pre, b.length - suf);
  let ops = [];
  if (am.length * bm.length <= 4e6) {
    // LCS table
    const N = am.length, M = bm.length;
    const dp = Array.from({ length: N + 1 }, () => new Uint32Array(M + 1));
    for (let x = N - 1; x >= 0; x--) for (let y = M - 1; y >= 0; y--)
      dp[x][y] = am[x] === bm[y] ? dp[x + 1][y + 1] + 1 : Math.max(dp[x + 1][y], dp[x][y + 1]);
    let x = 0, y = 0;
    while (x < N || y < M) {
      if (x < N && y < M && am[x] === bm[y]) { ops.push([' ', am[x], pre + x, pre + y]); x++; y++; }
      else if (y < M && (x === N || dp[x][y + 1] >= dp[x + 1][y])) { ops.push(['+', bm[y], null, pre + y]); y++; }
      else { ops.push(['-', am[x], pre + x, null]); x++; }
    }
  } else {
    am.forEach((l, k) => ops.push(['-', l, pre + k, null]));
    bm.forEach((l, k) => ops.push(['+', l, null, pre + k]));
  }
  const full = [
    ...a.slice(Math.max(0, pre - context), pre).map((l, k) => [' ', l, Math.max(0, pre - context) + k, Math.max(0, pre - context) + k]),
    ...ops,
    ...a.slice(a.length - suf, a.length - suf + context).map((l, k) => [' ', l, a.length - suf + k, b.length - suf + k]),
  ];
  // collapse long unchanged runs into hunks
  const hunks = [];
  let cur = null, lastChange = -Infinity;
  full.forEach((op, k) => {
    if (op[0] !== ' ') {
      if (!cur || k - lastChange > context * 2) {
        cur = { lines: [] };
        hunks.push(cur);
        for (let j = Math.max(0, k - context, lastChange + context + 1); j < k; j++) cur.lines.push(full[j]);
      } else {
        for (let j = lastChange + 1; j < k; j++) cur.lines.push(full[j]);
      }
      cur.lines.push(op);
      lastChange = k;
    }
  });
  if (cur) for (let j = lastChange + 1; j < Math.min(full.length, lastChange + 1 + context); j++) cur.lines.push(full[j]);
  const added = ops.filter(o => o[0] === '+').length, removed = ops.filter(o => o[0] === '-').length;
  return { hunks, added, removed };
}
