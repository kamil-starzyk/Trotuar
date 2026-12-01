// Knowledge about the game's data model, mirrored from the Python sources.
// If the game changes (new activity type, new field...) update it here.

export const DIRS = {
  n: { dx: 0, dy: -1, dz: 0, opp: 's', label: 'północ' },
  e: { dx: 1, dy: 0, dz: 0, opp: 'w', label: 'wschód' },
  s: { dx: 0, dy: 1, dz: 0, opp: 'n', label: 'południe' },
  w: { dx: -1, dy: 0, dz: 0, opp: 'e', label: 'zachód' },
  u: { dx: 0, dy: 0, dz: 1, opp: 'd', label: 'góra' },
  d: { dx: 0, dy: 0, dz: -1, opp: 'u', label: 'dół' },
};

// activity.py Activity.LIST_OF_ACTIVITIES
export const ACTIVITY_TYPES = ['rest', 'random_walk', 'following_path', 'fight', 'stays_at_place', 'prepares_workshop', 'works_in_forge'];
// game.py process_milestones / quest handling
export const OBJECTIVE_TYPES = ['item_in_eq', 'return_item', 'mobs_killed', 'talk_to_npc'];
export const MILESTONE_CONDITIONS = ['quest_objective_done', 'player_on_square', 'player_overloaded'];
export const MILESTONE_ACTIONS = ['wrap_text', 'take_drop_item', 'load_passenger', 'unload_passenger', 'remove_utility', 'save_game', 'add_knowledge'];

// Keys read with data["..."] in from_dict methods -> missing = KeyError at load.
export const REQUIRED = {
  item: ['type', 'alias', 'name', 'description', 'weight', 'price', 'attr', 'actions'],
  utility: ['id', 'type', 'alias', 'name', 'description', 'square_description', 'coupled_utility', 'lock', 'opened', 'attr', 'items', 'money', 'actions'],
  square: ['x', 'y', 'z', 'name', 'description', 'exits', 'utilities', 'items'],
  location: ['name', 'description', 'size_x', 'size_y', 'size_z', 'ground_level', 'squares', 'mobs', 'secret_passages', 'areas'],
  area: ['name', 'reference_coordinate', 'squares'],
  npc: ['mob_id', 'x', 'y', 'z', 'base_name', 'name', 'alias', 'description', 'lvl', 'exp', 'weight', 'money', 'race', 'proficiency', 'params', 'stats', 'skills', 'equipment', 'slots', 'conversations', 'knowledge', 'journal', 'current_activity', 'next_activity', 'area', 'path', 'can_trade', 'items_to_sell', 'wants_to_buy', 'killable', 'can_duel', 'is_aggressive', 'can_ally', 'teacher_of', 'blueprints', 'affiliation'],
  player: ['mob_id', 'x', 'y', 'z', 'base_name', 'name', 'alias', 'description', 'lvl', 'exp', 'weight', 'money', 'race', 'proficiency', 'params', 'stats', 'skills', 'equipment', 'slots', 'knowledge', 'journal', 'blueprints', 'affiliation'],
  blueprint: ['type', 'name', 'content', 'time', 'skills_needed', 'materials_needed', 'tools_needed', 'utilities_needed', 'resulting_item', 'number_of_items', 'action_descriptions'],
  quest: ['id', 'name', 'description', 'objectives', 'reward', 'status', 'knowledge_entry'],
  time: ['s', 'm', 'h', 'd', 'week_d', 'w', 'sn', 'y'],
};
export const PARAM_KEYS = ['hp', 'hp_max', 'stamina', 'stamina_max', 'stamina_total', 'mana', 'mana_max', 'satiation', 'satiation_max', 'hydration', 'hydration_max'];
export const STAT_KEYS = ['strength', 'attack', 'defence', 'speed', 'dexterity', 'endurance'];
export const SKILLS = ['fist', 'sword', 'knife', 'cudgel', 'thrown', 'bow', 'crossbow', 'slingshot', 'cooking', 'alchemy', 'blacksmithing', 'carpentry', 'fire', 'water', 'air', 'light', 'nature', 'necromancy', 'herbs', 'animals', 'fungi', 'plants'];
export const DEFAULT_SLOTS = ['first_hand', 'second_hand', 'head', 'body', 'finger', 'neck'];

// ---------------------------------------------------------------- path helpers

export const getIn = (obj, path) => path.reduce((o, k) => (o == null ? undefined : o[k]), obj);
export function setIn(obj, path, value) {
  const parent = getIn(obj, path.slice(0, -1));
  parent[path[path.length - 1]] = value;
}
export const pathKey = (path) => path.join('\u0001');
export const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
export const isItemLike = (v) => isObj(v) && typeof v.name === 'string' && 'actions' in v && 'attr' in v && 'weight' in v;

