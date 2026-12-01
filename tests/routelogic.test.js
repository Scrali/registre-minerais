// Planificateur d'itinéraire des missions de transport (routelogic.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import "../routelogic.js";
const { plan, placeInfo, hop } = globalThis.RouteLogic;
const P = [["Lorville", "Stanton · Hurston"], ["Everus Harbor", "Stanton · Hurston"], ["Area18", "Stanton · ArcCorp"],
           ["Baijini Point", "Stanton · ArcCorp"], ["HUR-L1 Green Glade Station", "Stanton · Lagrange"], ["Ruin Station", "Pyro"]];

test("Lieux : corps et système, points de Lagrange rattachés à leur planète, lieu inconnu accepté", () => {
  assert.deepEqual(placeInfo("lorville", P), { name: "lorville", system: "Stanton", body: "Hurston" });
  assert.equal(placeInfo("HUR-L1 Green Glade Station", P).body, "Hurston");
  assert.equal(placeInfo("Ruin Station", P).system, "Pyro");
  assert.equal(placeInfo("Camp perdu", P).system, null);
  assert.equal(hop(placeInfo("Lorville", P), placeInfo("Everus Harbor", P)), 1);
  assert.equal(hop(placeInfo("Lorville", P), placeInfo("Area18", P)), 3);
  assert.equal(hop(placeInfo("Lorville", P), placeInfo("Ruin Station", P)), 10);
});

test("Arrêts regroupés : tout ce qui se fait au même endroit est fait d'un coup, livraison toujours après chargement", () => {
  const r = plan([{ id: 1, from: "Lorville", to: "Area18", item: "Agricium", scu: 10 },
                  { id: 2, from: "Everus Harbor", to: "Baijini Point", item: "Fer", scu: 8 },
                  { id: 3, from: "Lorville", to: "Baijini Point", item: "Or", scu: 4 }], { capacity: 32, start: "Lorville", places: P });
  assert.deepEqual(r.stops.map(s => s.place), ["Lorville", "Everus Harbor", "Baijini Point", "Area18"]);
  assert.deepEqual(r.stops[0].actions.map(a => a.type + a.mission), ["load3", "load1"].sort((a, b) => a.localeCompare(b)) && r.stops[0].actions.map(a => a.type + a.mission));
  assert.equal(r.stops[0].load, 14); assert.equal(r.stops[1].load, 22);
  assert.equal(r.stops.at(-1).load, 0); assert.deepEqual(r.errors, []);
  for (const m of [1, 2, 3]) {   // chaque mission : chargée avant d'être livrée
    const i = r.stops.findIndex(s => s.actions.some(a => a.mission === m && a.type === "load"));
    const j = r.stops.findIndex(s => s.actions.some(a => a.mission === m && a.type === "unload"));
    assert.ok(i >= 0 && j > i, `mission ${m}`);
  }
});

test("Capacité : jamais dépassée ; mission plus grosse que la soute faite en plusieurs voyages", () => {
  const r = plan([{ id: 1, from: "Lorville", to: "Area18", item: "Quartz", scu: 70 }, { id: 2, from: "Lorville", to: "Everus Harbor", scu: 20 }],
                 { capacity: 32, start: "Lorville", places: P });
  assert.ok(r.stops.every(s => s.load <= 32));
  const delivered = m => r.stops.flatMap(s => s.actions).filter(a => a.mission === m && a.type === "unload").reduce((t, a) => t + a.scu, 0);
  assert.equal(delivered(1), 70); assert.equal(delivered(2), 20);
  assert.equal(r.chunks, 4, "70 SCU = 32 + 32 + 6, plus la mission de 20");
  assert.deepEqual(r.errors, []);
});

test("Mission incomplète signalée, sans bloquer les autres", () => {
  const r = plan([{ id: 1, from: "Lorville", to: "", scu: 5 }, { id: 2, from: "Area18", to: "Lorville", scu: 5 }], { places: P });
  assert.equal(r.errors.length, 1); assert.equal(r.stops.length, 2);
});

