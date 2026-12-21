import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Engine = require("../engine.js");
const { createEngine, SAVE_VERSION, OFFLINE_CAP_MS, PRESTIGE_BASE } = Engine;

const dataSource = readFileSync(new URL("../data/metro-network.js", import.meta.url), "utf8");
const networkData = JSON.parse(dataSource.slice(dataSource.indexOf("{"), dataSource.lastIndexOf("}") + 1));
const engine = createEngine(networkData);
const lineIds = (id) => {
  const line = networkData.lines.find((l) => l.id === id);
  return line.stops.map((st) => st.id);
};

test("baseYield explains itself: lines on the station set the base yield", () => {
  assert.equal(engine.baseYield("M5726"), 4); // Trindade, 6 lines
  assert.equal(engine.baseYieldText("M5726"), "6 linhas = base 4");
  assert.equal(engine.baseYield("M5782"), 1); // Aeroporto, 1 line
  assert.equal(engine.baseYieldText("M5782"), "1 linha = base 1");
});

test("starting income includes the Trindade special multiplier", () => {
  const state = engine.defaultState(1000);
  // Trindade: base 4 × 1.25 = 5. Lapa: base 4 = 4.
  assert.equal(engine.totalIncome(state), 9);
  assert.equal(engine.stationIncome("M5726", state), 5);
  assert.equal(engine.stationIncome("M5713", state), 4);
});

test("special stations change the yield and explain why", () => {
  const state = engine.defaultState(1000);
  state.owned["M5778"] = 1; // São Bento, 1 line, ×1.5
  const b = engine.stationBreakdown("M5778", state);
  assert.equal(b.base, 1);
  assert.equal(b.total, 2);
  assert.ok(b.notes.some((n) => /São Bento: estação histórica/.test(n)));
});

test("owning the Aeroporto boosts stations on its line", () => {
  const meStops = lineIds("ME");
  const station = meStops.find((id) => id !== "M5782" && engine.baseYield(id) >= 2);
  assert.ok(station, "ME has a station with base yield >= 2");
  const state = engine.defaultState(1000);
  state.owned[station] = 1;
  const before = engine.stationBreakdown(station, state);
  assert.ok(!before.notes.some((n) => /Aeroporto/.test(n)));

  state.owned["M5782"] = 1;
  const after = engine.stationBreakdown(station, state);
  assert.ok(after.notes.some((n) => /Aeroporto: \+25% na Linha E/.test(n)));
  assert.equal(after.total, Math.round(before.baseIncome * 1.25));
  assert.ok(engine.activeBonuses(state).some((b) => /Aeroporto/.test(b)));
});

test("a completed line gives +25% to its stations and shows up as a bonus", () => {
  const state = engine.defaultState(1000);
  assert.deepEqual(engine.completedLines(state).map((l) => l.id), []);

  const before = engine.stationIncome("M5726", state); // 5
  for (const id of lineIds("MD")) {
    state.owned[id] = 1;
    state.lines.MD = state.lines.MD || {};
    state.lines.MD[id] = 1;
  }

  assert.ok(engine.completedLines(state).some((l) => l.id === "MD"));
  const after = engine.stationBreakdown("M5726", state);
  // 4 × 1,25 (Trindade) × 1,25 (Linha D completa) × 1,10 (interface em 2 linhas) = 6,875 → 7
  assert.equal(after.total, 7);
  assert.ok(after.total > before);
  assert.ok(after.notes.some((n) => /Linha D completa: \+25%/.test(n)));
  assert.ok(after.notes.some((n) => /Interface em 2 linhas: \+10%/.test(n)));
  assert.ok(engine.activeBonuses(state).some((b) => /Linha D completa/.test(b)));
});

test("buying a reachable station spends money, adds the edge and reports the real gain", () => {
  const state = engine.defaultState(1000);
  const preview = engine.previewBuy(state, "M5699");
  assert.equal(preview.gain, 4);
  assert.equal(preview.incomeAfter, 13);

  const res = engine.buy(state, "M5699");
  assert.equal(res.ok, true);
  assert.equal(res.cost, 134);
  assert.equal(res.gain, 4);
  assert.equal(state.money, 366);
  assert.equal(state.owned.M5699, 1);
  assert.ok(state.edges.includes("M5699|M5726"));
  assert.deepEqual(res.completedLines, []);
  assert.equal(engine.totalIncome(state), 13);
});