// ---------------------------------------------------------------- walkers

// Every mob-like record: player, location mobs and passengers stored inside utilities.
export function* walkMobs(data) {
  if (data.player) yield { mob: data.player, path: ['player'], kind: 'player', loc: 0 };
  const locs = data.world?.locations || [];
  for (let li = 0; li < locs.length; li++) {
    const L = locs[li];
    for (let mi = 0; mi < (L.mobs || []).length; mi++) yield { mob: L.mobs[mi], path: ['world', 'locations', li, 'mobs', mi], kind: 'npc', loc: li };
    for (const { utility, path } of walkUtilities(L, ['world', 'locations', li])) {
      const ps = utility.attr?.passengers;
      if (Array.isArray(ps)) for (let pi = 0; pi < ps.length; pi++) yield { mob: ps[pi], path: [...path, 'attr', 'passengers', pi], kind: 'passenger', loc: li };
    }
  }
}

export function* walkUtilities(L, locPath) {
  for (let si = 0; si < (L.squares || []).length; si++) {
    const s = L.squares[si];
    for (let ui = 0; ui < (s.utilities || []).length; ui++) yield { utility: s.utilities[ui], square: s, path: [...locPath, 'squares', si, 'utilities', ui] };
  }
}

function mobLabel(m) { return m.name || m.base_name || `mob ${m.mob_id}`; }

// Every item stored anywhere, with a human readable "where".
export function* walkItems(data) {
  const fromList = function* (list, path, where, nav) {
    if (!Array.isArray(list)) return;
    for (let i = 0; i < list.length; i++) if (isObj(list[i])) yield { item: list[i], path: [...path, i], where, nav };
  };
  for (const { mob, path, kind, loc } of walkMobs(data)) {
    const nav = kind === 'player' ? { view: 'player' } : { view: 'mobs', loc, mobId: mob.mob_id };
    const who = kind === 'player' ? 'Gracz' : mobLabel(mob) + (kind === 'passenger' ? ' (pasażer)' : '');
    yield* fromList(mob.equipment, [...path, 'equipment'], `${who} › ekwipunek`, nav);
    if (isObj(mob.slots)) for (const [k, v] of Object.entries(mob.slots)) if (isObj(v) && Object.keys(v).length) yield { item: v, path: [...path, 'slots', k], where: `${who} › slot ${k}`, nav };
    yield* fromList(mob.items_to_sell, [...path, 'items_to_sell'], `${who} › na sprzedaż`, nav);
    for (let bi = 0; bi < (mob.blueprints || []).length; bi++) {
      const b = mob.blueprints[bi];
      if (isObj(b?.resulting_item)) yield { item: b.resulting_item, path: [...path, 'blueprints', bi, 'resulting_item'], where: `${who} › przepis „${b.name}”`, nav };
    }
  }
  const locs = data.world?.locations || [];
  for (let li = 0; li < locs.length; li++) {
    const L = locs[li];
    for (let si = 0; si < (L.squares || []).length; si++) {
      const s = L.squares[si];
      const nav = { view: 'map', loc: li, x: s.x, y: s.y, z: s.z };
      const sqName = `${s.name} (${s.x},${s.y},${s.z})`;
      yield* fromList(s.items, ['world', 'locations', li, 'squares', si, 'items'], `${sqName} › na ziemi`, nav);
      for (let ui = 0; ui < (s.utilities || []).length; ui++) {
        const u = s.utilities[ui];
        yield* fromList(u.items, ['world', 'locations', li, 'squares', si, 'utilities', ui, 'items'], `${sqName} › ${u.name}`, nav);
      }
    }
  }
}

// Item definitions grouped by name; variants differ in anything except attr.amount.
export function stripAmount(item) {
  const c = structuredClone(item);
  if (isObj(c.attr)) delete c.attr.amount;
  return c;
}

