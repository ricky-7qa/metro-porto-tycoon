import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const Engine = require("../engine.js");
const { createEngine, TRAIN_MODELS, SERVICES, GLOBAL_UPGRADES, EVENTS, HUB_DISCOUNT, SAVE_VERSION } = Engine;

const dataSource = readFileSync(new URL("../data/metro-network.js", import.meta.url), "utf8");
const networkData = JSON.parse(dataSource.slice(dataSource.indexOf("{"), dataSource.lastIndexOf("}") + 1));
const engine = createEngine(networkData);
const lineIds = (id) => networkData.lines.find((l) => l.id === id).stops.map((st) => st.id);

test("a hub is only open on the line where it was bought, until bought on another line", () => {
  const state = engine.defaultState(1000);
  // Trindade e Lapa começam abertas só na Linha A.
  assert.equal(engine.lineOwns(state, "MA", "M5726"), true);
  assert.equal(engine.lineOwns(state, "MB", "M5726"), false);
  const mb = engine.openInfo(state, "M5726", "MB");
  assert.equal(mb.status, "open");
  assert.equal(mb.kind, "hub");
  assert.equal(mb.discount, HUB_DISCOUNT);
  const plain = engine.buyCost("M5713", "M5726");
  assert.equal(mb.cost, Math.round(plain * HUB_DISCOUNT));

  const incomeBefore = engine.totalIncome(state);
  const res = engine.buy(state, "M5726", "MB");
  assert.equal(res.ok, true);
  assert.equal(res.kind, "hub");
  assert.equal(engine.lineOwns(state, "MB", "M5726"), true);
  assert.equal(engine.lineOwns(state, "MA", "M5726"), true);
  // A interface em duas linhas dá +10% à estação.
  assert.equal(engine.totalIncome(state) - incomeBefore, 1);
  assert.ok(engine.stationBreakdown("M5726", state).notes.some((n) => /Interface em 2 linhas: \+10%/.test(n)));
  // Comprar outra vez na mesma linha falha.
  assert.equal(engine.buy(state, "M5726", "MB").ok, false);
  assert.equal(engine.buy(state, "M5726", "MB").reason, "owned");
});

test("an unopened line can start at a terminus or at a hub, never in the middle", () => {
  const state = engine.defaultState(1000);
  state.money = 5000;
  // A meio da Linha D, sem troços abertos: bloqueada.
  assert.equal(engine.openInfo(state, "M5777", "MD").status, "locked"); // Salgueiros
  // Extremo da Linha D (Hospital São João): pode iniciar a linha.
  const start = engine.openInfo(state, "M5791", "MD");
  assert.equal(start.status, "open");
  assert.equal(start.kind, "start");
  const res = engine.buy(state, "M5791", "MD");
  assert.equal(res.ok, true);
  assert.equal(res.kind, "start");
  assert.equal(engine.lineOwns(state, "MD", "M5791"), true);
  // Depois de abrir o extremo, o vizinho já é "next".
  const nextId = lineIds("MD")[1];
  const next = engine.openInfo(state, nextId, "MD");
  assert.equal(next.kind, "next");
  assert.equal(next.from, "M5791");
});

test("buying a station only adds edges and trains on that line", () => {
  const state = engine.defaultState(1000);
  state.money = 5000;
  engine.buy(state, "M5699", "MA"); // Bolhão na Linha A
  assert.deepEqual(state.lines.MA, { M5726: 1, M5713: 1, M5699: 1 });
  assert.equal(engine.lineOwns(state, "MB", "M5699"), false);
  // Na Linha B a estação já existe, por isso abrir lá é uma expansão de hub com desconto.
  const hub = engine.openInfo(state, "M5699", "MB");
  assert.equal(hub.status, "open");
  assert.equal(hub.kind, "hub");
  // A meio da Linha D continua bloqueada.
  assert.equal(engine.openInfo(state, "M5777", "MD").status, "locked");
  assert.equal(engine.eligibleLinesForTrain(state).map((l) => l.id).includes("MA"), true);
  assert.equal(engine.eligibleLinesForTrain(state).map((l) => l.id).includes("MB"), false);
  const train = engine.buyTrain(state, "MB", "eurotram");
  assert.equal(train.ok, false);
  assert.equal(train.reason, "line");
  // Abrir Bolhão na Linha B cria a estação nessa linha mas não abre troços novos sozinho.
  const edgesBefore = state.edges.length;
  const res = engine.buy(state, "M5699", "MB");
  assert.equal(res.ok, true);
  assert.equal(res.kind, "hub");
  assert.equal(engine.lineOwns(state, "MB", "M5699"), true);
  assert.equal(state.edges.length, edgesBefore);
});