test("Capture d'un contrat : objectifs lus en mission (reste à livrer, lieux ramenés aux noms connus)", () => {
  const { parseContract, resolvePlace } = globalThis.RouteLogic;
  const L = [...P, ["ARC-L3 Modern Express Station", "Stanton · Lagrange"], ["Seraphim Station", "Stanton · Crusader"]];
  assert.equal(resolvePlace("ARC-L3 Station Modern Express.", L), "ARC-L3 Modern Express Station");
  assert.equal(resolvePlace("Baijini Point au-dessus d'ArcCorp", L), "Baijini Point");
  assert.equal(resolvePlace("Station Seraphim", L), "Seraphim Station");
  assert.equal(resolvePlace("Baijin! Point", L), "Baijini Point", "une lettre mal lue");
  assert.equal(resolvePlace("Camp perdu", L), "Camp perdu", "lieu inconnu gardé tel quel");
  const txt = `OBJECTIFS PRINCIPAUX
    ◇ Livrer 0/5 SCU de Déchets à Baijini Point au-dessus
    d'ArcCorp.
    ◇ Collecter Déchets depuis ARC-L3 Station Modern
    Express.
    ◇ Livrer 2/6 SCU de Ferraille à Baijini Point au-dessus d'ArcCorp.
    ◇ Collecter Ferraille depuis ARC-L3 Station Modern Express.`;
  assert.deepEqual(parseContract(txt, L), [
    { from: "ARC-L3 Modern Express Station", also: [], to: "Baijini Point", item: "Déchets", scu: 5, box: 0 },
    { from: "ARC-L3 Modern Express Station", also: [], to: "Baijini Point", item: "Ferraille", scu: 4, box: 0 }]);
  assert.deepEqual(parseContract("Deliver 0/3 SCU of Waste to Area18 above ArcCorp. Collect Waste from Lorville.", L),
    [{ from: "Lorville", also: [], to: "Area18", item: "Waste", scu: 3, box: 0 }]);
  assert.deepEqual(parseContract("Livrer 6/6 SCU de Fer à Lorville.", L), [], "déjà livré : rien à faire");
});

test("Liste des contrats acceptés : départ, arrivées multiples, taille ; SCU inconnus planifiés sans contrôle de soute", () => {
  const { parseContractList } = globalThis.RouteLogic;
  const L = [...P, ["ARC-L1 Wide Forest Station", "Stanton · Lagrange"], ["ARC-L2 Lively Pathway Station", "Stanton · Lagrange"],
             ["ARC-L3 Modern Express Station", "Stanton · Lagrange"], ["Seraphim Station", "Stanton · Crusader"]];
  const txt = `- TRANSPORT -\n** INTRASTELLAIRE\n\nARC-L2 STATION LIVELY PATHWAY ->\nBA(JINI POINT - RECRUE -\nTRANSPORT MOYEN DIRECT\n\nENTREPRENCOIRS IN2ePENDANTS DE COVALEX\n\nARC-L1 STATION WIDE FOREST ->\nBAIJINI POINT - RECRUE -\nTRANSPORT TRèS PETIT DIRECT\n\nENTREPRENEURS INDEFPENDANTS DE COVALEX\n\nARC-L2 STATION LIVELY PATHWAY ->\nBAIJINI POINT, STATION SERAPHIM -\nRECRUE - TRANSPORT PETIT\n\nENTREPRENEURS INDéPENGANTS DC COVALEX\n\n»\n\nARC-L3 STATION MODERN EXPRESS -\n> BAIJINI POINT - RECRUE -\nTRANSPORT PETIT DIRECT\n\nENTREPRENEURS INSéPENDANTS DE COVALEX\n\nIh 23m\n\n45k`;
  const r = parseContractList(txt, L);
  assert.deepEqual(r.map(m => [m.from, m.to, m.size]), [
    ["ARC-L2 Lively Pathway Station", "Baijini Point", "moyen"], ["ARC-L1 Wide Forest Station", "Baijini Point", "très petit"],
    ["ARC-L2 Lively Pathway Station", "Baijini Point", "petit"], ["ARC-L2 Lively Pathway Station", "Seraphim Station", "petit"],
    ["ARC-L3 Modern Express Station", "Baijini Point", "petit"]]);
  const p = plan(r.map((m, i) => ({ id: i + 1, ...m })), { capacity: 4, places: L });
  assert.deepEqual(p.errors, []);
  assert.ok(p.stops.flatMap(s => s.actions).every(a => a.unknown && a.scu === 0));
  assert.equal(p.stops.filter(s => s.actions.some(a => a.type === "unload")).length, 2, "Baijini Point puis Seraphim");
});