test("buying a locked station fails and costs nothing", () => {
  const state = engine.defaultState(1000);
  const res = engine.buy(state, "M5777"); // Salgueiros, a meio da Linha D, sem troços abertos
  assert.equal(res.ok, false);
  assert.equal(res.reason, "locked");
  assert.equal(state.money, 500);
});

test("upgrading a station reports the level and the real gain", () => {
  const state = engine.defaultState(1000);
  const res = engine.upgrade(state, "M5726");
  assert.equal(res.ok, true);
  assert.equal(res.level, 2);
  assert.equal(res.cost, 248);
  assert.equal(res.gain, 5);
  assert.equal(state.money, 252);
  assert.equal(state.owned.M5726, 2);
});

test("offline earnings pay 50% of the income, stop at 2 hours and ignore short gaps", () => {
  const state = engine.defaultState(0);
  const hour = 60 * 60 * 1000;
  const short = engine.offlineEarnings(state, 30 * 1000);
  assert.equal(short.amount, 0);

  const oneHour = engine.offlineEarnings(state, hour);
  assert.equal(oneHour.amount, Math.floor(9 * 0.5 * 3600));
  assert.equal(oneHour.capped, false);

  const long = engine.offlineEarnings(state, 5 * hour);
  assert.equal(long.capped, true);
  assert.equal(long.ms, OFFLINE_CAP_MS);
  assert.equal(long.amount, Math.floor(9 * 0.5 * (OFFLINE_CAP_MS / 1000)));
});

test("goals pay their reward once when the target is reached", () => {
  const state = engine.defaultState(1000);
  const maStops = lineIds("MA");
  for (const id of maStops) {
    state.owned[id] = 1;
    state.lines.MA[id] = 1;
  }
  const moneyBefore = state.money;
  const claimed = engine.checkGoals(state);
  const ids = claimed.map((g) => g.id);
  assert.ok(ids.includes("linhaA"));
  assert.ok(ids.includes("ligar10"));
  const rewards = claimed.reduce((sum, g) => sum + g.reward, 0);
  assert.equal(state.money, moneyBefore + rewards);
  assert.equal(state.totalEarned, rewards);
  assert.deepEqual(engine.checkGoals(state), []);

  const list = engine.goals(state);
  const linhaA = list.find((g) => g.id === "linhaA");
  assert.equal(linhaA.claimed, true);
  assert.equal(linhaA.progress, linhaA.target);
  const rendimento = list.find((g) => g.id === "rendimento");
  assert.equal(rendimento.claimed, false);
});

test("the upgrade goal counts total upgrade levels", () => {
  const state = engine.defaultState(1000);
  state.owned.M5726 = 4;
  state.owned.M5713 = 3; // 3 + 2 = 5 melhorias
  const claimed = engine.checkGoals(state);
  assert.ok(claimed.some((g) => g.id === "melhorias"));
});

test("reform needs the total earned threshold and keeps a permanent bonus", () => {
  const state = engine.defaultState(1000);
  state.totalEarned = PRESTIGE_BASE - 1;
  assert.equal(engine.reformInfo(state).canReform, false);
  assert.equal(engine.reform(state, 2000).ok, false);

  state.totalEarned = PRESTIGE_BASE;
  state.owned.M5699 = 2;
  state.money = 99999;
  const info = engine.reformInfo(state);
  assert.equal(info.canReform, true);
  assert.equal(info.percentNow, 0);
  assert.equal(info.percentNext, 15);

  const res = engine.reform(state, 2000);
  assert.equal(res.ok, true);
  const next = res.state;
  assert.equal(next.prestige, 1);
  assert.equal(next.version, SAVE_VERSION);
  assert.equal(next.money, 500);
  assert.deepEqual(Object.keys(next.owned).sort(), ["M5713", "M5726"]);
  assert.equal(next.totalEarned, PRESTIGE_BASE);
  assert.equal(engine.totalIncome(next), 11); // Trindade 6 + Lapa 5
  assert.equal(engine.reformInfo(next).threshold, PRESTIGE_BASE * 2);
  assert.ok(engine.activeBonuses(next).some((b) => /Reforma da rede: ×1,15/.test(b)));
});