export function buildLibrary(data) {
  const byName = new Map();
  for (const occ of walkItems(data)) {
    const name = occ.item.name ?? '(bez nazwy)';
    if (!byName.has(name)) byName.set(name, { name, variants: [] });
    const g = byName.get(name);
    const sig = JSON.stringify(stripAmount(occ.item));
    let v = g.variants.find(v => v.sig === sig);
    if (!v) { v = { sig, item: occ.item, occurrences: [] }; g.variants.push(v); }
    v.occurrences.push(occ);
  }
  return [...byName.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}

// ---------------------------------------------------------------- ids & lookups

export function allUtilityIds(data) {
  const ids = [];
  (data.world?.locations || []).forEach((L, li) => { for (const { utility } of walkUtilities(L, ['world', 'locations', li])) ids.push(utility.id); });
  return ids;
}
export function nextFreeId(ids) {
  const set = new Set(ids.filter(n => typeof n === 'number'));
  let i = 1;
  while (set.has(i)) i++;
  return i;
}
export const nextUtilityId = (data) => nextFreeId(allUtilityIds(data));
export const nextMobId = (data) => nextFreeId([...walkMobs(data)].map(m => m.mob.mob_id));

export function squareIndex(L, x, y, z) {
  return (L.squares || []).findIndex(s => s.x === x && s.y === y && s.z === z);
}
export function neighbor(L, s, dir) {
  const d = DIRS[dir];
  if (!d) return null;
  const i = squareIndex(L, s.x + d.dx, s.y + d.dy, s.z + d.dz);
  return i < 0 ? null : L.squares[i];
}

export function knowledgeKeys(data) {
  // every knowledge key the game can produce or test for
  const keys = new Set();
  const add = (o) => { if (isObj(o)) Object.keys(o).forEach(k => keys.add(k)); };
  add(data.player?.knowledge);
  for (const { mob } of walkMobs(data)) {
    add(mob.knowledge);
    walkConversation(mob.conversations, (opt) => { add(opt.knowledge); if (opt.condition) keys.add(opt.condition); if (opt.forget) keys.add(opt.forget); });
  }
  (data.quests || []).forEach(q => q.knowledge_entry && keys.add(q.knowledge_entry));
  for (const m of Object.values(data.milestones || {})) (m.actions || []).forEach(a => add(a?.knowledge));
  (data.world?.locations || []).forEach(L => (L.secret_passages || []).forEach(p => p.condition && keys.add(p.condition)));
  return [...keys].sort((a, b) => a.localeCompare(b, 'pl'));
}

// Calls fn(option, path) for every option in a conversation tree.
export function walkConversation(conv, fn, path = []) {
  if (!isObj(conv) || !Array.isArray(conv.options)) return;
  conv.options.forEach((o, i) => {
    if (!isObj(o)) return;
    const p = [...path, 'options', i];
    fn(o, p);
    if (o.next_step) walkConversation(o.next_step, fn, [...p, 'next_step']);
  });
}

// ---------------------------------------------------------------- templates

export const newItem = () => ({
  type: 'Item', alias: ['nowy przedmiot'], name: 'Nowy przedmiot', description: '', weight: 1, price: 1,
  attr: {}, actions: { see: 'zobacz', drop: 'upuść' },
});
export const newUtility = (id) => ({
  id, type: 'Furniture', alias: ['nowe urządzenie'], name: 'Nowe urządzenie', description: '', square_description: '',
  coupled_utility: null, lock: '', opened: 0, attr: {}, items: [], money: 0, actions: { see: 'zobacz' },
});
export const newSquare = (x, y, z) => ({ x, y, z, name: 'Nowe miejsce', description: '', exits: [], utilities: [], items: [] });
export const newActivity = (type = 'stays_at_place') => ({ type, description: ['stoi'], importance: 5 });
export const newNpc = (id, x, y, z) => ({
  mob_id: id, x, y, z, base_name: 'Nowa postać', name: 'Nowa postać', alias: ['nowa postać'], description: '',
  lvl: 1, exp: 0, weight: 70, money: 0, race: 'Człowiek', proficiency: '',
  params: { hp: 100, hp_max: 100, stamina: 100, stamina_max: 100, stamina_total: 200, mana: 5, mana_max: 5, satiation: 80, satiation_max: 100, hydration: 50, hydration_max: 100 },
  stats: { strength: 10, attack: 10, defence: 10, speed: 10, dexterity: 10, endurance: 10 },
  skills: {}, equipment: [],
  slots: { first_hand: {}, second_hand: {}, head: {}, body: {}, finger: {}, neck: {} },
  conversations: {}, knowledge: {}, journal: {}, area: '',
  current_activity: { type: 'stays_at_place', description: ['stoi'], importance: 5, destination: { x, y, z } },
  next_activity: {}, schedule: {}, path: [], can_trade: false, items_to_sell: [], wants_to_buy: [],
  killable: true, can_duel: false, is_aggressive: false, can_ally: false, teacher_of: [], blueprints: [], affiliation: [],
});
export const newQuest = (id) => ({
  id, name: 'Nowe zadanie', description: '', objectives: [], reward: { money: 0, exp: 0 }, status: 0, knowledge_entry: 'Ukończono: Nowe zadanie',
});
export const newBlueprint = () => ({
  type: 'Food', name: 'Nowy przepis', content: '', time: 600, skills_needed: {}, materials_needed: {}, tools_needed: [],
  utilities_needed: [], resulting_item: newItem(), number_of_items: 1, action_descriptions: [],
});