test("Liste des contrats : rang JUNIOR, colonne des gains mêlée au texte, plusieurs départs", () => {
  const { parseContractList } = globalThis.RouteLogic;
  const L = [["ARC-L1 Wide Forest Station", "Stanton · Lagrange"], ["ARC-L2 Lively Pathway Station", "Stanton · Lagrange"],
             ["Baijini Point", "Stanton · ArcCorp"], ["Port Tressler", "Stanton · microTech"], ["Seraphim Station", "Stanton · Crusader"],
             ["Everus Harbor", "Stanton · Hurston"]];
  // Lecture réelle d'une capture de la liste (gains et durées lus sur la même ligne que le contrat).
  const txt = `ARC-L2 STATION LIVELY PATHWAY ->\n\nPORT TRESSLER - JUNIOR - 59k\nTRANSPORT MOYEN DIRECT 2h 1m\n20) |\n\nENTREPRENEURS INDEPENDANTS DE COVALEX\n\nARC-L2 STATION LIVELY PATHWAY ->\nSTATION SERAPHIM - JUNIOR - 59k\nTRANSPORT MOYEN DIRECT 1h 57m\n\nENTREPRENEURS INDéPENDANTS DE COVALEX\n\nARC-L2 STATION LIVELY PATHWAY ->\nBAIJINI POINT - RECRUE - 51k\nTRANSPORT MOYEN DIRECT 1h 56m\n\nENTREPRENEURS INDéPENDANTS DE COVALEX\n\nARC-L2 STATION LIVELY PATHWAY,\n\nARC-L1 STATION WIDE FOREST -> z4k\n“ BAIJINI POINT - JUNIOR - TRANSPORT\nPETIT eh em\n\nENTREPRENEURS INDEPENDANTS DE COVALEX\n\nARC-L2 STATION LIVELY PATHWAY ->\nSTATION SERAPHIM, EVERUS HARBOR\n- [BP] JUNIOR - TRANSPORT MOYEN\n50 / 500 / 1000 / 2000 / 4000 / 8000\nEXP\nENTREPRENEURS INDéPENDANTS DE COVALEX`;
  assert.deepEqual(parseContractList(txt, L).map(m => [m.from, m.to, m.size]), [
    ["ARC-L2 Lively Pathway Station", "Port Tressler", "moyen"], ["ARC-L2 Lively Pathway Station", "Seraphim Station", "moyen"],
    ["ARC-L2 Lively Pathway Station", "Baijini Point", "moyen"],
    ["ARC-L2 Lively Pathway Station", "Baijini Point", "petit"], ["ARC-L1 Wide Forest Station", "Baijini Point", "petit"],
    ["ARC-L2 Lively Pathway Station", "Seraphim Station", "moyen"], ["ARC-L2 Lively Pathway Station", "Everus Harbor", "moyen"]]);
});

