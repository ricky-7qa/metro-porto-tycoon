import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const dataSource = readFileSync(new URL("data/metro-network.js", root), "utf8");
const networkData = JSON.parse(dataSource.slice(dataSource.indexOf("{"), dataSource.lastIndexOf("}") + 1));
const engineSource = readFileSync(new URL("engine.js", root), "utf8");
const gameSource = readFileSync(new URL("game.js", root), "utf8");

function makeClassList() {
  const set = new Set();
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c),
    toggle(c, force) {
      const on = force === undefined ? !set.has(c) : !!force;
      if (on) set.add(c); else set.delete(c);
      return on;
    },
    _set: set,
  };
}

// Minimal browser, Leaflet and localStorage stubs so engine.js + game.js can run in Node.
function bootGame(options = {}) {
  const elements = {};
  const makeElement = (id) => ({
    id, textContent: "", innerHTML: "", className: "", disabled: false, value: "",
    style: {}, dataset: {}, onclick: null, onchange: null, files: [],
    classList: makeClassList(),
    focus() { this.focused = true; },
    click() {},
    remove() {},
    addEventListener(type, fn) { (this._handlers = this._handlers || {})[type] = fn; },
    setAttribute(k, v) { this[k] = String(v); },
    getAttribute(k) { return this[k] == null ? null : this[k]; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    closest() { return null; },
  });
  for (const id of [
    "money", "income", "panel", "panelTitle", "panelInfo", "actionBtn", "closePanel",
    "zoomIn", "zoomOut", "toast", "saveHint", "centerMap", "centerStation", "menuBtn",
    "menu", "menuBody", "closeMenu", "importFile", "panelLines", "panelServices",
    "linesPanel", "sidePanel", "tabLines", "tabFleet", "tabFinance", "fleetPanel", "financePanel",
    "soundBtn", "fsBtn", "eventBanner", "minimap", "speedBtn", "goalChip", "trendLine", "hoverTip",
  ]) {
    elements[id] = makeElement(id);
  }

  const panes = {};
  const layers = [];
  const saved = new Map(options.saved || []);
  const body = { innerHTML: "", classList: makeClassList(), appendChild() {} };

  function circleMarker(latlng, opts = {}) {
    const layer = {
      latlng,
      options: opts,
      handlers: {},
      addTo() { layers.push(layer); return layer; },
      bindTooltip(name) { layer.stationName = name; return layer; },
      on(type, handler) { layer.handlers[type] = handler; return layer; },
      setStyle() { return layer; },
      setLatLng(next) { layer.latlng = next; return layer; },
      isTooltipOpen() { return false; },
      openTooltip() {},
      closeTooltip() {},
    };
    return layer;
  }

  const map = {
    views: [],
    setView(center, zoom) { this.views.push({ center, zoom }); return this; },
    createPane(name) { panes[name] = { style: {} }; },
    getPane(name) { return panes[name]; },
    fitBounds() { this.fitBoundsCalls = (this.fitBoundsCalls || 0) + 1; },
    zoomIn() {}, zoomOut() {}, on() {}, removeLayer() {},
    getZoom() { return 14; },
  };

  const sandbox = {
    window: null,
    document: {
      getElementById: (id) => elements[id] || null,
      body,
      activeElement: null,
    },
    localStorage: {
      getItem: (key) => {
        if (options.throwOnRead) throw new Error("storage blocked");
        return saved.has(key) ? saved.get(key) : null;
      },
      setItem: (key, value) => {
        if (options.throwOnWrite) throw new Error("quota exceeded");
        saved.set(key, String(value));
      },
    },
    L: {
      map: () => map,
      tileLayer: () => ({ addTo() { return this; } }),
      polyline: (points, opts) => ({ points, options: opts, addTo() { return this; } }),
      circleMarker,
      latLngBounds: (bounds) => bounds,
    },
    setTimeout: () => 0,
    clearTimeout: () => {},
    setInterval: () => 1,
    requestAnimationFrame: () => 1,
  };
  sandbox.window = sandbox;
  sandbox.window.METRO_NETWORK_DATA = networkData;
  vm.createContext(sandbox);
  vm.runInContext(engineSource, sandbox, { filename: "engine.js" });
  vm.runInContext(gameSource, sandbox, { filename: "game.js" });

  return { elements, panes, layers, saved, body, map, sandbox };
}

test("decorative map panes do not catch clicks meant for station markers", () => {
  const { panes } = bootGame();
  for (const name of ["bg", "owned", "train"]) {
    assert.ok(panes[name], `pane "${name}" must exist`);
    assert.equal(
      panes[name].style.pointerEvents,
      "none",
      `pane "${name}" is drawn above the station markers and must ignore pointer events`
    );
  }
});

test("clicking a reachable station opens its panel and buying it works", () => {
  const app = bootGame();
  const stations = app.layers.filter((layer) => layer.stationName);

  const bolhao = stations.find((layer) => layer.stationName === "Bolhão");
  assert.ok(bolhao, "Bolhão marker exists");
  assert.equal(typeof bolhao.handlers.click, "function");

  bolhao.handlers.click();
  assert.equal(app.elements.panelTitle.textContent, "Bolhão");
  assert.equal(app.elements.actionBtn.dataset.mode, "buy");
  assert.equal(app.elements.actionBtn.disabled, false);
  assert.match(app.elements.panelInfo.textContent, /5 linhas = base 4/);
  assert.match(app.elements.panelInfo.textContent, /Comprar rende \+4 €\/s/);

  app.elements.actionBtn.onclick();
  assert.match(app.elements.money.textContent, /366$/);
  assert.match(app.elements.income.textContent, /\+13 €\/s/);
  assert.match(app.elements.toast.textContent, /Compraste Bolhão · \+4 €\/s/);
  assert.deepEqual(JSON.parse(app.saved.get("mptPlayV6")).owned, { M5726: 1, M5713: 1, M5699: 1 });
});

test("clicking an owned station opens its upgrade panel and upgrading it works", () => {
  const app = bootGame();
  const stations = app.layers.filter((layer) => layer.stationName);
  const trindade = stations.find((layer) => layer.stationName === "Trindade");
  assert.ok(trindade, "Trindade marker exists");
  const incomeBefore = app.elements.income.textContent;

  trindade.handlers.click();
  assert.equal(app.elements.panelTitle.textContent, "Trindade");
  assert.equal(app.elements.actionBtn.dataset.mode, "upgrade");
  assert.equal(app.elements.actionBtn.disabled, false);
  assert.match(app.elements.panelInfo.textContent, /Base: 6 linhas = base 4/);
  assert.match(app.elements.panelInfo.textContent, /Trindade: interface central/);
  const cost = Number(app.elements.actionBtn.dataset.cost);
  assert.ok(cost > 0, "upgrade must have a cost");

  app.elements.actionBtn.onclick();
  assert.equal(app.elements.money.textContent, "€" + (500 - cost));
  assert.notEqual(app.elements.income.textContent, incomeBefore);
  assert.match(app.elements.toast.textContent, /Trindade → nível 2 · \+5 €\/s/);
  const saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.owned.M5726, 2);
  assert.equal(saved.edges.length, 1);
});

