// Consistency checks. Every rule points at something in the Python code that
// would crash (error) or silently misbehave (warn).
import {
  DIRS, ACTIVITY_TYPES, OBJECTIVE_TYPES, REQUIRED, isObj, walkMobs, walkItems, walkUtilities,
  squareIndex, walkConversation, buildLibrary,
} from './model.js';

export function validate(data, dupKeys = []) {
  const out = [];
  const E = (msg, nav) => out.push({ level: 'error', msg, nav });
  const W = (msg, nav) => out.push({ level: 'warn', msg, nav });

  for (const d of dupKeys) W(`Zduplikowany klucz „${d.path[d.path.length - 1]}” – gra użyje tylko ostatniej wartości`, { view: 'tree', path: d.path.slice(0, -1) });

  for (const k of ['player', 'world', 'time', 'quests', 'milestones']) if (!(k in data)) E(`Brak sekcji „${k}” w pliku (KeyError przy starcie)`, { view: 'tree', path: [] });
  if (!isObj(data.world) || !Array.isArray(data.world.locations)) return out;

  const req = (obj, kind, label, nav) => {
    if (!isObj(obj)) { E(`${label}: to nie jest obiekt`, nav); return false; }
    const miss = REQUIRED[kind].filter(k => !(k in obj));
    if (miss.length) E(`${label}: brak pól ${miss.join(', ')} (KeyError w from_dict)`, nav);
    return !miss.length;
  };

  const quests = Array.isArray(data.quests) ? data.quests : [];
  const questIds = new Set(quests.map(q => q?.id));
  const milestones = isObj(data.milestones) ? data.milestones : {};
  const mobNames = new Set(), mobBaseNames = new Set(), mobIds = new Map();

  // ------------------------------------------------------------ items
  const libNames = new Set();
  for (const { item, where, nav } of walkItems(data)) {
    libNames.add(item.name);
    if (!req(item, 'item', `Przedmiot „${item.name ?? '?'}” (${where})`, nav)) continue;
    if (!Array.isArray(item.alias) || item.alias.some(a => typeof a !== 'string')) E(`„${item.name}” (${where}): alias musi być listą tekstów – inaczej wyszukiwanie po nazwie działa na fragmentach tekstu`, nav);
    else if (!item.alias.length) W(`„${item.name}” (${where}): pusta lista aliasów – gracz nie może się do niego odwołać`, nav);
    if (typeof item.weight !== 'number' || typeof item.price !== 'number') E(`„${item.name}” (${where}): weight i price muszą być liczbami`, nav);
    if (!isObj(item.attr) || !isObj(item.actions)) E(`„${item.name}” (${where}): attr i actions muszą być obiektami`, nav);
    else if ('amount' in item.attr && (typeof item.attr.amount !== 'number' || item.attr.amount < 1)) E(`„${item.name}” (${where}): attr.amount musi być liczbą ≥ 1`, nav);
  }
  for (const g of buildLibrary(data)) {
    if (g.variants.length > 1) W(`Przedmiot „${g.name}” ma ${g.variants.length} różne definicje (np. inny opis/cena) – sprawdź w Bibliotece przedmiotów`, { view: 'items', name: g.name });
  }

  // ------------------------------------------------------------ mobs (ids, names)
  for (const { mob, kind, loc } of walkMobs(data)) {
    const nav = kind === 'player' ? { view: 'player' } : { view: 'mobs', loc, mobId: mob.mob_id };
    const label = kind === 'player' ? 'Gracz' : `Postać „${mob.name ?? mob.mob_id}”`;
    if (!req(mob, kind === 'player' ? 'player' : 'npc', label, nav)) continue;
    if (kind !== 'player') {
      mobNames.add(mob.name); mobBaseNames.add(mob.base_name);
      const key = `${loc}:${mob.mob_id}`;
      if (kind === 'npc') {
        if (mobIds.has(key)) E(`${label}: mob_id ${mob.mob_id} jest już użyte przez „${mobIds.get(key)}” (ValueError: Duplicate mob ID)`, nav);
        mobIds.set(key, mob.name);
      }
      if (mob.mob_id === 1) E(`${label}: mob_id 1 jest zarezerwowane dla gracza (remove_passenger)`, nav);
    }
    if (!isObj(mob.slots)) E(`${label}: slots musi być obiektem`, nav);
    else for (const [slot, v] of Object.entries(mob.slots)) {
      if (!isObj(v)) E(`${label}: slot „${slot}” musi być obiektem ({} gdy pusty)`, nav);
      else if (Object.keys(v).length && v.attr?.body_part === undefined) (kind === 'player' ? E : W)(`${label}: „${v.name}” w slocie „${slot}” nie ma attr.body_part – zdjęcie go (unequip) wywoła KeyError`, nav);
      else if (Object.keys(v).length && v.attr.body_part !== slot) W(`${label}: „${v.name}” leży w slocie „${slot}”, ale body_part = „${v.attr.body_part}”`, nav);
    }
    for (const k of ['alias', 'affiliation', 'blueprints']) if (k in mob && !Array.isArray(mob[k])) E(`${label}: ${k} musi być listą`, nav);
    (mob.blueprints || []).forEach((b, i) => req(b, 'blueprint', `${label}: przepis #${i + 1}`, nav));
  }

  // ------------------------------------------------------------ locations
  data.world.locations.forEach((L, li) => {
    const locNav = { view: 'map', loc: li };
    if (!req(L, 'location', `Lokacja „${L?.name ?? li}”`, locNav)) return;
    const seen = new Map();
    const areaNames = new Set((L.areas || []).map(a => a.name));
    const utilById = new Map();
    for (const { utility, square } of walkUtilities(L, [])) {
      if (utilById.has(utility.id)) E(`Utility id ${utility.id} użyte dwa razy: „${utilById.get(utility.id).u.name}” i „${utility.name}”`, { view: 'map', loc: li, x: square.x, y: square.y, z: square.z });
      else utilById.set(utility.id, { u: utility, s: square });
    }

    L.squares.forEach((s) => {
      const nav = { view: 'map', loc: li, x: s.x, y: s.y, z: s.z };
      const label = `Pole „${s?.name ?? '?'}” (${s?.x},${s?.y},${s?.z})`;
      if (!req(s, 'square', label, nav)) return;
      const k = `${s.x},${s.y},${s.z}`;
      if (seen.has(k)) E(`${label}: dwa pola mają te same współrzędne – find_square zwróci tylko pierwsze`, nav);
      seen.set(k, s);
      if (!Array.isArray(s.exits)) { E(`${label}: exits musi być listą`, nav); return; }
      const dupEx = s.exits.filter((e, i) => s.exits.indexOf(e) !== i);
      if (dupEx.length) W(`${label}: powtórzone wyjście ${dupEx.join(', ')}`, nav);
      for (const e of s.exits) {
        const d = DIRS[e];
        if (!d) { E(`${label}: nieznany kierunek wyjścia „${e}” (dozwolone n,e,s,w,u,d)`, nav); continue; }
        const ti = squareIndex(L, s.x + d.dx, s.y + d.dy, s.z + d.dz);
        if (ti < 0) E(`${label}: wyjście „${e}” prowadzi na nieistniejące pole (${s.x + d.dx},${s.y + d.dy},${s.z + d.dz}) – gra się wysypie po wejściu`, nav);
        else if (!(L.squares[ti].exits || []).includes(d.opp)) W(`${label}: wyjście „${e}” jest jednokierunkowe (brak „${d.opp}” z powrotem)`, nav);
      }
      for (const u of s.utilities) {
        const ul = `${label} › „${u?.name ?? '?'}”`;
        if (!req(u, 'utility', ul, nav)) continue;
        if (u.coupled_utility !== null && u.coupled_utility !== undefined && u.coupled_utility !== 0) {
          if (!s.utilities.some(o => o.id === u.coupled_utility)) E(`${ul}: coupled_utility ${u.coupled_utility} nie leży na tym samym polu (StopIteration w Helper.coupled_utility)`, nav);
        }
        if (typeof u.square_description !== 'string') E(`${ul}: square_description musi być tekstem (doklejane do opisu pola)`, nav);
        if (u.attr && 'passengers' in u.attr && !Array.isArray(u.attr.passengers)) E(`${ul}: attr.passengers musi być listą`, nav);
      }
    });

    // areas
    (L.areas || []).forEach(a => {
      const nav = { view: 'map', loc: li, area: a.name };
      if (!req(a, 'area', `Obszar „${a?.name}”`, nav)) return;
      const rc = a.reference_coordinate;
      if (!isObj(rc) || squareIndex(L, rc.x, rc.y, rc.z) < 0) E(`Obszar „${a.name}”: reference_coordinate nie wskazuje istniejącego pola`, nav);
      (a.squares || []).forEach(c => { if (squareIndex(L, c.x, c.y, c.z) < 0) W(`Obszar „${a.name}”: zawiera nieistniejące pole (${c.x},${c.y},${c.z})`, nav); });
      (a.squares || []).forEach(c => { if (Object.keys(c).join() !== 'x,y,z') W(`Obszar „${a.name}”: pole (${c.x},${c.y},${c.z}) musi mieć klucze dokładnie x,y,z – inaczej porównanie w are_coordinates_in_area zawiedzie`, nav); });
    });

    // secret passages
    (L.secret_passages || []).forEach(p => {
      const nav = { view: 'map', loc: li, x: p.x, y: p.y, z: p.z };
      const d = DIRS[p.direction];
      if (squareIndex(L, p.x, p.y, p.z) < 0) E(`Tajne przejście „${p.condition}”: pole startowe (${p.x},${p.y},${p.z}) nie istnieje`, nav);
      if (!d) E(`Tajne przejście „${p.condition}”: zły kierunek „${p.direction}”`, nav);
      else if (squareIndex(L, p.x + d.dx, p.y + d.dy, p.z + d.dz) < 0) E(`Tajne przejście „${p.condition}”: prowadzi na nieistniejące pole`, nav);
    });

    // npcs
    L.mobs.forEach(m => {
      if (!isObj(m)) return;
      const nav = { view: 'mobs', loc: li, mobId: m.mob_id };
      const label = `Postać „${m.name}”`;
      const onMap = squareIndex(L, m.x, m.y, m.z) >= 0;
      if (!onMap && !(m.x === 0 && m.y === 0 && m.z === 0)) E(`${label}: stoi na nieistniejącym polu (${m.x},${m.y},${m.z})`, nav);
      if (m.area && !areaNames.has(m.area)) W(`${label}: obszar „${m.area}” nie istnieje w lokacji`, nav);
      const checkAct = (a, where) => {
        if (!isObj(a) || !Object.keys(a).length) return;
        if (!ACTIVITY_TYPES.includes(a.type)) E(`${label} (${where}): nieznany typ aktywności „${a.type}” (ValueError)`, nav);
        if (!Array.isArray(a.description) || !a.description.length) E(`${label} (${where}): description aktywności musi być niepustą listą (ValueError)`, nav);
        if (['following_path', 'stays_at_place'].includes(a.type)) {
          const dd = a.destination;
          if (!isObj(dd)) E(`${label} (${where}): „${a.type}” wymaga destination {x,y,z}`, nav);
          else {
            if (Object.keys(dd).join() !== 'x,y,z') E(`${label} (${where}): destination musi mieć klucze w kolejności x, y, z (rozpakowanie .values())`, nav);
            if (squareIndex(L, dd.x, dd.y, dd.z) < 0) E(`${label} (${where}): destination (${dd.x},${dd.y},${dd.z}) nie istnieje`, nav);
          }
        }
        if (a.type === 'random_walk' && !areaNames.has(a.area)) E(`${label} (${where}): random_walk wymaga istniejącego obszaru (area = „${a.area ?? ''}”)`, nav);
        if (a.type === 'works_in_forge') {
          const u = utilById.get(a.utility_id);
          if (!u) E(`${label} (${where}): utility_id ${a.utility_id} nie istnieje`, nav);
          else if (!('coal_low' in (u.u.attr || {}))) W(`${label} (${where}): urządzenie „${u.u.name}” nie ma attr.coal_low`, nav);
          if (u && a.destination && (u.s.x !== a.destination.x || u.s.y !== a.destination.y || u.s.z !== a.destination.z)) W(`${label} (${where}): urządzenie „${u.u.name}” stoi na innym polu niż destination`, nav);
        }
        if (a.type === 'fight' && !L.mobs.some(o => o.mob_id === a.mob_id)) W(`${label} (${where}): fight wskazuje nieistniejące mob_id ${a.mob_id}`, nav);
      };
      checkAct(m.current_activity, 'current_activity');
      checkAct(m.next_activity, 'next_activity');
      if (isObj(m.schedule)) for (const [days, acts] of Object.entries(m.schedule)) {
        if (!/^[1-7]+$/.test(days)) E(`${label}: klucz harmonogramu „${days}” musi składać się z cyfr 1–7 (dni tygodnia)`, nav);
        if (isObj(acts)) for (const [t, a] of Object.entries(acts)) {
          // gametime.get_hour_minute() -> f"{h:02d}:{m:02d}", compared with ==
          if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) W(`${label}: godzina „${t}” w harmonogramie nigdy się nie uruchomi – gra porównuje z formatem GG:MM (np. „07:00”)`, nav);
          checkAct(a, `harmonogram ${days} ${t}`);
        }
      } else if (m.schedule !== undefined) E(`${label}: schedule musi być obiektem`, nav);

      // conversations
      const c = m.conversations;
      if (isObj(c) && Object.keys(c).length) {
        if (typeof c.greeting !== 'string') E(`${label}: rozmowa nie ma „greeting” (KeyError przy rozmowie)`, nav);
        walkConversation(c, (o) => {
          const t = `${label}, opcja „${(o.text || '').slice(0, 40)}”`;
          if (typeof o.text !== 'string') E(`${t}: brak „text”`, nav);
          if (typeof o.response !== 'string') E(`${t}: brak „response”`, nav);
          if ('quest_id' in o && !questIds.has(o.quest_id)) E(`${t}: quest_id ${o.quest_id} nie istnieje`, nav);
          if (o.milestone && !(o.milestone in milestones)) E(`${t}: kamień milowy „${o.milestone}” nie istnieje (KeyError)`, nav);
          if (o.special_event && o.special_event.type !== 'pay_price') W(`${t}: special_event „${o.special_event.type}” nie jest obsługiwany`, nav);
        });
      }
    });
  });

  // ------------------------------------------------------------ player position
  const L0 = data.world.locations[0];
  if (data.player && L0 && squareIndex(L0, data.player.x, data.player.y, data.player.z) < 0) E(`Gracz stoi na nieistniejącym polu (${data.player.x},${data.player.y},${data.player.z}) w pierwszej lokacji`, { view: 'player' });

  // ------------------------------------------------------------ quests
  const qSeen = new Set();
  quests.forEach((q, qi) => {
    const nav = { view: 'quests', idx: qi };
    if (!req(q, 'quest', `Zadanie „${q?.name ?? qi}”`, nav)) return;
    if (qSeen.has(q.id)) E(`Zadanie „${q.name}”: powtórzone id ${q.id}`, nav);
    qSeen.add(q.id);
    (q.objectives || []).forEach(o => {
      const t = `Zadanie „${q.name}”, cel „${o.name}”`;
      if (!OBJECTIVE_TYPES.includes(o.type)) W(`${t}: nieznany typ „${o.type}”`, nav);
      if (typeof o.progress !== 'number' || typeof o.amount !== 'number') E(`${t}: progress i amount muszą być liczbami`, nav);
      if ((o.type === 'item_in_eq' || o.type === 'return_item') && !libNames.has(o.item)) W(`${t}: przedmiot „${o.item}” nie występuje nigdzie w świecie (porównanie po nazwie)`, nav);
      if (o.type === 'return_item' && !mobNames.has(o.npc)) W(`${t}: postać „${o.npc}” nie istnieje (porównanie z name)`, nav);
      if (o.type === 'mobs_killed' && !mobBaseNames.has(o.npc)) W(`${t}: brak postaci z base_name „${o.npc}”`, nav);
      if (o.type === 'talk_to_npc' && !mobNames.has(o.npc) && !mobBaseNames.has(o.npc)) W(`${t}: postać „${o.npc}” nie istnieje`, nav);
    });
  });

  // ------------------------------------------------------------ milestones
  const allMobIds = new Set([...walkMobs(data)].map(m => m.mob.mob_id));
  const allUtilIds = new Set();
  data.world.locations.forEach(L => { for (const { utility } of walkUtilities(L, [])) allUtilIds.add(utility.id); });
  for (const [key, m] of Object.entries(milestones)) {
    const nav = { view: 'milestones', key };
    const t = `Kamień milowy „${key}”`;
    if (!isObj(m)) { E(`${t}: to nie jest obiekt`, nav); continue; }
    for (const f of ['status', 'conditions', 'actions', 'next_milestone']) if (!(f in m)) E(`${t}: brak pola „${f}”`, nav);
    if (m.next_milestone && !(m.next_milestone in milestones)) E(`${t}: next_milestone „${m.next_milestone}” nie istnieje (KeyError)`, nav);
    (m.conditions || []).forEach(c => {
      if (c.type === 'quest_objective_done') {
        const q = quests.find(q => q.id === c.quest_id);
        if (!q) E(`${t}: warunek wskazuje nieistniejące zadanie ${c.quest_id}`, nav);
        else if (!(q.objectives || []).some(o => o.name === c.objective_name)) W(`${t}: zadanie „${q.name}” nie ma celu „${c.objective_name}”`, nav);
      } else if (c.type === 'player_on_square') {
        const L = data.world.locations.find(L => L.name === c.location);
        if (!L) E(`${t}: lokacja „${c.location}” nie istnieje`, nav);
        else if (squareIndex(L, c.x, c.y, c.z) < 0) E(`${t}: pole (${c.x},${c.y},${c.z}) nie istnieje`, nav);
      } else if (c.type !== 'player_overloaded') W(`${t}: nieznany warunek „${c.type}”`, nav);
    });
    (m.actions || []).forEach(a => {
      if ('mob_id' in a && !allMobIds.has(a.mob_id)) E(`${t}: akcja „${a.type}” wskazuje nieistniejące mob_id ${a.mob_id}`, nav);
      if ('utility_id' in a && !allUtilIds.has(a.utility_id)) E(`${t}: akcja „${a.type}” wskazuje nieistniejące utility id ${a.utility_id}`, nav);
      if (['take_drop_item', 'load_passenger', 'unload_passenger', 'remove_utility', 'save_game'].includes(a.type) && typeof a.message !== 'string') E(`${t}: akcja „${a.type}” wymaga pola message`, nav);
    });
  }

  if (data.time) req(data.time, 'time', 'Czas gry', { view: 'tree', path: ['time'] });
  return out;
}
