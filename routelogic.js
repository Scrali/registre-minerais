// Planificateur d'itinéraire des missions de transport : logique pure, partagée par le site et les tests.
// Sans distances exactes : les arrêts sont regroupés par lieu, corps céleste (planète, lune) et système, pour
// limiter les sauts. La capacité du vaisseau n'est jamais dépassée ; une mission trop grosse est faite en plusieurs fois.
(function (root) {
  const norm = s => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  // Points de Lagrange : rattachés à la planète voisine par leur préfixe (HUR-L1 → Hurston…).
  const LAGRANGE = { hur: "Hurston", cru: "Crusader", arc: "ArcCorp", mic: "microTech" };

  // places : [[nom, "Système · Corps"], …] (liste du site). Lieu inconnu : système et corps inconnus.
  function placeInfo(name, places = []) {
    const n = norm(name);
    const hit = places.find(([p]) => norm(p) === n);
    if (!hit) return { name, system: null, body: n };
    const [sys, body] = String(hit[1]).split("·").map(t => t.trim());
    if (/^porte de saut/i.test(sys)) return { name, system: null, body: n };
    if (body === "Lagrange") { const k = LAGRANGE[n.slice(0, 3)]; return { name, system: sys, body: k || n }; }
    return { name, system: sys, body: body || n };
  }
  // Coût d'un trajet : même lieu 0, même corps 1, même système 3, autre système ou inconnu 10.
  function hop(a, b) {
    if (norm(a.name) === norm(b.name)) return 0;
    if (a.system && a.system === b.system) return a.body === b.body ? 1 : 3;
    return 10;
  }

  // missions : [{ id, from, to, item, scu }] ; capacity en SCU (0 ou vide = illimitée) ; start : lieu de départ facultatif.
  function plan(missions, { capacity = 0, start = "", places = [] } = {}) {
    const cap = Number(capacity) > 0 ? Number(capacity) : Infinity;
    const errors = [], chunks = [];
    for (const m of missions) {
      const scu = Number(m.scu);
      if (!m.from || !m.to) { errors.push({ id: m.id, error: "mission incomplète (départ et arrivée)" }); continue; }
      // SCU inconnus (lus sur la liste des contrats) : la mission est planifiée, sans contrôle de la soute.
      if (!(scu > 0)) { chunks.push({ mission: m.id, item: m.item || "", scu: 0, unknown: true, from: placeInfo(m.from, places), to: placeInfo(m.to, places), part: 1, parts: 1 }); continue; }
      // Mission plus grosse que la soute : découpée en voyages de la taille de la soute au plus.
      let left = Math.round(scu * 1000) / 1000, part = 0;
      const parts = Math.ceil(left / cap) || 1;
      while (left > 0) {
        const s = Math.min(left, cap);
        chunks.push({ mission: m.id, item: m.item || "", scu: s, from: placeInfo(m.from, places), to: placeInfo(m.to, places),
                      part: ++part, parts });
        left = Math.round((left - s) * 1000) / 1000;
      }
    }
    const pending = chunks.slice(), onboard = [], stops = [];
    let pos = start ? placeInfo(start, places) : null, load = 0, cost = 0;
    const doStop = (place, extraCost) => {
      const actions = [];
      for (const c of onboard.filter(c => norm(c.to.name) === norm(place.name))) {
        onboard.splice(onboard.indexOf(c), 1); load = Math.round((load - c.scu) * 1000) / 1000;
        actions.push({ type: "unload", mission: c.mission, item: c.item, scu: c.scu, unknown: !!c.unknown, part: c.part, parts: c.parts });
      }
      // Chargements ici : d'abord ceux dont la livraison est la plus proche (on se libère plus vite).
      for (const c of pending.filter(c => norm(c.from.name) === norm(place.name)).sort((a, b) => hop(place, a.to) - hop(place, b.to))) {
        if (load + c.scu > cap + 1e-9) continue;
        pending.splice(pending.indexOf(c), 1); onboard.push(c); load = Math.round((load + c.scu) * 1000) / 1000;
        actions.push({ type: "load", mission: c.mission, item: c.item, scu: c.scu, unknown: !!c.unknown, part: c.part, parts: c.parts });
      }
      if (actions.length) { stops.push({ place: place.name, system: place.system, body: place.body, hop: extraCost, actions, load }); cost += extraCost; }
      pos = place;
      return actions.length;
    };
    for (let guard = 0; (pending.length || onboard.length) && guard < 10000; guard++) {
      // Lieux utiles : livraisons de ce qui est à bord, chargements qui tiennent dans la soute.
      const cand = new Map();
      for (const c of onboard) cand.set(norm(c.to.name), c.to);
      for (const c of pending) if (load + c.scu <= cap + 1e-9) cand.set(norm(c.from.name), c.from);
      if (!cand.size) { errors.push({ error: "impossible de continuer : soute pleine sans livraison possible" }); break; }
      // Le plus proche ; à égalité, celui où il y a le plus à faire.
      const work = p => onboard.filter(c => norm(c.to.name) === norm(p.name)).length + pending.filter(c => norm(c.from.name) === norm(p.name)).length;
      // Le plus proche ; à égalité, d'abord les chargements (on ramasse tout le voisinage avant d'aller livrer), puis
      // le lieu où il y a le plus à faire.
      const pickHere = p => pending.some(c => norm(c.from.name) === norm(p.name) && load + c.scu <= cap + 1e-9) ? 0 : 1;
      const next = [...cand.values()].sort((a, b) => (pos ? hop(pos, a) - hop(pos, b) : 0) || pickHere(a) - pickHere(b) || work(b) - work(a) || a.name.localeCompare(b.name))[0];
      if (!doStop(next, pos ? hop(pos, next) : 0)) break;
    }
    // Voyages d'une mission découpée numérotés dans l'ordre où ils sont réellement faits.
    const seq = new Map(), num = new Map();
    for (const s of stops) for (const a of s.actions) if (a.type === "load" && a.parts > 1) {
      const n = (seq.get(a.mission) || 0) + 1; seq.set(a.mission, n); num.set(a.mission + "/" + a.part, n); }
    for (const s of stops) for (const a of s.actions) if (a.parts > 1) a.part = num.get(a.mission + "/" + a.part) || a.part;
    const systems = new Set(stops.map(s => s.system || s.place)).size;
    return { stops, cost, errors, chunks: chunks.length, systems };
  }

  // Lieu écrit dans un contrat (« ARC-L3 Station Modern Express », « Baijini Point au-dessus d'ArcCorp »,
  // « Station Seraphim ») ramené au nom connu du site ; sinon le texte nettoyé.
  function resolvePlace(text, places = []) {
    let t = String(text || "").replace(/\s+(au[- ]dessus|above|orbiting|en orbite)\b.*$/i, "").replace(/[.,;:]+$/, "").trim();
    const toks = x => norm(x).split(" ").filter(w => w && w !== "station").sort().join(" ");
    const k = toks(t);
    const hit = places.find(([p]) => toks(p) === k);
    if (hit) return hit[0];
    // Une lettre mal lue (« Baijin! Point ») : lieu connu à une lettre près (deux pour un nom long), s'il est le seul.
    const ed = (a, b) => { if (Math.abs(a.length - b.length) > 2) return 99; let p = Array.from({ length: b.length + 1 }, (_, j) => j);
      for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = c; } return p[b.length]; };
    if (k.length >= 5) { const near = places.filter(([p]) => ed(toks(p), k) <= (k.length >= 12 ? 2 : 1)); if (near.length === 1) return near[0][0]; }
    const code = norm(t).match(/^(hur|cru|arc|mic) ?l ?(\d)/);
    if (code) { const h = places.find(([p]) => norm(p).startsWith(code[1] + " l" + code[2] + " ")); if (h) return h[0]; }
    return t;
  }
  // Objectifs d'un contrat de transport lus sur une capture (français ou anglais) :
  //   « Livrer 0/5 SCU de Déchets à Baijini Point au-dessus d'ArcCorp. » + « Collecter Déchets depuis ARC-L3 Station … »
  // Quantité = reste à livrer. Une marchandise collectée à plusieurs endroits garde le premier, les autres en note.
  function parseContract(text, places = []) {
    const t = String(text || "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ");
    const pick = new Map(), out = [];
    for (const m of t.matchAll(/(?:Collecter|Collect)\s+(.+?)\s+(?:depuis|from)\s+(.+?)(?:\.|(?=\s*(?:Livrer|Deliver|Collecter|Collect)\b)|$)/gi)) {
      const item = m[1].trim(), k = norm(item);
      if (!pick.has(k)) pick.set(k, []);
      pick.get(k).push(resolvePlace(m[2], places));
    }
    for (const m of t.matchAll(/(?:Livrer|Deliver)\s+(\d+)\s*\/\s*(\d+)\s*SCU\s+(?:de|d'|of)\s*(.+?)\s+(?:à|a|to)\s+(.+?)(?:\.|(?=\s*(?:Livrer|Deliver|Collecter|Collect)\b)|$)/gi)) {
      const done = +m[1], total = +m[2], item = m[3].trim(), from = pick.get(norm(item)) || [];
      if (!(total > done)) continue;
      out.push({ from: from[0] || "", also: from.slice(1), to: resolvePlace(m[4], places), item, scu: total - done });
    }
    return out;
  }

  // Liste des contrats acceptés (colonne de gauche) : « ARC-L2 STATION LIVELY PATHWAY -> BAIJINI POINT, STATION
  // SERAPHIM - [BP] JUNIOR - TRANSPORT PETIT … ». Pas de SCU dans la liste : missions à taille inconnue (scu null).
  function parseContractList(text, places = []) {
    // Colonne de droite lue dans la même ligne (« 59k », « 2h 1m », « z4k ») : retirée avant l'analyse.
    const t = String(text || "").replace(/→/g, "->").replace(/-\s*>/g, " -> ")
      .replace(/(^|\s)[a-z]?\d{1,3}(?:[.,]\d)?\s?k(?=\s|$)/gm, " ").replace(/(^|\s)\d{1,2}\s?h\s?\d{1,2}\s?m(?=\s|$)/gm, " ")
      .replace(/\s+/g, " ")
      .replace(/ENTREPRENE\S*\s+IN\S*\s+D\S*\s+COVALE\S*/gi, " | ").replace(/TRANSPORT\s*-\s*INTRASTELLAIRE/gi, " | ");
    const out = [];
    for (const m of t.matchAll(/([A-Z0-9][^|>]*?)\s*->\s*([^|]+?)\s+-\s+(?:[\[(]?BP[\])]?\s*)?(?:[A-ZÀ-Ü][A-ZÀ-Üa-zé]{2,14}\s*[-–]\s*)?TRANSPORT\s+(TR[EÈÉ]S\s+PETIT|PETIT|MOYEN|GRAND|TR[EÈÉ]S\s+GRAND)/gi)) {
      // Débris de lecture devant un nom (« fl { t ! i He ARC-L2 STATION … ») : on retire des mots en tête jusqu'à
      // tomber sur un lieu connu ; sinon le texte nettoyé est gardé tel quel.
      const known = n => places.some(([p]) => p === n);
      const one = v => { const w = v.split(" "); for (let i = 0; i < w.length - 1 && i < 8; i++) { const r = resolvePlace(w.slice(i).join(" "), places); if (known(r)) return r; } return resolvePlace(v, places); };
      const list = x => x.split(",").map(v => v.replace(/^[^A-Z0-9]+/i, "").trim()).filter(v => v.length >= 3).map(one);
      const size = m[3].toLowerCase().replace(/\s+/g, " ").replace(/^tr[eèé]s/, "très");
      // Départ : ce qui suit le dernier bout de texte d'une autre ligne (titre de catégorie, fin du contrat précédent).
      const fromTxt = m[1].split(/\bINTRASTELLAIRE\b|\bCOVALE\S*|\bDIRECT\b|\bEXP\b|\bFXP\b|\|/i).pop();
      for (const from of list(fromTxt)) for (const to of list(m[2])) out.push({ from, to, size, scu: null });
    }
    return out;
  }

  // Plan de chargement de la soute, arrêt par arrêt : ce qui est livré le plus tard va au fond, ce qui est livré au
  // prochain arrêt reste près de la porte. Pour chaque arrêt :
  //   order : caisses à charger ici, dans l'ordre (d'abord celles livrées en dernier) ;
  //   hold  : contenu de la soute après l'arrêt, du fond vers la porte ;
  //   moves : caisses déjà à bord à déplacer (livrées plus tôt que ce qu'on charge ici et qui devrait passer derrière),
  //           pour garder l'accès sans tout ressortir.
  function loadPlan(stops) {
    const key = a => a.mission + "/" + a.part;
    const unloadAt = new Map();
    stops.forEach((s, i) => s.actions.forEach(a => { if (a.type === "unload") unloadAt.set(key(a), i); }));
    const onboard = [];
    return stops.map((s, i) => {
      for (const a of s.actions) if (a.type === "unload") { const j = onboard.findIndex(c => key(c) === key(a)); if (j >= 0) onboard.splice(j, 1); }
      const here = s.actions.filter(a => a.type === "load").map(a => ({ mission: a.mission, part: a.part, item: a.item, scu: a.scu,
        unknown: a.unknown, at: unloadAt.has(key(a)) ? unloadAt.get(key(a)) : Infinity, to: unloadAt.has(key(a)) ? stops[unloadAt.get(key(a))].place : "" }));
      const order = here.slice().sort((a, b) => b.at - a.at || a.mission - b.mission);
      const latest = order.length ? order[0].at : -1;
      const moves = onboard.filter(c => c.at < latest);
      onboard.push(...order);
      const hold = onboard.slice().sort((a, b) => b.at - a.at || a.mission - b.mission);
      return { order, hold, moves };
    });
  }

  // Rangement des caisses dans les grilles du vaisseau, case par case (1 case = 1 SCU).
  // hold : contenu de la soute du fond vers la porte (loadPlan) ; grids : [[largeur, hauteur, longueur], …].
  // La porte de chaque grille est du côté z = 0 : on remplit du fond (z = longueur - 1) vers la porte, tranche par
  // tranche (bas vers haut, gauche vers droite), en commençant par la plus grande grille. Ce qui est livré le plus
  // tard se retrouve donc au fond de la grande soute, le prochain arrêt près des portes.
  // Renvoie { boxes: [{ grid, x, y, z, mission, to, item }], placed, overflow, unknown } (SCU).
  function packHold(hold, grids) {
    const order = grids.map((g, i) => ({ g, i })).sort((a, b) => b.g[0] * b.g[1] * b.g[2] - a.g[0] * a.g[1] * a.g[2] || a.i - b.i);
    const slots = [];
    for (const { g: [w, h, l], i } of order) for (let z = l - 1; z >= 0; z--) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) slots.push({ grid: i, x, y, z });
    const boxes = []; let k = 0, overflow = 0, unknown = 0;
    for (const c of hold) {
      if (c.unknown) { unknown++; continue; }
      const n = Math.ceil(Number(c.scu) - 1e-9);
      for (let j = 0; j < n; j++) {
        if (k >= slots.length) { overflow++; continue; }
        boxes.push({ ...slots[k++], mission: c.mission, to: c.to, item: c.item || "" });
      }
    }
    return { boxes, placed: boxes.length, overflow, unknown };
  }

  root.RouteLogic = { packHold, loadPlan, plan, placeInfo, hop, resolvePlace, parseContract, parseContractList };
})(typeof globalThis !== "undefined" ? globalThis : window);