test("clicking a station outside the network shows the locked panel with neighbours", () => {
  const app = bootGame();
  const stations = app.layers.filter((layer) => layer.stationName);
  const salgueiros = stations.find((layer) => layer.stationName === "Salgueiros");
  assert.ok(salgueiros, "Salgueiros marker exists (mid line D, not connected yet)");

  salgueiros.handlers.click();
  assert.equal(app.elements.panelTitle.textContent, "Salgueiros");
  assert.equal(app.elements.panel.style.display, "block");
  assert.equal(app.elements.actionBtn.textContent, "Bloqueada");
  assert.equal(app.elements.actionBtn.dataset.mode, "");
  assert.equal(app.elements.actionBtn.disabled, true);
  assert.match(app.elements.panelInfo.textContent, /Ainda não podes comprar/);
  assert.match(app.elements.panelInfo.textContent, /Vizinhos: Combatentes \(Linha D\); Pólo Universitário \(Linha D\)/);
});

test("offline earnings from a saved game are granted on boot and shown in a toast", () => {
  const now = Date.now();
  const oldSave = {
    version: 6,
    money: 500,
    totalEarned: 0,
    owned: { M5726: 1, M5713: 1 },
    edges: ["M5713|M5726"],
    goals: [],
    prestige: 0,
    dark: false,
    lastSeen: now - 60 * 60 * 1000,
  };
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(oldSave)]] });
  assert.match(app.elements.toast.textContent, /Enquanto estiveste fora ganhaste €/);
  // Income is 9 €/s (Trindade 5 + Lapa 4); offline pays 50% for 1 hour = 16200.
  const money = Number(app.elements.money.textContent.replace(/\D/g, ""));
  assert.equal(money, 16700);
  const saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.money, 16700);
});

