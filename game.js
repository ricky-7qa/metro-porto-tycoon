/**
 * Metro Porto Tycoon — playable "connect the stations" mode
 * Build the real Metro do Porto network station by station.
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

  // Build undirected adjacency graph from consecutive stops on every line
  const neighbors = {};
  networkData.stations.forEach((s) => {
    neighbors[s.id] = new Set();
  });
  networkData.lines.forEach((line) => {
    const stops = line.stops || [];
    for (let i = 0; i < stops.length - 1; i++) {
      const a = stops[i].id;
      const b = stops[i + 1].id;
      if (neighbors[a] && neighbors[b]) {
        neighbors[a].add(b);
        neighbors[b].add(a);
      }
    }
  });

  // Haversine distance in km
  function distKm(a, b) {
    const R = 6371;
    const dLat = ((b.lat - a.lat) * Math.PI) / 180;
    const dLon = ((b.lon - a.lon) * Math.PI) / 180;
    const lat1 = (a.lat * Math.PI) / 180;
    const lat2 = (b.lat * Math.PI) / 180;
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  }

  function edgeKey(id1, id2) {
    return id1 < id2 ? id1 + "|" + id2 : id2 + "|" + id1;
  }

  function buildCost(fromId, toId) {
    const a = stationsById[fromId];
    const b = stationsById[toId];
    if (!a || !b) return 9999;
    const km = distKm(a, b);
    return Math.max(120, Math.round(140 + km * 95));
  }

  // ---------- state ----------
  const SAVE_KEY = "mptConnectSaveV3";
  const START_STATION = "M5726"; // Trindade

  const defaultState = {
    version: 3,
    money: 5000,
    passengers: 0,
    ownedStations: [START_STATION],
    ownedEdges: [],
    totalBuilt: 0,
  };

  let state = (() => {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [] };
      const s = JSON.parse(raw);
      if (s.version !== 3) return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [] };
      s.ownedStations = Array.isArray(s.ownedStations) ? s.ownedStations : [START_STATION];
      s.ownedEdges = Array.isArray(s.ownedEdges) ? s.ownedEdges : [];
      if (!s.ownedStations.includes(START_STATION)) s.ownedStations.push(START_STATION);
      return s;
    } catch {
      return { ...defaultState, ownedStations: [...defaultState.ownedStations], ownedEdges: [] };
    }
  })();

  const ownedSet = new Set(state.ownedStations);
  const edgeSet = new Set(state.ownedEdges);

  // ---------- map ----------
  const map = L.map("map", {
    zoomControl: false,
    preferCanvas: true,
    maxBoundsViscosity: 0.8,
  }).setView([41.16, -8.62], 12);

  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    subdomains: ["a", "b", "c"],
    maxZoom: 19,
    crossOrigin: true,
    attribution:
      '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Metro do Porto',
  }).addTo(map);

  function decodePolyline(str) {
    let index = 0,
      lat = 0,
      lng = 0,
      coords = [];
    while (index < str.length) {
      let b,
        shift = 0,
        result = 0;
      do {
        b = str.charCodeAt(index++) - 63;
        result |= (b & 31) << shift;
        shift += 5;
      } while (b >= 32);
      lat += result & 1 ? ~(result >> 1) : result >> 1;
      shift = 0;
      result = 0;
      do {
        b = str.charCodeAt(index++) - 63;
        result |= (b & 31) << shift;
        shift += 5;
      } while (b >= 32);
      lng += result & 1 ? ~(result >> 1) : result >> 1;
      coords.push([lat / 1e5, lng / 1e5]);
    }
    return coords;
  }

  function pointAtShapeDistance(coords, distances, target) {
    if (target <= distances[0]) return coords[0];
    for (let i = 1; i < distances.length; i++) {
      if (target <= distances[i]) {
        const span = distances[i] - distances[i - 1];
        const ratio = span ? (target - distances[i - 1]) / span : 0;
        return [
          coords[i - 1][0] + (coords[i][0] - coords[i - 1][0]) * ratio,
          coords[i - 1][1] + (coords[i][1] - coords[i - 1][1]) * ratio,
        ];
      }
    }
    return coords[coords.length - 1];
  }

  function routeCoordinates(line) {
    if (Array.isArray(line.geometry) && line.geometry.length > 1) {
      return line.geometry;
    }
    const coords = decodePolyline(line.poly || "");
    const distances = line.shapeDist;
    if (!line.stops || !line.stops.length) return coords;
    const start = line.stops[0].distance;
    const end = line.stops[line.stops.length - 1].distance;
    if (!Array.isArray(distances) || distances.length !== coords.length) return coords;
    const clipped = [pointAtShapeDistance(coords, distances, start)];
    for (let i = 0; i < coords.length; i++) {
      if (distances[i] > start && distances[i] < end) clipped.push(coords[i]);
    }
    clipped.push(pointAtShapeDistance(coords, distances, end));
    return clipped;
  }

  // Background (full network, faded)
  map.createPane("bgCasing");
  map.getPane("bgCasing").style.zIndex = 400;
  map.createPane("bgStroke");
  map.getPane("bgStroke").style.zIndex = 410;
  map.createPane("ownedCasing");
  map.getPane("ownedCasing").style.zIndex = 430;
  map.createPane("ownedStroke");
  map.getPane("ownedStroke").style.zIndex = 440;

  const routeLayers = [];
  networkData.lines.forEach((l) => {
    const coords = routeCoordinates(l);
    if (!coords || coords.length < 2) return;
    const casing = L.polyline(coords, {
      pane: "bgCasing",
      color: "#ffffff",
      weight: 6,
      opacity: 0.55,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    }).addTo(map);
    const layer = L.polyline(coords, {
      pane: "bgStroke",
      color: l.color,
      weight: 2.8,
      opacity: 0.35,
      lineCap: "round",
      lineJoin: "round",
      interactive: false,
    }).addTo(map);
    routeLayers.push({ id: l.id, layer, casing, color: l.color });
  });

  // Owned edges drawn as thick segments between stations
  const ownedEdgeLayers = new Map(); // key -> {layer, casing}

  function drawOwnedEdge(id1, id2) {
    const key = edgeKey(id1, id2);
    if (ownedEdgeLayers.has(key)) return;
    const a = stationsById[id1];
    const b = stationsById[id2];
    if (!a || !b) return;
    const coords = [
      [a.lat, a.lon],
      [b.lat, b.lon],
    ];
    const casing = L.polyline(coords, {
      pane: "ownedCasing",
      color: "#fff",
      weight: 9,
      opacity: 0.95,
      lineCap: "round",
      interactive: false,
    }).addTo(map);
    const layer = L.polyline(coords, {
      pane: "ownedStroke",
      color: "#20a879",
      weight: 5,
      opacity: 1,
      lineCap: "round",
      interactive: false,
    }).addTo(map);
    ownedEdgeLayers.set(key, { layer, casing });
  }

  // Initial owned edges
  state.ownedEdges.forEach((k) => {
    const [a, b] = k.split("|");
    drawOwnedEdge(a, b);
  });

  // Station markers
  const markersById = {};
  let selectedFrom = null; // station id currently selected as source

  function stationStyle(s) {
    const owned = ownedSet.has(s.id);
    const isStart = s.id === START_STATION;
    const isSelected = selectedFrom === s.id;
    const isNeighbor =
      selectedFrom &&
      neighbors[selectedFrom] &&
      neighbors[selectedFrom].has(s.id) &&
      !owned;

    if (isSelected) {
      return {
        radius: 9,
        color: "#fff",
        weight: 3,
        fillColor: "#168fd0",
        fillOpacity: 1,
      };
    }
    if (isNeighbor) {
      return {
        radius: 8,
        color: "#fff",
        weight: 2.5,
        fillColor: "#ffb84d",
        fillOpacity: 1,
      };
    }
    if (owned) {
      return {
        radius: isStart ? 8 : 6,
        color: "#fff",
        weight: 2.2,
        fillColor: "#20a879",
        fillOpacity: 1,
      };
    }
    // locked
    if (s.routes && s.routes.length > 1) {
      return {
        radius: 5.5,
        color: "#203b4d",
        weight: 2,
        fillColor: "#dfe6ea",
        fillOpacity: 0.95,
      };
    }
    return {
      radius: 4.5,
      color: "#fff",
      weight: 1.6,
      fillColor: lineColors[s.routes[0]] || "#9aa8b3",
      fillOpacity: 0.75,
    };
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
    window._toastTimer = setTimeout(() => {
      el.style.display = "none";
    }, 2600);
  }

  function save() {
    state.ownedStations = Array.from(ownedSet);
    state.ownedEdges = Array.from(edgeSet);
    localStorage.setItem(SAVE_KEY, JSON.stringify(state));
    renderUI();
  }

  function fitNetwork() {
    const pts = networkData.stations.map((s) => [s.lat, s.lon]);
    const bounds = L.latLngBounds(pts);
    map.fitBounds(bounds, {
      paddingTopLeft: [24, 90],
      paddingBottomRight: [24, 175],
      maxZoom: 11.2,
    });
  }

  // ---------- interaction ----------
  function clearSelection() {
    selectedFrom = null;
    document.getElementById("buildCard").style.display = "none";
    document.getElementById("connect").disabled = true;
    refreshMarkers();
  }

  function openBuildCard(fromId, toId) {
    const from = stationsById[fromId];
    const to = stationsById[toId];
    const cost = buildCost(fromId, toId);
    selectedFrom = fromId;
    document.getElementById("buildCard").style.display = "block";
    document.getElementById("heading").textContent = "Ligar " + to.name;
    document.getElementById("message").textContent =
      "Constrói o troço de " + from.name + " até " + to.name + ". Custo: €" + cost.toLocaleString("pt-PT");
    const btn = document.getElementById("connect");
    btn.disabled = false;
    btn.textContent = "Construir · €" + cost;
    btn.dataset.to = toId;
    btn.dataset.cost = String(cost);
    refreshMarkers();
    if (markersById[toId]) markersById[toId].openTooltip();
  }

  function chooseStation(id) {
    const s = stationsById[id];
    if (!s) return;

    // Already owned
    if (ownedSet.has(id)) {
      // Select as source
      selectedFrom = id;
      document.getElementById("buildCard").style.display = "block";
      document.getElementById("heading").textContent = s.name;
      document.getElementById("message").textContent =
        "Estação tua. Clica numa estação vizinha a laranja para construir a ligação.";
      document.getElementById("connect").disabled = true;
      document.getElementById("connect").textContent = "Escolhe destino";
      refreshMarkers();
      toast(s.name + " selecionada — escolhe uma vizinha");
      return;
    }

    // Not owned: can we connect from current selection?
    if (selectedFrom && neighbors[selectedFrom] && neighbors[selectedFrom].has(id)) {
      openBuildCard(selectedFrom, id);
      return;
    }

    // Try auto-find any owned neighbor
    const possibleFrom = [];
    (neighbors[id] || []).forEach((n) => {
      if (ownedSet.has(n)) possibleFrom.push(n);
    });
    if (possibleFrom.length === 1) {
      openBuildCard(possibleFrom[0], id);
      return;
    }
    if (possibleFrom.length > 1) {
      // pick closest owned
      let best = possibleFrom[0];
      let bestD = distKm(stationsById[best], s);
      for (let i = 1; i < possibleFrom.length; i++) {
        const d = distKm(stationsById[possibleFrom[i]], s);
        if (d < bestD) {
          best = possibleFrom[i];
          bestD = d;
        }
      }
      openBuildCard(best, id);
      return;
    }

    toast(s.name + " ainda não está ligada à tua rede.");
  }

  function doBuild(toId, cost) {
    if (!selectedFrom || !toId) return;
    if (state.money < cost) {
      toast("Dinheiro insuficiente!");
      return;
    }
    if (ownedSet.has(toId)) {
      toast("Já tens esta estação.");
      return;
    }
    if (!neighbors[selectedFrom] || !neighbors[selectedFrom].has(toId)) {
      toast("Estas estações não são vizinhas na rede real.");
      return;
    }

    state.money -= cost;
    ownedSet.add(toId);
    const key = edgeKey(selectedFrom, toId);
    edgeSet.add(key);
    state.totalBuilt = (state.totalBuilt || 0) + 1;
    state.passengers += Math.floor(8 + Math.random() * 18);

    drawOwnedEdge(selectedFrom, toId);

    const toName = stationsById[toId].name;
    clearSelection();
    save();
    toast("✓ " + toName + " ligada! +" + Math.floor(8 + Math.random() * 10) + " passageiros");
  }

  // Markers
  networkData.stations.forEach((s) => {
    const m = L.circleMarker([s.lat, s.lon], stationStyle(s)).addTo(map);
    const lineNames = (s.routes || []).map((r) => r.replace("M", "")).join(" · ");
    m.bindTooltip(s.name + (lineNames ? " · " + lineNames : ""), {
      permanent: false,
      direction: "top",
      offset: [0, -8],
      className: "station-label",
    });
    m.on("click", () => chooseStation(s.id));
    markersById[s.id] = m;
  });

  function updateStationLabels() {
    const show = map.getZoom() >= 13.2;
    Object.values(markersById).forEach((marker) => {
      if (show) {
        if (!marker.isTooltipOpen()) marker.openTooltip();
      } else if (marker.isTooltipOpen()) {
        marker.closeTooltip();
      }
    });
  }
  map.on("zoomend", updateStationLabels);
  updateStationLabels();

  // ---------- UI ----------
  const moneyEl = document.getElementById("money");
  const countEl = document.getElementById("count");
  const passEl = document.getElementById("passengers");

  function fmtMoney(n) {
    return "€" + Math.floor(n).toLocaleString("pt-PT");
  }

  function renderUI() {
    moneyEl.textContent = fmtMoney(state.money);
    countEl.textContent = ownedSet.size;
    passEl.textContent = state.passengers.toLocaleString("pt-PT");

    // goals
    const goals = document.querySelectorAll(".rank-row");
    if (goals[0]) {
      goals[0].innerHTML = "<span>Ligar 10 estações</span><b>" + Math.min(ownedSet.size, 10) + "/10</b>";
    }
    if (goals[1]) {
      goals[1].innerHTML = "<span>Expandir a rede</span><b>" + ownedSet.size + "/85</b>";
    }
    if (goals[2]) {
      goals[2].innerHTML = "<span>Passageiros transportados</span><b>" + state.passengers.toLocaleString("pt-PT") + "</b>";
    }

    // progress bar (rough)
    const prog = document.querySelector(".progress i");
    if (prog) {
      const pct = Math.min(100, Math.round((ownedSet.size / 85) * 100));
      prog.style.width = pct + "%";
    }
  }

  // Passive income
  setInterval(() => {
    if (ownedSet.size <= 1) return;
    const income = Math.max(1, Math.floor(ownedSet.size * 0.7 + edgeSet.size * 1.4));
    state.money += income;
    state.passengers += Math.floor(income * 0.4 + Math.random() * 3);
    renderUI();
    // soft save every tick would be heavy; save on build is enough, but keep money
    localStorage.setItem(SAVE_KEY, JSON.stringify({
      ...state,
      ownedStations: Array.from(ownedSet),
      ownedEdges: Array.from(edgeSet),
    }));
  }, 2200);

  // Line legend
  const legendEl = document.getElementById("lineLegend");
  legendEl.innerHTML = networkData.lines
    .map(
      (l) =>
        '<button class="line-btn" data-line="' +
        l.id +
        '"><i class="line-dot" style="background:' +
        l.color +
        '"></i><span><b>Linha ' +
        l.short +
        "</b><small>" +
        l.name +
        "</small></span></button>"
    )
    .join("");

  legendEl.addEventListener("click", (e) => {
    const b = e.target.closest("[data-line]");
    if (!b) return;
    const id = b.dataset.line;
    const item = routeLayers.find((x) => x.id === id);
    if (!item) return;
    const visible = map.hasLayer(item.layer);
    if (visible) {
      map.removeLayer(item.layer);
      map.removeLayer(item.casing);
      b.classList.add("off");
    } else {
      item.casing.addTo(map);
      item.layer.addTo(map);
      b.classList.remove("off");
    }
  });

  // Buttons
  document.getElementById("connect").onclick = () => {
    const btn = document.getElementById("connect");
    const toId = btn.dataset.to;
    const cost = Number(btn.dataset.cost || 0);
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
  fitNetwork();

  // First-time hint
  if (ownedSet.size <= 1) {
    setTimeout(() => {
      toast("Clica em Trindade e depois numa estação vizinha a laranja para começar!");
      const m = markersById[START_STATION];
      if (m) {
        m.openTooltip();
        map.setView([stationsById[START_STATION].lat, stationsById[START_STATION].lon], 13.5);
      }
    }, 800);
  }
})();