test("fleet models have the four expected types with progression", () => {
  const models = Object.values(TRAIN_MODELS);
  assert.deepEqual(models.map((m) => m.name), ["Eurotram", "Flexity Swift", "Tram-Train", "CRRC CT"]);
  assert.deepEqual(models.map((m) => m.cars), [2, 2, 3, 3]);
  for (let i = 1; i < models.length; i++) {
    assert.ok(models[i].cost > models[i - 1].cost, "cost grows with the model");
    assert.ok(models[i].capacity > models[i - 1].capacity, "capacity grows with the model");
  }
  const state = engine.defaultState(1000);
  state.money = 10000;
  const res = engine.buyTrain(state, "MA", "eurotram");
  assert.equal(res.ok, true);
  const tr = res.train;
  assert.equal(state.money, 10000 - TRAIN_MODELS.eurotram.cost);
  assert.deepEqual({ level: tr.level, health: tr.health, trips: tr.trips, revenue: tr.revenue, passengers: tr.passengers }, { level: 1, health: 100, trips: 0, revenue: 0, passengers: 0 });
  assert.equal(tr.id, "T1");
  assert.equal(engine.trainCars(tr), 2);
  assert.equal(engine.trainIncome(tr, state), 4); // 1 × 120 × 0,05 − 2 = 4 €/s
  const baseIncome = engine.totalIncome(state);
  assert.equal(baseIncome, 9 + 4);
  // Subir ao nível 3 acrescenta a 3.ª carruagem e mais capacidade e velocidade.
  tr.level = 3;
  assert.equal(engine.trainCars(tr), 3);
  assert.ok(engine.trainCapacity(tr) > TRAIN_MODELS.eurotram.capacity);
  assert.ok(engine.trainSpeed(tr, state) > 1);
  // Um Tram-Train já tem 3 carruagens no nível 1.
  assert.equal(engine.trainCars({ model: "tramtrain", level: 1 }), 3);
  assert.equal(engine.trainCars({ model: "crrc", level: 2 }), 3);
});

test("trains wear with time, stop earning at zero health and can be repaired by line", () => {
  const state = engine.defaultState(1000);
  state.money = 5000;
  const a = engine.buyTrain(state, "MA", "eurotram").train;
  const b = engine.buyTrain(state, "MA", "flexity").train;
  const before = engine.tick(state, 60, 5000);
  assert.ok(a.health < 100, "health drops over time");
  assert.ok(b.health < 100);
  assert.ok(a.revenue > 0, "a working train earns ticket revenue");
  // 60 s de rendimento: estações (9 €/s) + comboios (cerca de 11 €/s).
  assert.ok(before.gain >= 9 * 60, "tick pays at least the station income");
  assert.ok(before.gain <= 25 * 60, "tick pays station income plus fleet income");
  assert.ok(a.progress >= 0 && a.progress < 1);
  const cost = engine.lineRepairCost(state, "MA");
  assert.ok(cost > 0);
  const moneyBefore = state.money;
  const rep = engine.repairLine(state, "MA");
  assert.equal(rep.ok, true);
  assert.equal(rep.count, 2);
  assert.equal(state.money, moneyBefore - cost);
  assert.equal(a.health, 100);
  assert.equal(b.health, 100);
  assert.equal(engine.repairLine(state, "MA").ok, false);

  a.health = 0;
  assert.equal(engine.trainIncome(a, state), 0);
  const upMoney = state.money;
  const up = engine.upgradeTrain(state, a.id);
  assert.equal(up.ok, true);
  assert.equal(a.level, 2);
  assert.equal(state.money, upMoney - up.cost);
});