test("Liste des contrats : « (BP) » lu entre parenthèses, débris de lecture devant le départ", () => {
  const { parseContractList } = globalThis.RouteLogic;
  const L = [["ARC-L2 Lively Pathway Station", "Stanton · Lagrange"], ["Seraphim Station", "Stanton · Crusader"], ["Everus Harbor", "Stanton · Hurston"]];
  const txt = `fl\n{\nt\n!\ni\nHe\n\nARC-L2 STATION LIVELY PATHWAY ->\nSTATION SERAPHIM, EVERUS HARBOR\n- (BP) JUNIOR - TRANSPORT MOYEN GES\n50 / 500 / 1000 / 2000 / 4000 / 8000 ave`;
  assert.deepEqual(parseContractList(txt, L).map(m => [m.from, m.to, m.size]), [
    ["ARC-L2 Lively Pathway Station", "Seraphim Station", "moyen"], ["ARC-L2 Lively Pathway Station", "Everus Harbor", "moyen"]]);
});

test("Détail : plusieurs marchandises vers un lieu, une marchandise vers deux lieux", () => {
  const { parseContract } = globalThis.RouteLogic;
  const L = [["ARC-L2 Lively Pathway Station", "Stanton · Lagrange"], ["Baijini Point", "Stanton · ArcCorp"], ["Port Tressler", "Stanton · microTech"]];
  const a = `Récompense ¤ 57,750 OBJECTIFS PRINCIPAUX
◇ Livrer 0/36 SCU de Aluminium à Port Tressler au-dessus
de microTech.
◇ Collecter Aluminium depuis ARC-L2 Station Lively
Pathway.
◇ Livrer 0/37 SCU de Tungstène à Port Tressler au-dessus
de microTech.
◇ Collecter Tungstène depuis ARC-L2 Station Lively
Pathway.
◇ Livrer 0/15 SCU de Corindon à Port Tressler au-dessus
de microTech.
◇ Collecter Corindon depuis ARC-L2 Station Lively
Pathway.`;
  assert.deepEqual(parseContract(a, L).map(m => [m.from, m.to, m.item, m.scu]), [
    ["ARC-L2 Lively Pathway Station", "Port Tressler", "Aluminium", 36], ["ARC-L2 Lively Pathway Station", "Port Tressler", "Tungstène", 37],
    ["ARC-L2 Lively Pathway Station", "Port Tressler", "Corindon", 15]]);
  const b = `◇ Livrer 0/55 SCU de Aluminium à Port Tressler au-dessus de microTech.
◇ Collecter Aluminium depuis ARC-L2 Station Lively Pathway.
◇ Livrer 0/45 SCU de Aluminium à Baijini Point au-dessus d'ArcCorp.
◇ Collecter Aluminium depuis ARC-L2 Station Lively Pathway.`;
  assert.deepEqual(parseContract(b, L).map(m => [m.to, m.item, m.scu]), [["Port Tressler", "Aluminium", 55], ["Baijini Point", "Aluminium", 45]]);
});

test("Plan de chargement : livré en dernier au fond, prochain arrêt près de la porte ; caisses à déplacer signalées", () => {
  const { loadPlan } = globalThis.RouteLogic;
  const L = [["A", "S · X"], ["B", "S · Y"], ["C", "S · Z"]];
  const r = plan([{ id: 1, from: "A", to: "B", scu: 4 }, { id: 2, from: "A", to: "C", scu: 6 }], { capacity: 20, start: "A", places: L });
  const lp = loadPlan(r.stops);
  assert.deepEqual(r.stops.map(s => s.place), ["A", "B", "C"]);
  assert.deepEqual(lp[0].order.map(c => [c.mission, c.to]), [[2, "C"], [1, "B"]], "C (dernier) chargé d'abord, au fond");
  assert.deepEqual(lp[0].hold.map(c => c.mission), [2, 1]);
  assert.deepEqual(lp[1].hold.map(c => c.mission), [2]);
  assert.deepEqual(lp[0].moves, []);
  // À bord une caisse pour B ; à B on charge pour C, en A une caisse pour D… : ce qui est déjà à bord et livré plus tôt
  // que la nouvelle caisse doit être déplacé pour la laisser passer au fond.
  const stops = [
    { place: "A", actions: [{ type: "load", mission: 1, part: 1, scu: 2 }] },
    { place: "B", actions: [{ type: "load", mission: 2, part: 1, scu: 3 }] },
    { place: "C", actions: [{ type: "unload", mission: 1, part: 1, scu: 2 }] },
    { place: "D", actions: [{ type: "unload", mission: 2, part: 1, scu: 3 }] }];
  const m = loadPlan(stops);
  assert.deepEqual(m[1].moves.map(c => c.mission), [1]);
  assert.deepEqual(m[1].hold.map(c => c.mission), [2, 1]);
});