test("version 5 and 6 saves migrate to the current version without losing progress", () => {
  const old = {
    version: 5,
    money: 1234,
    owned: { M5726: 3, M5713: 2, M5699: 1 },
    edges: ["M5699|M5726", "M5713|M5726"],
  };
  const s = engine.migrate(old, 5000);
  assert.equal(s.version, SAVE_VERSION);
  assert.equal(s.money, 1234);
  assert.deepEqual(s.owned, { M5726: 3, M5713: 2, M5699: 1 });
  assert.deepEqual(s.edges.slice().sort(), ["M5699|M5726", "M5713|M5726"]);
  assert.deepEqual(s.goals, []);
  assert.equal(s.prestige, 0);
  assert.equal(s.dark, false);
  assert.equal(s.lastSeen, 5000);
  assert.equal(s.totalEarned, 0);
  // As estações antigas ficam abertas na primeira linha que usa os troços comprados.
  assert.deepEqual(s.lines.MA, { M5726: 1, M5713: 1, M5699: 1 });
  assert.equal(Object.keys(s.lines).length, 1);
  assert.deepEqual(s.fleet, []);
  assert.equal(s.fare, "none");
  assert.equal(s.reputation, 60);
  assert.equal(s.loan, null);
  assert.deepEqual(s.upgrades, { tariff: 0, speed: 0, wear: 0 });
  assert.equal(engine.migrate({ version: 6, owned: { M5726: 1, M5713: 1 } }, 6000).version, SAVE_VERSION);
});

test("normalize fixes bad fields and drops unknown stations and edges", () => {
  const s = engine.migrate({
    version: SAVE_VERSION,
    money: -5,
    totalEarned: "abc",
    owned: { M5726: 2, NOPE: 3, M5699: 0 },
    edges: ["NOPE|M5726", "M5726|M5782", "M5713|M5726"],
    goals: ["linhaA", "nao-existe"],
    prestige: 2.9,
    dark: true,
    lastSeen: 123,
  }, 9999);
  assert.equal(s.money, 500);
  assert.equal(s.totalEarned, 0);
  assert.deepEqual(s.owned, { M5726: 2, M5713: 1 });
  assert.deepEqual(s.edges, ["M5713|M5726"]);
  assert.deepEqual(s.goals, ["linhaA"]);
  assert.equal(s.prestige, 2);
  assert.equal(s.dark, true);
  assert.equal(s.lastSeen, 123);
  assert.equal(engine.migrate({ version: 1 }, 1), null);
  assert.equal(engine.migrate(null, 1), null);
});

test("export and import round-trip, and invalid imports are rejected", () => {
  const state = engine.defaultState(1000);
  engine.buy(state, "M5699");
  state.dark = true;
  const text = engine.exportSave(state);
  const back = engine.parseImport(text, 2000);
  assert.deepEqual(back, state);

  const fromV5 = engine.parseImport(JSON.stringify({ version: 5, money: 700, owned: { M5726: 1, M5713: 1 }, edges: [] }), 2000);
  assert.equal(fromV5.version, SAVE_VERSION);
  assert.equal(fromV5.money, 700);

  assert.throws(() => engine.parseImport("not json", 1), /Save inválido/);
  assert.throws(() => engine.parseImport(JSON.stringify({ version: 1, owned: {} }), 1), /Save inválido/);
  assert.throws(() => engine.parseImport(JSON.stringify({ version: SAVE_VERSION }), 1), /Save inválido/);
});

test("neighbour info lists adjacent stations with their lines", () => {
  const vila = engine.neighborInfo("M5813");
  assert.equal(vila.length, 1);
  assert.equal(vila[0].name, "Hospital Santos Silva");
  assert.deepEqual(vila[0].lines, ["D"]);

  const trindade = engine.neighborInfo("M5726");
  assert.ok(trindade.length > 0);
  for (const n of trindade) {
    assert.equal(typeof n.name, "string");
    assert.ok(Array.isArray(n.lines));
  }
});

test("stats summarise earnings, stations, income and active bonuses", () => {
  const state = engine.defaultState(1000);
  state.totalEarned = 450;
  engine.buy(state, "M5699");
  const s = engine.stats(state);
  assert.equal(s.totalEarned, 450);
  assert.equal(s.stations, 3);
  assert.equal(s.totalStations, networkData.stations.length);
  assert.equal(s.income, engine.totalIncome(state));
  assert.deepEqual(s.bonuses, engine.activeBonuses(state));
  assert.ok(s.bonuses.length >= 1);
});
