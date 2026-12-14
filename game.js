/**
 * Metro Porto Tycoon — connect stations + moving trains
 * Start: Trindade + Lapa free. Earn money every second.
 */
(function () {
  "use strict";

  const networkData = window.METRO_NETWORK_DATA;
  if (!networkData || !networkData.stations || !networkData.lines) {
    document.body.innerHTML = "<p style='padding:2rem;font-family:sans-serif'>Erro: dados da rede em falta. Recarrega a página.</p>";
    return;
  }

  const lineColors = Object.fromEntries(networkData.lines.map((l) => [l.id, l.color]));
  const stationsById = Object.fromEntries(networkData.stations.map((s) => [s.id, s]));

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

  function buildCost(fromId, toId) {
    const a = stationsById[fromId], b = stationsById[toId];
    if (!a || !b) return 9999;
    return Math.max(100, Math.round(120 + distKm(a, b) * 90));
  }

  // ---------- state ----------
  const SAVE_KEY = "mptConnectSaveV4";
  const START_STATION = "M5726"; // Trindade
  const FREE_STATION = "M5713";  // Lapa (grátis no início)
  const START_EDGE = edgeKey(START_STATION, FREE_STATION);

  const defaultState = {
    version: 4,
    money: 800,
    passengers: 12,
    ownedStations: [START_STATION, FREE_STATION],
    ownedEdges: [START_EDGE],
    totalBuilt: 1,
  };

  let state = (() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [...defaultState.ownedEdges] };
      const s = JSON.parse(raw);
      if (s.version !== 4) return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [...defaultState.ownedEdges] };
      s.ownedStations = Array.isArray(s.ownedStations) ? s.ownedStations : [START_STATION, FREE_STATION];
      s.ownedEdges = Array.isArray(s.ownedEdges) ? s.ownedEdges : [START_EDGE];
      if (!s.ownedStations.includes(START_STATION)) s.ownedStations.push(START_STATION);
      if (!s.ownedStations.includes(FREE_STATION)) s.ownedStations.push(FREE_STATION);
      if (!s.ownedEdges.includes(START_EDGE)) s.ownedEdges.push(START_EDGE);
      return s;
    } catch {
      return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [...defaultState.ownedEdges] };
    }
  })();

  const ownedSet = new Set(state.ownedStations);
  const edgeSet = new Set(state.ownedEdges);

  // ---------- map ----------
  const map = L.map("map", { zoomControl: false, preferCanvas: true }).setView([41.155, -8.612], 14);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    subdomains: ["a", "b", "c"], maxZoom: 19, crossOrigin: true,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Metro do Porto',
  }).addTo(map);

  function routeCoordinates(line) {
    if (Array.isArray(line.geometry) && line.geometry.length > 1) return line.geometry;
    const pts = [];
    (line.stops || []).forEach((st) => {
      const s = stationsById[st.id];
      if (s) pts.push([s.lat, s.lon]);
    });
    return pts;
  }

  map.createPane("bgCasing"); map.getPane("bgCasing").style.zIndex = 400;
  map.createPane("bgStroke"); map.getPane("bgStroke").style.zIndex = 410;
  map.createPane("ownedCasing"); map.getPane("ownedCasing").style.zIndex = 430;
  map.createPane("ownedStroke"); map.getPane("ownedStroke").style.zIndex = 440;
  map.createPane("trainPane"); map.getPane("trainPane").style.zIndex = 450;

  const routeLayers = [];
  networkData.lines.forEach((l) => {
    const coords = routeCoordinates(l);
    if (!coords || coords.length < 2) return;
    const casing = L.polyline(coords, { pane: "bgCasing", color: "#fff", weight: 6, opacity: 0.5, lineCap: "round", interactive: false }).addTo(map);
    const layer = L.polyline(coords, { pane: "bgStroke", color: l.color, weight: 2.6, opacity: 0.32, lineCap: "round", interactive: false }).addTo(map);
    routeLayers.push({ id: l.id, layer, casing, color: l.color, coords });
  });

  const ownedEdgeLayers = new Map();

  function drawOwnedEdge(id1, id2) {
    const key = edgeKey(id1, id2);
    if (ownedEdgeLayers.has(key)) return;
    const a = stationsById[id1], b = stationsById[id2];
    if (!a || !b) return;
    const coords = [[a.lat, a.lon], [b.lat, b.lon]];
    const casing = L.polyline(coords, { pane: "ownedCasing", color: "#fff", weight: 9, opacity: 0.95, lineCap: "round", interactive: false }).addTo(map);
    const layer = L.polyline(coords, { pane: "ownedStroke", color: "#20a879", weight: 5, opacity: 1, lineCap: "round", interactive: false }).addTo(map);
    ownedEdgeLayers.set(key, { layer, casing });
  }

  state.ownedEdges.forEach((k) => {
    const [a, b] = k.split("|");
    drawOwnedEdge(a, b);
  });

  // ---------- trains ----------
  const trains = [];

  function getOwnedPathForLine(line) {
    const stops = (line.stops || []).map((st) => st.id).filter((id) => stationsById[id]);
    const ownedStops = [];
    for (let i = 0; i < stops.length; i++) {
      if (ownedSet.has(stops[i])) ownedStops.push(stops[i]);
    }
    if (ownedStops.length < 2) return null;
    const path = [];
    for (let i = 0; i < ownedStops.length; i++) {
      const s = stationsById[ownedStops[i]];
      if (s) path.push([s.lat, s.lon]);
    }
    return path.length >= 2 ? path : null;
  }

  function spawnTrains() {
    trains.forEach((t) => { if (t.marker) map.removeLayer(t.marker); });
    trains.length = 0;

    networkData.lines.forEach((line) => {
      const path = getOwnedPathForLine(line);
      if (!path) return;
      const marker = L.circleMarker(path[0], {
        pane: "trainPane",
        radius: 6,
        color: "#fff",
        weight: 2,
        fillColor: line.color,
        fillOpacity: 1,
        interactive: false,
      }).addTo(map);
      trains.push({
        marker,
        path,
        progress: Math.random(),
        speed: 0.004 + Math.random() * 0.003,
        dir: 1,
        lineId: line.id,
        color: line.color,
      });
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
      const lat = p1[0] + (p2[0] - p1[0]) * r;
      const lon = p1[1] + (p2[1] - p1[1]) * r;
      t.marker.setLatLng([lat, lon]);
    });
    requestAnimationFrame(animateTrains);
  }

  // Station markers
  const markersById = {};
  let selectedFrom = null;

  function stationStyle(s) {
    const owned = ownedSet.has(s.id);
    const isHub = s.id === START_STATION || s.id === FREE_STATION;
    const isSelected = selectedFrom === s.id;
    const isNeighbor = selectedFrom && neighbors[selectedFrom] && neighbors[selectedFrom].has(s.id) && !owned;

    if (isSelected) return { radius: 9, color: "#fff", weight: 3, fillColor: "#168fd0", fillOpacity: 1 };
    if (isNeighbor) return { radius: 8, color: "#fff", weight: 2.5, fillColor: "#ffb84d", fillOpacity: 1 };
    if (owned) return { radius: isHub ? 8 : 6, color: "#fff", weight: 2.2, fillColor: "#20a879", fillOpacity: 1 };
    if (s.routes && s.routes.length > 1) return { radius: 5.5, color: "#203b4d", weight: 2, fillColor: "#dfe6ea", fillOpacity: 0.95 };
    return { radius: 4.5, color: "#fff", weight: 1.6, fillColor: lineColors[s.routes[0]] || "#9aa8b3", fillOpacity: 0.75 };
  }

  function refreshMarkers() {
    networkData.stations.forEach((s) => {
      const m = markersById[s.id];
      if (m) m.setStyle(stationStyle(s));
    });
  }

  function toast(msg) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(window._toastTimer);
    window._toastTimer = setTimeout(() => { el.style.display = "none"; }, 2800);
  }

  function incomePerSecond() {
    return Math.max(1, Math.floor(ownedSet.size * 1.2 + edgeSet.size * 2.5));
  }

  function save() {
    state.ownedStations = Array.from(ownedSet);
    state.ownedEdges = Array.from(edgeSet);
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    renderUI();
    spawnTrains();
  }

  function fitNetwork() {
    const pts = networkData.stations.map((s) => [s.lat, s.lon]);
    map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [24, 90], paddingBottomRight: [24, 175], maxZoom: 11.2 });
  }

  function clearSelection() {
    selectedFrom = null;
    document.getElementById("buildCard").style.display = "none";
    document.getElementById("connect").disabled = true;
    refreshMarkers();
  }

  function openBuildCard(fromId, toId) {
    const from = stationsById[fromId], to = stationsById[toId];
    const cost = buildCost(fromId, toId);
    selectedFrom = fromId;
    document.getElementById("buildCard").style.display = "block";
    document.getElementById("heading").textContent = "Ligar " + to.name;
    document.getElementById("message").textContent =
      "Constrói o troço de " + from.name + " até " + to.name + ". Custo: €" + cost.toLocaleString("pt-PT") +
      ". Quanto mais estações, mais €/s ganhas.";
    const btn = document.getElementById("connect");
    btn.disabled = state.money < cost;
    btn.textContent = "Construir · €" + cost;
    btn.dataset.to = toId;
    btn.dataset.cost = String(cost);
    refreshMarkers();
    if (markersById[toId]) markersById[toId].openTooltip();
  }

  function chooseStation(id) {
    const s = stationsById[id];
    if (!s) return;

    if (ownedSet.has(id)) {
      selectedFrom = id;
      document.getElementById("buildCard").style.display = "block";
      document.getElementById("heading").textContent = s.name;
      document.getElementById("message").textContent =
        "Estação tua. Clica numa estação vizinha a laranja para expandir a rede.";
      document.getElementById("connect").disabled = true;
      document.getElementById("connect").textContent = "Escolhe destino";
      refreshMarkers();
      toast(s.name + " selecionada — escolhe uma vizinha a laranja");
      return;
    }

    if (selectedFrom && neighbors[selectedFrom] && neighbors[selectedFrom].has(id)) {
      openBuildCard(selectedFrom, id);
      return;
    }

    const possibleFrom = [];
    (neighbors[id] || []).forEach((n) => { if (ownedSet.has(n)) possibleFrom.push(n); });
    if (possibleFrom.length >= 1) {
      let best = possibleFrom[0], bestD = distKm(stationsById[best], s);
      for (let i = 1; i < possibleFrom.length; i++) {
        const d = distKm(stationsById[possibleFrom[i]], s);
        if (d < bestD) { best = possibleFrom[i]; bestD = d; }
      }
      openBuildCard(best, id);
      return;
    }

    toast(s.name + " ainda não está ligada à tua rede.");
  }

  function doBuild(toId, cost) {
    if (!selectedFrom || !toId) return;
    if (state.money < cost) { toast("Dinheiro insuficiente! Espera os €/s ou liga estações mais baratas."); return; }
    if (ownedSet.has(toId)) { toast("Já tens esta estação."); return; }
    if (!neighbors[selectedFrom] || !neighbors[selectedFrom].has(toId)) {
      toast("Estas estações não são vizinhas na rede real.");
      return;
    }

    state.money -= cost;
    ownedSet.add(toId);
    edgeSet.add(edgeKey(selectedFrom, toId));
    state.totalBuilt = (state.totalBuilt || 0) + 1;
    state.passengers += Math.floor(10 + Math.random() * 20);

    drawOwnedEdge(selectedFrom, toId);
    const toName = stationsById[toId].name;
    clearSelection();
    save();
    toast("✓ " + toName + " ligada! Agora ganhas €" + incomePerSecond() + "/s");
  }

  networkData.stations.forEach((s) => {
    const m = L.circleMarker([s.lat, s.lon], stationStyle(s)).addTo(map);
    const lineNames = (s.routes || []).map((r) => r.replace("M", "")).join(" · ");
    m.bindTooltip(s.name + (lineNames ? " · " + lineNames : ""), {
      permanent: false, direction: "top", offset: [0, -8], className: "station-label",
    });
    m.on("click", () => chooseStation(s.id));
    markersById[s.id] = m;
  });

  function updateStationLabels() {
    const show = map.getZoom() >= 13.2;
    Object.values(markersById).forEach((marker) => {
      if (show) { if (!marker.isTooltipOpen()) marker.openTooltip(); }
      else if (marker.isTooltipOpen()) marker.closeTooltip();
    });
  }
  map.on("zoomend", updateStationLabels);
  updateStationLabels();

  // UI
  const moneyEl = document.getElementById("money");
  const countEl = document.getElementById("count");
  const passEl = document.getElementById("passengers");

  function fmtMoney(n) { return "€" + Math.floor(n).toLocaleString("pt-PT"); }

  function renderUI() {
    moneyEl.textContent = fmtMoney(state.money);
    countEl.textContent = ownedSet.size;
    passEl.textContent = state.passengers.toLocaleString("pt-PT");

    const walletEm = document.querySelector(".wallet em");
    if (walletEm) {
      walletEm.textContent = "↗ +" + incomePerSecond() + " €/s";
    }

    const goals = document.querySelectorAll(".rank-row");
    if (goals[0]) goals[0].innerHTML = "<span>Ligar 10 estações</span><b>" + Math.min(ownedSet.size, 10) + "/10</b>";
    if (goals[1]) goals[1].innerHTML = "<span>Expandir a rede</span><b>" + ownedSet.size + "/85</b>";
    if (goals[2]) goals[2].innerHTML = "<span>Passageiros transportados</span><b>" + state.passengers.toLocaleString("pt-PT") + "</b>";
    const prog = document.querySelector(".progress i");
    if (prog) prog.style.width = Math.min(100, Math.round((ownedSet.size / 85) * 100)) + "%";
  }

  // Money every second
  setInterval(() => {
    const income = incomePerSecond();
    state.money += income;
    state.passengers += Math.max(1, Math.floor(income * 0.35 + Math.random() * 2));
    renderUI();
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      ...state, ownedStations: Array.from(ownedSet), ownedEdges: Array.from(edgeSet),
    }));
  }, 1000);

  const legendEl = document.getElementById("lineLegend");
  legendEl.innerHTML = networkData.lines.map((l) =>
    '<button class="line-btn" data-line="' + l.id + '"><i class="line-dot" style="background:' + l.color +
    '"></i><span><b>Linha ' + l.short + "</b><small>" + l.name + "</small></span></button>"
  ).join("");

  legendEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-line]");
    if (!b) return;
    const id = b.dataset.line;
    const item = routeLayers.find((x) => x.id === id);
    if (!item) return;
    if (map.hasLayer(item.layer)) {
      map.removeLayer(item.layer); map.removeLayer(item.casing); b.classList.add("off");
    } else {
      item.casing.addTo(map); item.layer.addTo(map); b.classList.remove("off");
    }
  });

  document.getElementById("connect").onclick = () => {
    const btn = document.getElementById("connect");
    const toId = btn.dataset.to, cost = Number(btn.dataset.cost || 0);
    if (toId && cost) doBuild(toId, cost);
  };
  document.getElementById("closeBuild").onclick = clearSelection;
  document.getElementById("zoomIn").onclick = () => map.zoomIn();
  document.getElementById("zoomOut").onclick = () => map.zoomOut();
  document.getElementById("reset").onclick = fitNetwork;

  document.getElementById("mainNav").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    document.querySelectorAll("#mainNav button").forEach((x) => x.classList.toggle("active", x === b));
    const tab = b.dataset.tab;
    if (tab === "map") fitNetwork();
    else if (tab === "lines") toast("Usa o painel Linhas do Metro para mostrar/ocultar rotas.");
    else toast("Funcionalidade de gestão em breve.");
  });

  // Boot
  renderUI();
  refreshMarkers();
  spawnTrains();
  requestAnimationFrame(animateTrains);

  const tr = stationsById[START_STATION];
  const la = stationsById[FREE_STATION];
  if (tr && la) {
    map.fitBounds(L.latLngBounds([[tr.lat, tr.lon], [la.lat, la.lon]]), { padding: [80, 80], maxZoom: 15 });
  }

  setTimeout(() => {
    toast("Começas com Trindade + Lapa. Clica numa estação verde e depois numa laranja para expandir!");
  }, 600);
})();