test("services add passive income, tariff bonus and capacity to an opened station", () => {
  const state = engine.defaultState(1000);
  state.money = 5000;
  assert.equal(engine.installService(state, "M5777", "andante").reason, "notOwned");
  const before = engine.stationBreakdown("M5726", state).total;
  const moneyBefore = state.money;
  const res = engine.installService(state, "M5726", "shops");
  assert.equal(res.ok, true);
  assert.equal(state.money, moneyBefore - SERVICES.shops.cost);
  assert.equal(engine.installService(state, "M5726", "shops").reason, "installed");
  const after = engine.stationBreakdown("M5726", state);
  // Lojas: +12 €/s por nível (nível 1).
  assert.equal(after.total, before + SERVICES.shops.income);
  const capBefore = engine.stationCapacity(state, "M5726");
  engine.installService(state, "M5726", "lifts");
  assert.ok(engine.stationCapacity(state, "M5726") > capBefore);
  engine.installService(state, "M5726", "andante");
  assert.ok(engine.stationBreakdown("M5726", state).total > after.total);
  assert.equal(engine.serviceList().length, 5);
});

test("global upgrades change income, speed and wear", () => {
  assert.equal(engine.globalUpgrades(engine.defaultState(1000)).length, 3);
  const state = engine.defaultState(1000);
  state.money = 10000;
  state.owned.M5726 = 10;
  state.owned.M5713 = 10;
  const base = engine.totalIncome(state);
  const res = engine.buyGlobalUpgrade(state, "tariff");
  assert.equal(res.ok, true);
  assert.equal(state.upgrades.tariff, 1);
  assert.ok(engine.totalIncome(state) > base);
  const tr = { id: "T1", lineId: "MA", model: "eurotram", level: 1, health: 100 };
  const speed0 = engine.trainSpeed(tr, state);
  const wear0 = engine.tick(state, 60, 1000);
  assert.ok(wear0.gain > 0);
  state.upgrades.speed = 2;
  state.upgrades.wear = 2;
  assert.ok(engine.trainSpeed(tr, state) > speed0);
  const s1 = engine.defaultState(1000);
  const s2 = engine.defaultState(1000);
  s1.fleet.push({ ...tr });
  s2.fleet.push({ ...tr });
  s2.upgrades.wear = 2;
  engine.tick(s1, 100, 1000);
  engine.tick(s2, 100, 1000);
  assert.ok(s2.fleet[0].health > s1.fleet[0].health, "preventive maintenance reduces wear");
  const maxed = engine.buyGlobalUpgrade(state, "unknown");
  assert.equal(maxed.ok, false);
});

test("fare control changes revenue and pulls reputation over time", () => {
  const state = engine.defaultState(1000);
  state.fare = "full";
  const tr = { id: "T1", lineId: "MA", model: "eurotram", level: 1, health: 100 };
  state.fleet.push(tr);
  const noFare = engine.trainIncome(tr, { ...state, fare: "none" });
  assert.ok(engine.trainIncome(tr, state) > noFare);
  assert.equal(engine.setFareMode(state, "nope").ok, false);
  for (let i = 0; i < 200; i++) engine.tick(state, 1, 1000 + i * 1000);
  assert.ok(state.reputation < 50, "reputation falls with full ticket control");
  assert.ok(engine.FARE_MODES.random.revenue > engine.FARE_MODES.none.revenue);
  assert.ok(engine.FARE_MODES[state.fare] || state.fare === "full");
});

