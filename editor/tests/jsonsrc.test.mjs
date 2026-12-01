// Run: node editor/tests/jsonsrc.test.mjs
// Checks that edits made through the engine change only what was edited.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parse, patchText, lineDiff, deepEqual } from '../web/js/jsonsrc.js';

const here = dirname(fileURLToPath(import.meta.url));
const original = readFileSync(join(here, '../../data/init/demo.json'), 'utf8');
let failures = 0;

function check(name, mutate, expect) {
  const data = JSON.parse(original);
  mutate(data);
  const out = patchText(original, data);
  const ok1 = deepEqual(JSON.parse(out), data);
  const d = lineDiff(original, out);
  const res = expect(d, out);
  const ok = ok1 && res === true;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  (+${d.added} -${d.removed})${ok1 ? '' : ' [data mismatch]'}${res === true ? '' : ' ' + res}`);
  if (!ok) for (const h of d.hunks) for (const l of h.lines) console.log('   ' + l[0] + ' ' + l[1]);
}

const sq = (d, x, y, z) => d.world.locations[0].squares.find(s => s.x === x && s.y === y && s.z === z);
const exact = (add, rem) => (d) => (d.added === add && d.removed === rem) || `expected +${add} -${rem}`;

check('no-op keeps file byte-identical', () => {}, (d, out) => out === original || 'not identical');
check('parse() agrees with JSON.parse', () => {}, () => deepEqual(JSON.parse(original), toValue(parse(original))) || 'mismatch');
check('edit item description', d => { sq(d, 6, 2, 1).items[0].description = 'Nowy opis'; }, exact(1, 1));
check('edit player number with odd spacing elsewhere', d => { d.player.params.stamina_max = 120; }, exact(1, 1));
check('add exit to square', d => { sq(d, 6, 2, 1).exits.push('n'); }, exact(2, 1));
check('remove last exit (array becomes [])', d => { const s = sq(d, 6, 2, 1); s.exits = []; }, (x) => x.added === 1 || 'expected one added line');
check('append new square', d => {
  d.world.locations[0].squares.push({ x: 9, y: 9, z: 1, name: 'Test', description: 'Opis', exits: ['w'], utilities: [], items: [] });
}, exact(12, 0));
check('copy an item to an NPC', d => {
  const mob = d.world.locations[0].mobs.find(m => m.mob_id === 2);
  mob.equipment.push(structuredClone(mob.equipment[0]));
}, exact(21, 0));
check('delete a mob', d => { d.world.locations[0].mobs.splice(3, 1); }, (x) => x.added === 0 || 'should only remove lines');
check('add attr key', d => { sq(d, 6, 2, 1).items[0].attr.speed = -2; }, exact(2, 1));
check('remove middle attr key', d => { delete sq(d, 6, 2, 1).items[0].attr.strength; }, exact(0, 1));
check('unicode string', d => { d.player.description = 'Zażółć gęślą jaźń "cytat"\nnowa linia'; }, exact(1, 1));

function toValue(n) {
  if (n.type === 'object') { const o = {}; for (const p of n.props) o[p.key] = toValue(p.value); return o; }
  if (n.type === 'array') return n.items.map(toValue);
  return n.value;
}

// CRLF must be preserved on inserted lines
{
  const data = JSON.parse(original);
  sq(data, 6, 2, 1).exits.push('n');
  const out = patchText(original, data);
  const lf = (out.match(/\n/g) || []).length, crlf = (out.match(/\r\n/g) || []).length;
  const ok = original.includes('\r\n') ? lf === crlf : crlf === 0;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  line endings preserved`);
}

console.log(failures ? `\n${failures} failing` : '\nall passed');
process.exit(failures ? 1 : 0);
