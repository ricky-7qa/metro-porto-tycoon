import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const dataSource = readFileSync(new URL("data/metro-network.js", root), "utf8");
const networkData = JSON.parse(dataSource.slice(dataSource.indexOf("{"), dataSource.lastIndexOf("}") + 1));
const gameSource = readFileSync(new URL("game.js", root), "utf8");

// Minimal browser, Leaflet and localStorage stubs so game.js can run in Node.
function bootGame() {
  const elements = {};
  const makeElement = (id) => ({
    id, textContent: "", innerHTML: "", className: "", disabled: false,
    style: {}, dataset: {}, onclick: null,
  });
  for (const id of ["money", "income", "panel", "panelTitle", "panelInfo", "actionBtn", "closePanel", "zoomIn", "zoomOut", "toast"]) {
    elements[id] = makeElement(id);
  }

  const panes = {};
  const layers = [];
  const saved = new Map();

  function circleMarker(latlng, options = {}) {
    const layer = {
      latlng,
      options,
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
    setView() { return this; },
    createPane(name) { panes[name] = { style: {} }; },
    getPane(name) { return panes[name]; },
    fitBounds() {}, zoomIn() {}, zoomOut() {}, on() {}, removeLayer() {},
    getZoom() { return 14; },
  };

  const sandbox = {
    window: null,
    document: { getElementById: (id) => elements[id] || null, body: { innerHTML: "" } },
    localStorage: {
      getItem: (key) => (saved.has(key) ? saved.get(key) : null),
      setItem: (key, value) => saved.set(key, String(value)),
    },
    L: {
      map: () => map,
      tileLayer: () => ({ addTo() { return this; } }),
      polyline: (points, options) => ({ points, options, addTo() { return this; } }),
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
  vm.runInContext(gameSource, sandbox, { filename: "game.js" });

  return { elements, panes, layers, saved };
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

  app.elements.actionBtn.onclick();
  assert.match(app.elements.money.textContent, /366$/);
  assert.match(app.elements.income.textContent, /\+12 €\/s/);
  assert.deepEqual(JSON.parse(app.saved.get("mptPlayV5")).owned, { M5726: 1, M5713: 1, M5699: 1 });
});