test("random events raise or cut demand until they expire", () => {
  const state = engine.defaultState(0);
  state.nextEventAt = 5000;
  let rng = () => 0; // escolhe o primeiro evento: Jogo no Estádio do Dragão (+35%)
  const early = engine.maybeStartEvent(state, 4000, rng);
  assert.equal(early, null);
  const ev = engine.maybeStartEvent(state, 5000, rng);
  assert.equal(ev.id, EVENTS[0].id);
  assert.equal(ev.mult, 1.35);
  assert.ok(state.nextEventAt > 5000);
  const noEv = engine.tick({ ...state, event: null }, 10, 6000).gain;
  const withEv = engine.tick(state, 10, 6000).gain;
  assert.ok(withEv > noEv);
  assert.equal(engine.activeEvent(state, 5000 + ev.remaining), null);
  assert.equal(state.event, null, "expired event is cleared");
  assert.ok(engine.EVENTS.some((e) => e.mult < 1), "there are negative events too");
});

test("loans give money now and must be repaid with interest", () => {
  const state = engine.defaultState(1000);
  const offer = engine.loanOffer(state);
  assert.ok(offer.options.includes(500));
  assert.equal(engine.takeLoan(state, 999999).ok, false);
  const moneyBefore = state.money;
  const res = engine.takeLoan(state, 500);
  assert.equal(res.ok, true);
  assert.equal(state.money, moneyBefore + 500);
  assert.equal(state.loan.principal, 500);
  assert.equal(state.loan.remaining, 600);
  assert.equal(engine.takeLoan(state, 500).reason, "active");
  assert.equal(engine.repayLoan(state, 100).remaining, 500);
  state.money = 1000;
  const done = engine.repayLoan(state, null);
  assert.equal(done.cleared, true);
  assert.equal(state.loan, null);
  assert.equal(state.money, 500);
  assert.equal(engine.repayLoan(state, 100).reason, "noLoan");
});

test("lost and found pays an immediate reward and writes a log entry", () => {
  const state = engine.defaultState(1000);
  const reward = engine.lostFoundReward(state);
  assert.ok(reward > 0);
  const res = engine.collectLostFound(state, 5000);
  assert.equal(res.reward, reward);
  assert.equal(state.money, 500 + reward);
  assert.equal(state.totalEarned, reward);
  assert.ok(state.logs[0].text.includes("Objeto perdido"));
  assert.equal(state.logs[0].t, 5000);
  engine.addLog(state, "Teste");
  assert.equal(state.logs[0].text, "Teste");
});

test("save version 7 keeps lines, fleet, services, upgrades, loans and logs", () => {
  const state = engine.defaultState(1000);
  state.money = 20000;
  engine.buy(state, "M5699", "MA");
  engine.buy(state, "M5726", "MB");
  engine.buyTrain(state, "MA", "eurotram");
  engine.installService(state, "M5726", "wifi");
  engine.buyGlobalUpgrade(state, "speed");
  engine.takeLoan(state, 500);
  engine.setFareMode(state, "random");
  engine.tick(state, 30, 2000);
  const text = engine.exportSave(state);
  const back = engine.parseImport(text, 9000);
  assert.equal(back.version, SAVE_VERSION);
  assert.deepEqual(back, state);
  assert.equal(engine.lineOwns(back, "MB", "M5726"), true);
  assert.equal(back.fleet.length, 1);
  assert.equal(back.fleet[0].model, "eurotram");
  assert.deepEqual(back.services.M5726, ["wifi"]);
  assert.equal(back.upgrades.speed, 1);
  assert.equal(back.loan.principal, 500);
  assert.equal(back.fare, "random");
  assert.ok(back.logs.length > 0);
  // Missões novas: frota e linhas abertas.
  const more = engine.goals(state);
  const fleetGoal = more.find((g) => g.id === "frota2");
  assert.ok(fleetGoal, "fleet mission exists");
  assert.equal(fleetGoal.progress, 1);
});
