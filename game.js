/**
 * Metro Porto Tycoon — jogo simples: comprar e melhorar estações
 */
(function () {
  "use strict";

  const networkData = window.METRO_NETWORK_DATA;
  if (!networkData || !networkData.stations || !networkData.lines) {
    document.body.innerHTML = "<p style='padding:2rem;color:#fff'>Erro: dados em falta.</p>";
    return;
  }

  const lineColors = Object.fromEntries(networkData.lines.map((l) => [l.id, l.color]));
  const stationsById = Object.fromEntries(networkData.stations.map((s) => [s.id, s]));
  // On touch screens, draw bigger dots so a finger can hit a station more easily.
  const touchPad = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 5 : 0;

  const neighbors = {};
  networkData.stations.forEach((s) => { neighbors[s.id] = new Set(); });
  networkData.lines.forEach((line) => {
    const stops = (line.stops || []).filter((st) => stationsById[st.id]);
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i].id, b = stops[i + 1].id;
      if (neighbors[a] && neighbors[b]) {
        neighbors[a].add(b);
        neighbors[b].add(a);
      }
    }
  });

  function distKm(a, b) {
    const R = 6371;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLon = ((b.lon - a.lon) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180, lat2 = (b.lat * Math.PI) / 180;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  function edgeKey(id1, id2) {
    return id1 < id2 ? id1 + "|" + id2 : id2 + "|" + id1;
  }

  function buyCost(fromId, toId) {
    const a = stationsById[fromId], b = stationsById[toId];
    if (!a || !b) return 99999;
    return Math.max(80, Math.round(100 + distKm(a, b) * 85));
  }

  function baseYield(id) {
    const s = stationsById[id];
    if (!s) return 1;
    const n = (s.routes || []).length;
    return n >= 4 ? 4 : n >= 2 ? 2 : 1;
  }

  function upgradeCost(id, level) {
    const base = baseYield(id) * 40;
    return Math.round(base * Math.pow(1.55, level));
  }

  function stationIncome(id, level) {
    return baseYield(id) * level;
  }

  const SAVE_KEY = "mptPlayV5";
  const START = "M5726";
  const FREE = "M5713";

  const defaultState = {
    version: 5,
    money: 500,
    owned: { [START]: 1, [FREE]: 1 },
    edges: [edgeKey(START, FREE)],
  };

  let state = (() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return JSON.parse(JSON.stringify(defaultState));
      const s = JSON.parse(raw);
      if (s.version !== 5) return JSON.parse(JSON.stringify(defaultState));
      if (!s.owned || typeof s.owned !== "object") s.owned = { [START]: 1, [FREE]: 1 };
      if (!s.owned[START]) s.owned[START] = 1;
      if (!s.owned[FREE]) s.owned[FREE] = 1;
      if (!Array.isArray(s.edges)) s.edges = [edgeKey(START, FREE)];
      if (!s.edges.includes(edgeKey(START, FREE))) s.edges.push(edgeKey(START, FREE));
      return s;
    } catch {
      return JSON.parse(JSON.stringify(defaultState));
    }
  })();

  function isOwned(id) { return !!state.owned[id]; }
  function levelOf(id) { return state.owned[id] || 0; }

  function totalIncome() {
    let sum = 0;
    for (const id of Object.keys(state.owned)) {
      sum += stationIncome(id, state.owned[id]);
    }
    return Math.max(1, sum);
  }

  function canReach(id) {
    const n = neighbors[id];
    if (!n) return null;
    for (const x of n) {
      if (isOwned(x)) return x;
    }
    return null;
  }

  const map = L.map("map", { zoomControl: false, preferCanvas: true }).setView([41.155, -8.612], 14);
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    subdomains: ["a", "b", "c"], maxZoom: 19, crossOrigin: true,
    attribution: "© OpenStreetMap · Metro do Porto",
  }).addTo(map);

  function routeCoords(line) {
    if (Array.isArray(line.geometry) && line.geometry.length > 1) return line.geometry;
    return (line.stops || []).map((st) => stationsById[st.id]).filter(Boolean).map((s) => [s.lat, s.lon]);
  }

  map.createPane("bg"); map.getPane("bg").style.zIndex = 400;
  map.createPane("owned"); map.getPane("owned").style.zIndex = 430;
  map.createPane("train"); map.getPane("train").style.zIndex = 450;
  // These panes hold only decorative layers. Let clicks pass through to the station markers below them.
  ["bg", "owned", "train"].forEach((name) => { map.getPane(name).style.pointerEvents = "none"; });

  networkData.lines.forEach((l) => {
    const c = routeCoords(l);
    if (c.length < 2) return;
    L.polyline(c, { pane: "bg", color: "#fff", weight: 5, opacity: 0.45, interactive: false }).addTo(map);
    L.polyline(c, { pane: "bg", color: l.color, weight: 2.4, opacity: 0.3, interactive: false }).addTo(map);
  });

  const ownedEdgeLayers = new Map();
  function drawEdge(id1, id2) {
    const key = edgeKey(id1, id2);
    if (ownedEdgeLayers.has(key)) return;
    const a = stationsById[id1], b = stationsById[id2];
    if (!a || !b) return;
    const layer = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {
      pane: "owned", color: "#16a34a", weight: 5, opacity: 1, interactive: false,
    }).addTo(map);
    ownedEdgeLayers.set(key, layer);
  }
  state.edges.forEach((k) => {
    const [a, b] = k.split("|");
    drawEdge(a, b);
  });

  const trains = [];
  function spawnTrains() {
    trains.forEach((t) => map.removeLayer(t.marker));
    trains.length = 0;
    networkData.lines.forEach((line) => {
      const ids = (line.stops || []).map((s) => s.id).filter((id) => isOwned(id));
      if (ids.length < 2) return;
      const path = ids.map((id) => stationsById[id]).filter(Boolean).map((s) => [s.lat, s.lon]);
      if (path.length < 2) return;
      const marker = L.circleMarker(path[0], {
        pane: "train", radius: 5, color: "#fff", weight: 2, fillColor: line.color, fillOpacity: 1, interactive: false,
      }).addTo(map);
      trains.push({ marker, path, progress: Math.random(), speed: 0.005 + Math.random() * 0.003, dir: 1 });
    });
  }
  function animateTrains() {
    trains.forEach((t) => {
      t.progress += t.speed * t.dir;
      if (t.progress >= 1) { t.progress = 1; t.dir = -1; }
      if (t.progress <= 0) { t.progress = 0; t.dir = 1; }
      const segs = t.path.length - 1;
      const f = t.progress * segs;
      const i = Math.min(Math.floor(f), segs - 1);
      const r = f - i;
      const p1 = t.path[i], p2 = t.path[i + 1];
      t.marker.setLatLng([p1[0] + (p2[0] - p1[0]) * r, p1[1] + (p2[1] - p1[1]) * r]);
    });
    requestAnimationFrame(animateTrains);
  }

  const markers = {};
  function styleOf(s) {
    if (isOwned(s.id)) {
      const lv = levelOf(s.id);
      return { radius: 5 + Math.min(lv, 5) + touchPad, color: "#fff", weight: 2, fillColor: "#16a34a", fillOpacity: 1 };
    }
    if (canReach(s.id)) {
      return { radius: 7 + touchPad, color: "#fff", weight: 2, fillColor: "#f59e0b", fillOpacity: 1 };
    }
    return { radius: 4 + touchPad, color: "#fff", weight: 1.5, fillColor: lineColors[(s.routes || [])[0]] || "#94a3b8", fillOpacity: 0.7 };
  }

  function refreshMarkers() {
    networkData.stations.forEach((s) => {
      if (markers[s.id]) markers[s.id].setStyle(styleOf(s));
    });
  }

  const moneyEl = document.getElementById("money");
  const incomeEl = document.getElementById("income");
  const panel = document.getElementById("panel");
  const panelTitle = document.getElementById("panelTitle");
  const panelInfo = document.getElementById("panelInfo");
  const actionBtn = document.getElementById("actionBtn");
  let activeId = null;

  function fmt(n) { return "€" + Math.floor(n).toLocaleString("pt-PT"); }

  function toast(msg) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(window._t);
    window._t = setTimeout(() => { el.style.display = "none"; }, 2200);
  }

  function renderMoney() {
    moneyEl.textContent = fmt(state.money);
    incomeEl.textContent = "+" + totalIncome() + " €/s";
  }

  function save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    renderMoney();
    refreshMarkers();
    spawnTrains();
  }

  function closePanel() {
    activeId = null;
    panel.style.display = "none";
  }

  function openStation(id) {
    const s = stationsById[id];
    if (!s) return;
    activeId = id;
    panel.style.display = "block";
    panelTitle.textContent = s.name;

    if (isOwned(id)) {
      const lv = levelOf(id);
      const inc = stationIncome(id, lv);
      const cost = upgradeCost(id, lv);
      panelInfo.textContent = "Nível " + lv + " · +" + inc + " €/s\nMelhorar → nível " + (lv + 1) + " (+" + stationIncome(id, lv + 1) + " €/s)";
      actionBtn.textContent = "Melhorar · " + fmt(cost);
      actionBtn.className = "action upgrade";
      actionBtn.disabled = state.money < cost;
      actionBtn.dataset.mode = "upgrade";
      actionBtn.dataset.cost = String(cost);
    } else {
      const from = canReach(id);
      if (from) {
        const cost = buyCost(from, id);
        panelInfo.textContent = "Estação disponível. Compra para ligar à tua rede e ganhar dinheiro.";
        actionBtn.textContent = "Comprar · " + fmt(cost);
        actionBtn.className = "action";
        actionBtn.disabled = state.money < cost;
        actionBtn.dataset.mode = "buy";
        actionBtn.dataset.cost = String(cost);
        actionBtn.dataset.from = from;
      } else {
        panelInfo.textContent = "Ainda não podes comprar. Expande a rede até chegar aqui.";
        actionBtn.textContent = "Bloqueada";
        actionBtn.className = "action locked";
        actionBtn.disabled = true;
        actionBtn.dataset.mode = "";
      }
    }
  }

  actionBtn.onclick = () => {
    if (!activeId) return;
    const mode = actionBtn.dataset.mode;
    const cost = Number(actionBtn.dataset.cost || 0);
    if (!mode || state.money < cost) {
      toast("Dinheiro insuficiente");
      return;
    }

    if (mode === "buy") {
      const from = actionBtn.dataset.from;
      state.money -= cost;
      state.owned[activeId] = 1;
      const key = edgeKey(from, activeId);
      if (!state.edges.includes(key)) state.edges.push(key);
      drawEdge(from, activeId);
      toast("Compraste " + stationsById[activeId].name + " · +" + totalIncome() + " €/s");
      save();
      openStation(activeId);
      return;
    }

    if (mode === "upgrade") {
      state.money -= cost;
      state.owned[activeId] = (state.owned[activeId] || 1) + 1;
      toast(stationsById[activeId].name + " → nível " + state.owned[activeId]);
      save();
      openStation(activeId);
    }
  };

  document.getElementById("closePanel").onclick = closePanel;
  document.getElementById("zoomIn").onclick = () => map.zoomIn();
  document.getElementById("zoomOut").onclick = () => map.zoomOut();

  networkData.stations.forEach((s) => {
    const m = L.circleMarker([s.lat, s.lon], styleOf(s)).addTo(map);
    m.bindTooltip(s.name, { permanent: false, direction: "top", offset: [0, -6], className: "station-label" });
    m.on("click", () => openStation(s.id));
    markers[s.id] = m;
  });

  map.on("zoomend", () => {
    const show = map.getZoom() >= 13.5;
    Object.values(markers).forEach((m) => {
      if (show) { if (!m.isTooltipOpen()) m.openTooltip(); }
      else if (m.isTooltipOpen()) m.closeTooltip();
    });
  });

  setInterval(() => {
    state.money += totalIncome();
    renderMoney();
    if (activeId && panel.style.display === "block") openStation(activeId);
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
  }, 1000);

  renderMoney();
  refreshMarkers();
  spawnTrains();
  requestAnimationFrame(animateTrains);

  const tr = stationsById[START], la = stationsById[FREE];
  if (tr && la) {
    map.fitBounds(L.latLngBounds([[tr.lat, tr.lon], [la.lat, la.lon]]), { padding: [60, 60], maxZoom: 15 });
  }

  setTimeout(() => toast("Laranja = comprar · Verde = tua (melhora para mais €/s)"), 500);
})();