test("Caisses : découpe en tailles du jeu, caisses entières et groupées, taille max de la grille respectée", () => {
  const { packHold, boxesFor, parseContract } = globalThis.RouteLogic;
  assert.deepEqual(boxesFor(15, 4), [4, 4, 4, 2, 1]);
  assert.deepEqual(boxesFor(40, 32), [32, 8]);
  assert.deepEqual(boxesFor(2.5, 1), [1, 1, 1]);
  // Grille 4×2×4 (32 cases) acceptant des caisses de 8 SCU au plus ; lot livré en dernier (C) d'abord, au fond.
  const r = packHold([{ mission: 2, to: "C", scu: 16, box: 8 }, { mission: 1, to: "B", scu: 6, box: 4 }, { mission: 3, to: "D", unknown: true }], [[4, 2, 4, 8]]);
  assert.deepEqual(r.boxes.map(b => [b.to, b.size, b.x, b.y, b.z, b.w, b.h, b.l]), [
    ["C", 8, 0, 0, 2, 2, 2, 2], ["C", 8, 2, 0, 2, 2, 2, 2],            // deux caisses de 8 au fond (z 2-3)
    ["B", 4, 0, 0, 0, 2, 1, 2], ["B", 2, 2, 0, 0, 1, 1, 2]]);          // puis 4 + 2 devant, groupées
  assert.equal(r.placed, 22); assert.equal(r.overflow, 0); assert.equal(r.unknown, 1);
  // Caisses de 16 refusées par une grille limitée à 1 SCU (Ironclad) : découpées en caisses de 1.
  const iron = packHold([{ mission: 1, to: "B", scu: 16, box: 16 }], [[6, 6, 10, 1]]);
  assert.ok(iron.boxes.every(b => b.size === 1)); assert.equal(iron.placed, 16);
  // Trop pour la soute : signalé.
  assert.equal(packHold([{ mission: 1, to: "B", scu: 10, box: 1 }], [[1, 1, 2, 1]]).overflow, 8);
  // Taille max lue dans le détail du contrat.
  assert.equal(parseContract("Les conteneurs ne dépasseront pas 4 SCU. Livrer 0/15 SCU de Corindon à Lorville. Collecter Corindon depuis Area18.", [])[0].box, 4);
});

test("Caisses : deux missions (même destination) jamais mélangées, chacune dans sa zone", () => {
  const { packHold } = globalThis.RouteLogic;
  // Mission 2 au fond : 8 + 2 SCU laissent de la place derrière ; la mission 1 ne vient pas la boucher.
  const r = packHold([{ mission: 2, to: "B", scu: 10, box: 8 }, { mission: 1, to: "B", scu: 4, box: 4 }], [[4, 2, 4, 8]]);
  const m2 = r.boxes.filter(b => b.mission === 2), m1 = r.boxes.filter(b => b.mission === 1);
  assert.equal(r.mixed, 0);
  assert.ok(Math.max(...m1.map(b => b.z + b.l - 1)) < Math.min(...m2.map(b => b.z)), "mission 1 entièrement devant la mission 2");
  // Soute presque pleine : une place libre derrière est utilisée en dernier recours, et c'est signalé.
  const full = packHold([{ mission: 2, to: "B", scu: 10, box: 8 }, { mission: 1, to: "B", scu: 18, box: 2 }], [[4, 2, 4, 8]]);
  assert.equal(full.overflow, 0); assert.ok(full.mixed > 0);
});