test("a version 5 save is migrated without losing progress", () => {
  const oldSave = {
    version: 5,
    money: 1234,
    owned: { M5726: 3, M5713: 2, M5699: 1 },
    edges: ["M5699|M5726", "M5713|M5726"],
  };
  const app = bootGame({ saved: [["mptPlayV5", JSON.stringify(oldSave)]] });
  const saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.version, 7);
  assert.equal(saved.money, 1234);
  assert.deepEqual(saved.owned, { M5726: 3, M5713: 2, M5699: 1 });
  assert.deepEqual(saved.edges.sort(), oldSave.edges.slice().sort());
  assert.deepEqual(saved.goals, []);
  assert.equal(saved.prestige, 0);
  assert.equal(app.map.fitBoundsCalls, 1);
});

test("the game keeps working when localStorage refuses to save", () => {
  const app = bootGame({ throwOnWrite: true });
  assert.equal(app.elements.money.textContent, "€500");
  assert.match(app.elements.toast.textContent, /Não foi possível guardar/);
  const bolhao = app.layers.find((layer) => layer.stationName === "Bolhão");
  bolhao.handlers.click();
  app.elements.actionBtn.onclick();
  assert.match(app.elements.money.textContent, /366$/);
});

test("the game keeps working when localStorage is blocked for reading", () => {
  const app = bootGame({ throwOnRead: true });
  assert.equal(app.elements.money.textContent, "€500");
  const bolhao = app.layers.find((layer) => layer.stationName === "Bolhão");
  bolhao.handlers.click();
  assert.equal(app.elements.actionBtn.dataset.mode, "buy");
});

test("the menu shows stats, active bonuses, goals and the reform section", () => {
  const app = bootGame();
  app.elements.menuBtn.onclick();
  assert.equal(app.elements.menu.style.display, "block");
  const html = app.elements.menuBody.innerHTML;
  assert.match(html, /Total ganho/);
  assert.match(html, /Rendimento/);
  assert.match(html, /Trindade: interface central/);
  assert.match(html, /Liga 10 estações/);
  assert.match(html, /Completa a Linha A/);
  assert.match(html, /Exportar save/);
  assert.match(html, /Importar save/);
  assert.match(html, /Reforma da rede/);
  assert.match(html, /perdes estações/i);
});

test("dark map mode from the save is applied to the page", () => {
  const save = {
    version: 6, money: 500, totalEarned: 0,
    owned: { M5726: 1, M5713: 1 }, edges: ["M5713|M5726"],
    goals: [], prestige: 0, dark: true, lastSeen: Date.now(),
  };
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(save)]] });
  assert.equal(app.body.classList.contains("dark"), true);
});

// ---------- Gestão: linhas, frota e finanças ----------
function fire(el, type, selector, attrs) {
  const button = { disabled: false, getAttribute: (k) => (attrs || {})[k] || null };
  const event = { target: { closest: (sel) => (sel.includes(selector) ? button : null) } };
  assert.equal(typeof el._handlers[type], "function", `missing ${type} listener`);
  el._handlers[type](event);
}

function richSave(money) {
  return {
    version: 7, money, totalEarned: 0,
    owned: { M5726: 1, M5713: 1 },
    lines: { MA: { M5726: 1, M5713: 1 } },
    edges: ["M5713|M5726"],
    goals: [], prestige: 0, dark: false, lastSeen: Date.now(),
  };
}

test("the side panel switches between lines, fleet and finance tabs", () => {
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(richSave(5000))]] });
  assert.match(app.elements.linesPanel.innerHTML, /Linha A/);

  app.elements.tabFleet.onclick();
  assert.equal(app.elements.fleetPanel.style.display, "");
  assert.equal(app.elements.linesPanel.style.display, "none");
  const fleetHtml = app.elements.fleetPanel.innerHTML;
  for (const name of ["Eurotram", "Flexity Swift", "Tram-Train", "CRRC CT"]) assert.match(fleetHtml, new RegExp(name));
  assert.match(fleetHtml, /data-buy-train="eurotram"/);
  assert.match(fleetHtml, /Ainda não tens comboios/);

  app.elements.tabFinance.onclick();
  const finHtml = app.elements.financePanel.innerHTML;
  assert.match(finHtml, /Controlo de bilhete/);
  assert.match(finHtml, /Empréstimo/);
  assert.match(finHtml, /Upgrades globais/);
  assert.match(finHtml, /Registo recente/);
  assert.match(finHtml, /data-take-loan="500"/);
  assert.match(finHtml, /Reputação/);

  app.elements.tabLines.onclick();
  assert.equal(app.elements.linesPanel.style.display, "");
  assert.match(app.elements.linesPanel.innerHTML, /data-line="MA"/);
});

