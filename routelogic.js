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
      if (!m.from || !m.to || !(scu > 0)) { errors.push({ id: m.id, error: "mission incomplète (départ, arrivée et SCU)" }); continue; }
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
        actions.push({ type: "unload", mission: c.mission, item: c.item, scu: c.scu, part: c.part, parts: c.parts });
      }
      // Chargements ici : d'abord ceux dont la livraison est la plus proche (on se libère plus vite).
      for (const c of pending.filter(c => norm(c.from.name) === norm(place.name)).sort((a, b) => hop(place, a.to) - hop(place, b.to))) {
        if (load + c.scu > cap + 1e-9) continue;
        pending.splice(pending.indexOf(c), 1); onboard.push(c); load = Math.round((load + c.scu) * 1000) / 1000;
        actions.push({ type: "load", mission: c.mission, item: c.item, scu: c.scu, part: c.part, parts: c.parts });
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
      const next = [...cand.values()].sort((a, b) => (pos ? hop(pos, a) - hop(pos, b) : 0) || work(b) - work(a) || a.name.localeCompare(b.name))[0];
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

  root.RouteLogic = { plan, placeInfo, hop };
})(typeof globalThis !== "undefined" ? globalThis : window);