test("a hub can be opened on another line from the station panel with a discount", () => {
  const app = bootGame();
  const trindade = app.layers.find((layer) => layer.stationName === "Trindade");
  trindade.handlers.click();
  assert.match(app.elements.panelLines.innerHTML, /Linha A ✓/);
  assert.match(app.elements.panelLines.innerHTML, /data-open-line="MB"/);
  assert.match(app.elements.panelLines.innerHTML, /−50%/);

  fire(app.elements.panelLines, "click", "[data-pick-line],[data-open-line]", { "data-open-line": "MB" });
  const saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.lines.MB.M5726, 1);
  assert.equal(saved.lines.MA.M5726, 1);
  assert.equal(saved.money, 500 - 85);
  assert.match(app.elements.toast.textContent, /Linha B/);
  assert.match(app.elements.toast.textContent, /hub −50%/);
  assert.match(app.elements.panelLines.innerHTML, /Linha B ✓/);
});

test("an unowned hub station can be bought on a chosen line from its panel", () => {
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(richSave(5000))]] });
  const bolhao = app.layers.find((layer) => layer.stationName === "Bolhão");
  bolhao.handlers.click();
  assert.match(app.elements.panelLines.innerHTML, /data-pick-line="MA"/);
  assert.match(app.elements.panelLines.innerHTML, /Linha B 🔒/);
  app.elements.actionBtn.onclick();
  let saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.lines.MA.M5699, 1);
  assert.equal(saved.lines.MB, undefined);

  // Agora que Bolhão existe na Linha A, abrir na Linha B é uma expansão de hub.
  bolhao.handlers.click();
  assert.match(app.elements.panelLines.innerHTML, /data-open-line="MB"/);
  fire(app.elements.panelLines, "click", "[data-pick-line],[data-open-line]", { "data-open-line": "MB" });
  saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.lines.MB.M5699, 1);
});

test("buying a train and installing a station service work from the panels", () => {
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(richSave(5000))]] });
  app.elements.tabFleet.onclick();
  fire(app.elements.fleetPanel, "click", "[data-buy-train],[data-upgrade-train],[data-repair-train]", { "data-buy-train": "eurotram" });
  let saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.fleet.length, 1);
  assert.equal(saved.fleet[0].model, "eurotram");
  assert.equal(saved.fleet[0].lineId, "MA");
  assert.equal(saved.money, 5000 - 600);
  assert.match(app.elements.toast.textContent, /Eurotram na Linha A/);
  assert.match(app.elements.fleetPanel.innerHTML, /Frota \(1\)/);
  assert.match(app.elements.fleetPanel.innerHTML, /Nv 1 · 2 carr\./);

  const trindade = app.layers.find((layer) => layer.stationName === "Trindade");
  trindade.handlers.click();
  assert.match(app.elements.panelServices.innerHTML, /Máquinas Andante/);
  fire(app.elements.panelServices, "click", "[data-service]", { "data-service": "andante" });
  saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.services.M5726[0], "andante");
  assert.equal(saved.services.M5726.length, 1);
  assert.equal(saved.money, 5000 - 600 - 320);
  assert.match(app.elements.toast.textContent, /Máquinas Andante em Trindade/);
});

test("finance tab actions take a loan and change ticket control", () => {
  const app = bootGame({ saved: [["mptPlayV6", JSON.stringify(richSave(1000))]] });
  app.elements.tabFinance.onclick();
  fire(app.elements.financePanel, "click", "[data-fare],[data-take-loan],[data-repay-loan],[data-buy-upgrade]", { "data-take-loan": "500" });
  let saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.loan.principal, 500);
  assert.equal(saved.loan.remaining, 600);
  assert.equal(saved.money, 1500);
  assert.match(app.elements.financePanel.innerHTML, /Em dívida/);

  fire(app.elements.financePanel, "click", "[data-fare],[data-take-loan],[data-repay-loan],[data-buy-upgrade]", { "data-repay-loan": "all" });
  saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.loan, null);
  assert.equal(saved.money, 900);

  fire(app.elements.financePanel, "click", "[data-fare],[data-take-loan],[data-repay-loan],[data-buy-upgrade]", { "data-fare": "random" });
  saved = JSON.parse(app.saved.get("mptPlayV6"));
  assert.equal(saved.fare, "random");
  assert.match(app.elements.financePanel.innerHTML, /Controlo aleatório/);
});
