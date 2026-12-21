/**
 * Metro Porto Tycoon — interface, mapa e apresentação visual.
 * As regras puras vivem em engine.js; os dados visuais da cidade vivem em visuals.js.
 */
(function () {
  "use strict";

  const networkData = window.METRO_NETWORK_DATA;
  if (!networkData || !networkData.stations || !networkData.lines) {
    document.body.innerHTML = "<p style='padding:2rem;color:#fff'>Erro: dados em falta.</p>";
    return;
  }

  const Engine = window.MetroEngine;
  const engine = Engine.createEngine(networkData);
  const visuals = window.MetroVisuals || null;
  const stationsById = engine.stationsById;
  const lineColors = Object.fromEntries(networkData.lines.map((l) => [l.id, l.color]));
  // On touch screens, draw bigger dots so a finger can hit a station more easily.
  const touchPad = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 5 : 0;

  const SAVE_KEY = "mptPlayV6";
  const OLD_SAVE_KEY = "mptPlayV5";
  const THEME_KEY = "mptTheme";
  const SOUND_KEY = "mptSound";
  const LOAN_INTEREST = Number.isFinite(Engine.LOAN_INTEREST) ? Engine.LOAN_INTEREST : 0.2;
  const MAX_TRAIN_LEVEL = Number.isFinite(Engine.TRAIN_MAX_LEVEL) ? Engine.TRAIN_MAX_LEVEL : 5;

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  // Cor do texto legível sobre a cor da linha (amarelo e verde claro pedem texto escuro).
  function inkFor(hex) {
    const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || ""));
    if (!m) return "#fff";
    const n = parseInt(m[1], 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 156 ? "#0f172a" : "#fff";
  }

  let storageOk = true;
  function readStorage(key) {
    try { return localStorage.getItem(key); } catch { storageOk = false; return null; }
  }
  function writeStorage(key, value) {
    try { localStorage.setItem(key, value); return true; } catch { return false; }
  }

  let loaded = null;
  try {
    const raw = readStorage(SAVE_KEY) || readStorage(OLD_SAVE_KEY);
    if (raw) loaded = engine.migrate(JSON.parse(raw), Date.now());
  } catch {
    loaded = null;
  }
  let state = loaded || engine.defaultState(Date.now());

  let offlineMessage = "";
  if (loaded) {
    const off = engine.offlineEarnings(state, Date.now());
    if (off.amount > 0) {
      state.money += off.amount;
      state.totalEarned += off.amount;
      offlineMessage = "Enquanto estiveste fora ganhaste " + engine.fmt(off.amount) + (off.capped ? " (máximo de 2 horas)" : "");
    }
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

  // Panes decorativas: não apanham cliques destinados às estações.
  map.createPane("grid"); map.getPane("grid").style.zIndex = 390;
  map.createPane("decor"); map.getPane("decor").style.zIndex = 395;
  map.createPane("bg"); map.getPane("bg").style.zIndex = 400;
  map.createPane("owned"); map.getPane("owned").style.zIndex = 430;
  map.createPane("train"); map.getPane("train").style.zIndex = 450;
  map.createPane("fleet"); map.getPane("fleet").style.zIndex = 455;
  map.createPane("lf"); map.getPane("lf").style.zIndex = 465;
  map.createPane("stations"); map.getPane("stations").style.zIndex = 470;
  ["grid", "decor", "bg", "owned", "train", "stations"].forEach((name) => {
    if (map.getPane(name)) map.getPane(name).style.pointerEvents = "none";
  });
  const hasRich = !!(visuals && typeof L.marker === "function" && typeof L.divIcon === "function" && typeof L.polygon === "function");

  // ---------- Cenário da cidade (rio, pontes, parques, marcos) ----------
  function addGeoLabel(cls, latlng, text) {
    const icon = L.divIcon({ className: "geo-label " + cls, html: "<span>" + esc(text) + "</span>", iconSize: [0, 0] });
    L.marker(latlng, { icon, pane: "decor", interactive: false, keyboard: false }).addTo(map);
  }
  function buildCity() {
    const c = visuals.CITY;
    // Grelha subtil por baixo de tudo (div própria: as panes do Leaflet não têm tamanho).
    if (map.getContainer) {
      const grid = document.createElement("div");
      grid.className = "map-grid";
      grid.setAttribute("aria-hidden", "true");
      const container = map.getContainer();
      const panes = container && container.querySelector ? container.querySelector(".leaflet-map-pane") : null;
      if (panes && panes.parentNode) panes.parentNode.insertBefore(grid, panes);
      else if (container && container.appendChild) container.appendChild(grid);
    }
    L.polyline(c.river.points, { pane: "decor", color: "#bae6fd", weight: 36, opacity: 0.55, interactive: false, lineCap: "round", lineJoin: "round", className: "river-band" }).addTo(map);
    L.polyline(c.river.points, { pane: "decor", color: "#7dd3fc", weight: 24, opacity: 0.6, interactive: false, lineCap: "round", lineJoin: "round", className: "river-mid" }).addTo(map);
    L.polyline(c.river.points, { pane: "decor", color: "#38bdf8", weight: 2, opacity: 0.5, interactive: false, lineCap: "round", lineJoin: "round", className: "river-edge" }).addTo(map);
    L.polyline(c.river.points, { pane: "decor", color: "#ffffff", weight: 2.4, opacity: 0.7, interactive: false, lineCap: "round", lineJoin: "round", className: "river-glow" }).addTo(map);
    addGeoLabel("river-label", c.river.label, c.river.name);
    addGeoLabel("river-label", c.oceanLabel, "Oceano Atlântico");

    c.bridges.forEach((b) => {
      const line = [b.from, b.to];
      L.polyline(line, { pane: "decor", color: "#ffffff", weight: 7, opacity: 0.9, interactive: false, lineCap: "round", className: "bridge-casing" }).addTo(map);
      const decks = b.double ? [visuals.offsetLine(line, 80, 0, 2), visuals.offsetLine(line, 80, 1, 2)] : [line];
      decks.forEach((pts) => {
        L.polyline(pts, { pane: "decor", color: "#64748b", weight: b.double ? 2 : 3.2, opacity: 1, interactive: false, lineCap: "round", className: "bridge-deck" }).addTo(map);
      });
      addGeoLabel("bridge-label" + (b.minor ? " minor" : ""), b.label, b.name);
    });

    c.parks.forEach((p) => {
      const pts = visuals.ellipsePoints(p.lat, p.lon, p.rx, p.ry);
      L.polygon(pts, { pane: "decor", color: "#86efac", weight: 1.2, opacity: 0.8, fillColor: "#4ade80", fillOpacity: 0.22, interactive: false, className: "park" }).addTo(map);
      addGeoLabel("park-label" + (p.minor ? " minor" : ""), [p.lat, p.lon], p.name);
    });

    c.landmarks.forEach((m) => {
      const icon = L.divIcon({
        className: "landmark",
        html: '<div class="lm">' + visuals.landmarkSvg(m.kind) + '<span class="lm-name">' + esc(m.name) + "</span></div>",
        iconSize: [0, 0],
      });
      L.marker([m.lat, m.lon], { icon, pane: "decor", interactive: false, keyboard: false }).addTo(map);
    });

    c.places.forEach((p) => addGeoLabel("place-label" + (p.minor ? " minor" : ""), [p.lat, p.lon], p.name));
  }
  if (hasRich) buildCity();

  // ---------- Rede base (linhas A–F) ----------
  const lineLayers = {};
  networkData.lines.forEach((l) => {
    const c = routeCoords(l);
    if (c.length < 2) return;
    lineLayers[l.id] = [
      L.polyline(c, { pane: "bg", color: "#fff", weight: hasRich ? 6.5 : 5, opacity: 0.4, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(map),
      L.polyline(c, { pane: "bg", color: l.color, weight: hasRich ? 2.6 : 2.4, opacity: hasRich ? 0.28 : 0.3, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(map),
    ];
  });

  // Linhas completas ficam com um traço mais forte.
  const completedLayers = {};
  function updateLineHighlights() {
    Object.keys(completedLayers).forEach((id) => {
      (completedLayers[id] || []).forEach((layer) => map.removeLayer(layer));
      delete completedLayers[id];
    });
    engine.completedLines(state).forEach((l) => {
      const c = routeCoords(l);
      if (c.length < 2) return;
      const a = L.polyline(c, { pane: "bg", color: "#fff", weight: 9, opacity: 0.65, interactive: false, lineCap: "round" }).addTo(map);
      const b = L.polyline(c, { pane: "bg", color: l.color, weight: 6, opacity: 0.75, interactive: false, lineCap: "round" }).addTo(map);
      completedLayers[l.id] = [a, b];
    });
    if (hasRich) applyLineFocus();
  }

  // Que linhas usam cada troço (para pistas paralelas e comboios).
  const edgeLines = new Map();
  networkData.lines.forEach((l) => {
    const ids = (l.stops || []).map((x) => x.id);
    for (let i = 0; i < ids.length - 1; i++) {
      const k = engine.edgeKey(ids[i], ids[i + 1]);
      if (!edgeLines.has(k)) edgeLines.set(k, []);
      if (!edgeLines.get(k).includes(l.id)) edgeLines.get(k).push(l.id);
    }
  });

  // Pistas acesas num troço: só as linhas onde as duas estações já foram abertas.
  function lanesForKey(key) {
    const parts = key.split("|");
    const a = parts[0], b = parts[1];
    return (edgeLines.get(key) || []).filter((lineId) => engine.lineOwns(state, lineId, a) && engine.lineOwns(state, lineId, b));
  }

  // ---------- Troços comprados ----------
  const ZOOM_LANE_PX = 3.2; // separação entre pistas, em píxeis do ecrã
  const ownedEdgeLayers = new Map();
  function drawEdge(id1, id2) {
    const key = engine.edgeKey(id1, id2);
    if (ownedEdgeLayers.has(key)) return;
    const a = stationsById[id1], b = stationsById[id2];
    if (!a || !b) return;
    const lanes = lanesForKey(key);
    if (!lanes.length) return;
    if (!hasRich) {
      const layer = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {
        pane: "owned", color: "#16a34a", weight: 5, opacity: 1, interactive: false,
      }).addTo(map);
      ownedEdgeLayers.set(key, [layer]);
      return;
    }
    const base = [[a.lat, a.lon], [b.lat, b.lon]];
    const zoom = map.getZoom ? map.getZoom() : 14;
    const step = visuals.metersPerPixel((a.lat + b.lat) / 2, zoom) * ZOOM_LANE_PX;
    const pts = lanes.map((lineId, i) => (lanes.length > 1 ? visuals.offsetLine(base, step, i, lanes.length) : base));
    const layers = [];
    // Primeiro todas as bainhas brancas, depois as cores, para as pistas não se taparem.
    pts.forEach((p) => {
      layers.push(L.polyline(p, { pane: "owned", color: "#ffffff", weight: 8, opacity: 1, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(map));
    });
    pts.forEach((p, i) => {
      const color = lineColors[lanes[i]] || "#16a34a";
      layers.push(L.polyline(p, { pane: "owned", color: color, weight: 4, opacity: 1, interactive: false, lineCap: "round", lineJoin: "round" }).addTo(map));
    });
    ownedEdgeLayers.set(key, layers);
  }
  function redrawEdges() {
    ownedEdgeLayers.forEach((layers) => layers.forEach((layer) => map.removeLayer(layer)));
    ownedEdgeLayers.clear();
    state.edges.forEach((k) => {
      const parts = k.split("|");
      drawEdge(parts[0], parts[1]);
    });
  }
  redrawEdges();

  // ---------- Comboios ----------
  const trains = [];
  const trainMem = {};
  let hoverTrain = null;
  let lastTrainSig = "";

  function pointOnPath(path, progress) {
    const segs = path.length - 1;
    const f = Math.max(0, Math.min(1, progress)) * segs;
    const i = Math.min(Math.floor(f), segs - 1);
    const r = f - i;
    const p1 = path[i], p2 = path[i + 1];
    return [p1[0] + (p2[0] - p1[0]) * r, p1[1] + (p2[1] - p1[1]) * r];
  }

  function trainPathForLine(line, stopIds) {
    const pts = [];
    const zoom = map.getZoom ? map.getZoom() : 14;
    for (let i = 0; i < stopIds.length - 1; i++) {
      const a = stationsById[stopIds[i]], b = stationsById[stopIds[i + 1]];
      if (!a || !b) continue;
      const key = engine.edgeKey(stopIds[i], stopIds[i + 1]);
      const here = lanesForKey(key);
      const lanes = here.length ? here : [line.id];
      const idx = Math.max(0, lanes.indexOf(line.id));
      const step = visuals.metersPerPixel((a.lat + b.lat) / 2, zoom) * ZOOM_LANE_PX;
      const seg = lanes.length > 1
        ? visuals.offsetLine([[a.lat, a.lon], [b.lat, b.lon]], step, idx, lanes.length)
        : [[a.lat, a.lon], [b.lat, b.lon]];
      if (i === 0) pts.push(seg[0]);
      pts.push(seg[1]);
    }
    return pts;
  }

  // Troços contíguos de uma linha onde o jogador já abriu as estações.
  function runsForLine(line) {
    const runs = [];
    let run = [];
    (line.stops || []).forEach((x) => {
      if (engine.lineOwns(state, line.id, x.id)) run.push(x.id);
      else { if (run.length > 1) runs.push(run); run = []; }
    });
    if (run.length > 1) runs.push(run);
    return runs;
  }

  function trainHtml(line, cars) {
    const car = '<span class="t-car"><i class="t-roof"></i><i class="t-win"></i><i class="t-win w2"></i></span>';
    const gang = '<span class="t-gang"></span>';
    let body = car + gang + car;
    if (cars >= 3) body += gang + car;
    return '<div class="train" style="--c:' + line.color + '">' +
      '<span class="t-trail"></span><span class="t-beam"></span>' +
      '<span class="t-body"><span class="t-tail"></span>' + body + '<span class="t-head"></span></span>' +
      "</div>";
  }

  function trainAngle(t) {
    if (!map.latLngToContainerPoint) return t.lastRot || 0;
    const a = pointOnPath(t.path, t.progress);
    const b = pointOnPath(t.path, Math.max(0, Math.min(1, t.progress + t.dir * 0.03)));
    const pa = map.latLngToContainerPoint(a), pb = map.latLngToContainerPoint(b);
    const dx = pb.x - pa.x, dy = pb.y - pa.y;
    if (Math.hypot(dx, dy) < 0.01) return t.lastRot || 0;
    t.lastRot = (Math.atan2(dy, dx) * 180) / Math.PI;
    return t.lastRot;
  }

  function trainSig() {
    const fleet = Array.isArray(state.fleet) ? state.fleet : [];
    return fleet.map((t) => [t.id, t.lineId, t.model, t.level].join(":")).join(",") + "|" +
      networkData.lines.map((l) => Object.keys((state.lines && state.lines[l.id]) || {}).length).join(",");
  }

  function spawnTrains() {
    trains.forEach((t) => { if (t.marker && map.removeLayer) map.removeLayer(t.marker); });
    trains.length = 0;
    hoverTrain = null;
    hideTip();
    lastTrainSig = trainSig();

    if (!hasRich) {
      networkData.lines.forEach((line) => {
        const runs = runsForLine(line);
        if (!runs.length) return;
        const path = runs[0].map((id) => stationsById[id]).filter(Boolean).map((s) => [s.lat, s.lon]);
        if (path.length < 2) return;
        const marker = L.circleMarker(path[0], {
          pane: "train", radius: 5, color: "#fff", weight: 2, fillColor: line.color, fillOpacity: 1, interactive: false,
        }).addTo(map);
        const mem = trainMem[line.id] || { progress: Math.random(), dir: 1 };
        trainMem[line.id] = mem;
        trains.push({ marker, path, progress: mem.progress, speed: 0.04, dir: mem.dir, mem, key: line.id, latlng: path[0], train: null });
      });
      return;
    }

    const fleet = Array.isArray(state.fleet) ? state.fleet : [];
    networkData.lines.forEach((line) => {
      const runs = runsForLine(line);
      if (!runs.length) return;
      const lineTrains = fleet.filter((tr) => tr.lineId === line.id);
      lineTrains.forEach((tr, idx) => {
        const stopIds = runs[idx % runs.length];
        const path = trainPathForLine(line, stopIds);
        if (path.length < 2) return;
        const cars = engine.trainCars(tr);
        const mem = trainMem[tr.id] || { progress: Math.random() * 0.6, dir: Math.random() < 0.5 ? 1 : -1 };
        trainMem[tr.id] = mem;
        const start = pointOnPath(path, mem.progress);
        const icon = L.divIcon({ className: "train-marker", html: trainHtml(line, cars), iconSize: [0, 0] });
        const marker = L.marker(start, { icon, pane: "fleet", interactive: true, keyboard: false }).addTo(map);
        const t = {
          marker, line, cars, path, progress: mem.progress, dir: mem.dir,
          speed: 0.035 * engine.trainSpeed(tr, state), mem, key: tr.id, latlng: start, inner: null, lastRot: 0, train: tr,
        };
        marker.on("mouseover", () => { hoverTrain = t; showTrainTip(t); });
        marker.on("mouseout", () => { if (hoverTrain === t) { hoverTrain = null; hideTip(); } });
        marker.on("click", () => {
          const real = engine.findTrain(state, tr.id);
          if (real) { showTrainTip(t); }
        });
        const el = marker.getElement ? marker.getElement() : null;
        if (el && el.querySelector) t.inner = el.querySelector(".train");
        trains.push(t);
      });
    });
  }

  let speedMult = 1;
  const SPEEDS = [0, 1, 2, 4];
  const speedBtn = document.getElementById("speedBtn");
  function applySpeed() {
    if (speedBtn) speedBtn.textContent = speedMult === 0 ? "⏸" : "×" + speedMult;
    if (document.body && document.body.classList) {
      document.body.classList.toggle("fast", speedMult > 1);
      document.body.classList.toggle("paused", speedMult === 0);
    }
  }
  if (speedBtn) {
    speedBtn.onclick = () => {
      speedMult = SPEEDS[(SPEEDS.indexOf(speedMult) + 1) % SPEEDS.length];
      applySpeed();
      toast(speedMult === 0 ? "Jogo em pausa" : "Velocidade do jogo: ×" + speedMult);
    };
  }

  let lastFrame = 0;
  function animateTrains(ts) {
    const now = typeof ts === "number" ? ts : Date.now();
    const dt = lastFrame ? Math.min(0.05, Math.max(0.001, (now - lastFrame) / 1000)) : 0.016;
    lastFrame = now;
    const visMul = speedMult === 0 ? 0 : 1 + (speedMult - 1) * 0.25;
    trains.forEach((t) => {
      if (visMul > 0) {
        if (t.train) {
          const alive = (t.train.health == null ? 100 : t.train.health) > 0;
          t.speed = alive ? 0.035 * engine.trainSpeed(t.train, state) : 0;
        }
        t.progress += t.speed * t.dir * dt * visMul;
        if (t.progress >= 1) { t.progress = 1; t.dir = -1; }
        if (t.progress <= 0) { t.progress = 0; t.dir = 1; }
        const pos = pointOnPath(t.path, t.progress);
        t.latlng = pos;
        t.marker.setLatLng(pos);
        if (t.mem) { t.mem.progress = t.progress; t.mem.dir = t.dir; }
        if (t.inner) t.inner.style.setProperty("--rot", trainAngle(t).toFixed(1) + "deg");
      }
      if (hasRich && hoverTrain === t) placeTip(t.latlng);
    });
    requestAnimationFrame(animateTrains);
  }

  // ---------- Estações ----------
  const markers = {};
  function styleOf(s) {
    if (hasRich) {
      // Alvo de clique invisível; o desenho da estação é a cápsula.
      return { radius: 15 + touchPad, color: "transparent", weight: 0, fillColor: "#000000", fillOpacity: 0.001 };
    }
    if (state.owned[s.id]) {
      const lv = state.owned[s.id];
      return { radius: 5 + Math.min(lv, 5) + touchPad, color: "#fff", weight: 2.5, fillColor: "#16a34a", fillOpacity: 1 };
    }
    if (engine.bestOpen(state, s.id).status === "open") {
      return { radius: 7 + touchPad, color: "#fff", weight: 2.5, fillColor: "#d97706", fillOpacity: 1 };
    }
    return { radius: 4 + touchPad, color: "#fff", weight: 2, fillColor: lineColors[(s.routes || [])[0]] || "#94a3b8", fillOpacity: 0.95 };
  }

  // Cápsulas, orientação e nomes alternados.
  const stationOrient = {}, stationAlt = {}, capsuleEls = {};

  function capsuleState(s) {
    const owned = state.owned[s.id] || 0;
    const info = engine.bestOpen(state, s.id);
    const reachable = info.status === "open";
    const affordable = reachable && state.money >= info.cost;
    const capBonus = engine.stationCapacityBonus(state, s.id);
    const occ = owned && visuals ? visuals.occupancy(s.id, owned, Object.keys(state.owned).length, Date.now(), capBonus) : 0;
    return { owned, reachable, affordable, occ, info };
  }
  function capsuleClasses(s, st) {
    return "st-cap st-" + (stationOrient[s.id] || "h") + (stationAlt[s.id] ? " st-alt" : "") +
      (st.owned ? " st-owned" : st.reachable ? " st-avail" : " st-locked") +
      ((s.routes || []).length >= 4 ? " st-hub" : "") +
      (st.owned && st.occ >= 0.95 ? " st-hot" : st.owned && st.occ >= 0.8 ? " st-warn" : "");
  }
  function dotsHtml(s) {
    return (s.routes || []).map((r) => '<i class="st-dot' + (engine.lineOwns(state, r, s.id) ? " on" : "") + '" style="--c:' + (lineColors[r] || "#94a3b8") + '"></i>').join("");
  }
  function fxHtml(st) {
    let out = "";
    if (st.owned) {
      const pct = Math.round(st.occ * 100);
      const lvl = st.occ >= 0.95 ? "hot" : st.occ >= 0.8 ? "warn" : "ok";
      out += '<span class="st-bar ' + lvl + '"><i style="width:' + pct + '%"></i></span>';
      out += '<span class="st-meta">Nv ' + st.owned + " · " + pct + "%</span>";
      if (st.occ >= 0.8) out += '<span class="st-alert" aria-hidden="true">!</span>';
    } else if (st.affordable) {
      out += '<span class="st-buy" aria-hidden="true">+</span>';
    }
    return out;
  }
  function capsuleHtml(s) {
    const st = capsuleState(s);
    return '<div class="' + capsuleClasses(s, st) + '">' +
      '<span class="st-dyn">' + dotsHtml(s) + "</span>" +
      '<span class="st-fx">' + fxHtml(st) + "</span>" +
      '<span class="st-name">' + esc(s.name) + "</span>" +
      '<span class="st-p" aria-hidden="true"><i style="--dx:4px"></i><i style="--dx:-5px"></i><i style="--dx:2px"></i></span>' +
      "</div>";
  }
  function refreshCapsules() {
    if (!hasRich) return;
    Object.keys(capsuleEls).forEach((id) => {
      const el = capsuleEls[id], s = stationsById[id];
      if (!el || !s || !el.querySelector) return;
      const cap = el.querySelector(".st-cap");
      if (!cap) return;
      const st = capsuleState(s);
      cap.className = capsuleClasses(s, st);
      const dyn = cap.querySelector(".st-dyn");
      if (dyn) dyn.innerHTML = dotsHtml(s);
      const fx = cap.querySelector(".st-fx");
      if (fx) fx.innerHTML = fxHtml(st);
    });
  }
  function initRichStations() {
    const axis = {};
    networkData.stations.forEach((s) => { axis[s.id] = [0, 0]; });
    networkData.lines.forEach((l) => {
      const ids = (l.stops || []).map((x) => x.id);
      for (let i = 0; i < ids.length - 1; i++) {
        const a = stationsById[ids[i]], b = stationsById[ids[i + 1]];
        if (!a || !b) continue;
        axis[a.id][0] += b.lat - a.lat; axis[a.id][1] += b.lon - a.lon;
        axis[b.id][0] += a.lat - b.lat; axis[b.id][1] += a.lon - b.lon;
      }
    });
    networkData.stations.forEach((s, idx) => {
      stationOrient[s.id] = visuals.capsuleOrientation([0, 0], axis[s.id] || [0, 0]);
      stationAlt[s.id] = idx % 2 === 1;
      const icon = L.divIcon({ className: "st-marker", html: capsuleHtml(s), iconSize: [0, 0] });
      const m = L.marker([s.lat, s.lon], { icon, pane: "stations", interactive: false, keyboard: false }).addTo(map);
      capsuleEls[s.id] = m.getElement ? m.getElement() : null;
    });
  }

  function refreshMarkers() {
    if (hasRich) { refreshCapsules(); return; }
    networkData.stations.forEach((s) => {
      if (markers[s.id]) markers[s.id].setStyle(styleOf(s));
    });
  }

  // ---------- Tooltips flutuantes ----------
  const hoverTip = document.getElementById("hoverTip");
  function placeTip(latlng) {
    if (!hoverTip || !map.latLngToContainerPoint) return;
    const p = map.latLngToContainerPoint(latlng);
    const rect = map.getContainer && map.getContainer().getBoundingClientRect ? map.getContainer().getBoundingClientRect() : { left: 0, top: 0 };
    hoverTip.style.left = (rect.left + p.x) + "px";
    hoverTip.style.top = (rect.top + p.y) + "px";
  }
  function hideTip() {
    if (hoverTip && hoverTip.classList) hoverTip.classList.remove("show");
  }
  function stationTipHtml(s) {
    const routes = s.routes || [];
    const dots = routes.map((r) => '<span class="tip-dot' + (engine.lineOwns(state, r, s.id) ? " on" : "") + '" style="background:' + (lineColors[r] || "#94a3b8") + '"></span>').join("");
    let status;
    const st = capsuleState(s);
    if (st.owned) {
      const b = engine.stationBreakdown(s.id, state);
      status = "Tua · nível " + st.owned + " · +" + b.total + " €/s · " + Math.round(st.occ * 100) + "% de lotação";
      if (st.reachable) status += " · Linha " + engine.lineLetter(st.info.lineId) + " por " + engine.fmt(st.info.cost);
    } else if (st.reachable) {
      const prev = engine.previewBuy(state, s.id, st.info.lineId);
      const label = st.info.kind === "hub" ? "Hub: expansão -50%" : st.info.kind === "start" ? "Início de linha" : "Disponível";
      status = label + " na Linha " + engine.lineLetter(st.info.lineId) + " · " + engine.fmt(st.info.cost) + " · rende +" + prev.gain + " €/s";
    } else {
      status = "Bloqueada · expande a rede até aqui";
    }
    return "<strong>" + esc(s.name) + "</strong><span>" + dots + "Linha" + (routes.length > 1 ? "s " : " ") +
      routes.map((r) => engine.lineLetter(r)).join(", ") + "</span><br><span class='tip-muted'>" + status + "</span>";
  }
  function showStationTip(s) {
    if (!hoverTip) return;
    hoverTip.innerHTML = stationTipHtml(s);
    hoverTip.classList.add("show");
    placeTip([s.lat, s.lon]);
  }
  function showTrainTip(t) {
    if (!hoverTip) return;
    const tr = t.train;
    let extra = "";
    if (tr) {
      const model = engine.TRAIN_MODELS[tr.model];
      const net = engine.trainIncome(tr, state);
      extra = "<br><span class='tip-muted'>" + esc(model ? model.name : tr.model) + " · Nv " + tr.level + " · " +
        Math.round(tr.health) + "% saúde · " + tr.passengers + "/" + engine.trainCapacity(tr) + " pax · " +
        (net >= 0 ? "+" : "") + net + " €/s</span>";
    }
    hoverTip.innerHTML = "<strong>Comboio · Linha " + engine.lineLetter(t.line.id) + '</strong><span class="tip-muted">' +
      t.cars + " carruagens · em serviço" + (speedMult > 1 ? " · velocidade ×" + speedMult : speedMult === 0 ? " · pausa" : "") + "</span>" + extra;
    hoverTip.classList.add("show");
    placeTip(t.latlng);
  }

  // ---------- Som, ecrã inteiro, números flutuantes ----------
  let soundOn = readStorage(SOUND_KEY) !== "off";
  let audioCtx = null;
  const soundBtn = document.getElementById("soundBtn");
  const fsBtn = document.getElementById("fsBtn");

  function applySoundUi() {
    if (soundBtn) {
      soundBtn.textContent = soundOn ? "🔊" : "🔇";
      if (typeof soundBtn.setAttribute === "function") soundBtn.setAttribute("aria-pressed", String(soundOn));
      if (soundBtn.classList) soundBtn.classList.toggle("off", !soundOn);
    }
  }
  function playTone(kind) {
    if (!soundOn) return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (!audioCtx) audioCtx = new AC();
      if (audioCtx.state === "suspended" && audioCtx.resume) audioCtx.resume();
      const notes = kind === "buy" ? [[660, 0], [880, 0.09]]
        : kind === "upgrade" ? [[520, 0], [780, 0.09]]
        : kind === "reward" ? [[880, 0], [1180, 0.1], [1480, 0.2]]
        : kind === "alert" ? [[300, 0], [240, 0.12]]
        : [[520, 0]];
      notes.forEach((pair) => {
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = "sine";
        osc.frequency.value = pair[0];
        const t0 = audioCtx.currentTime + pair[1];
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(0.07, t0 + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.15);
        osc.connect(gain);
        gain.connect(audioCtx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.17);
      });
    } catch { /* o som é opcional */ }
  }
  function toggleSound() {
    soundOn = !soundOn;
    writeStorage(SOUND_KEY, soundOn ? "on" : "off");
    applySoundUi();
    if (soundOn) playTone("buy");
    toast(soundOn ? "Som ligado" : "Som desligado");
  }
  if (soundBtn) soundBtn.onclick = toggleSound;

  function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        if (document.exitFullscreen) document.exitFullscreen();
      } else if (document.documentElement && document.documentElement.requestFullscreen) {
        document.documentElement.requestFullscreen();
      }
    } catch { /* alguns browsers bloqueiam */ }
  }
  if (fsBtn) fsBtn.onclick = toggleFullscreen;

  function floatNumber(latlng, text, cls) {
    if (!hasRich || typeof document.createElement !== "function" || !map.latLngToContainerPoint || !map.getContainer) return;
    const p = map.latLngToContainerPoint(latlng);
    const rect = map.getContainer().getBoundingClientRect();
    const el = document.createElement("div");
    el.className = "float-num " + (cls || "");
    el.textContent = text;
    el.style.left = (rect.left + p.x) + "px";
    el.style.top = (rect.top + p.y - 14) + "px";
    document.body.appendChild(el);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 1500);
  }

  // ---------- Minimapa ----------
  const minimapEl = document.getElementById("minimap");
  const MINI = { W: 150, H: 116, minLat: 0, maxLat: 1, minLon: 0, maxLon: 1, ready: false };
  function miniX(lon) { return ((lon - MINI.minLon) / (MINI.maxLon - MINI.minLon)) * MINI.W; }
  function miniY(lat) { return ((MINI.maxLat - lat) / (MINI.maxLat - MINI.minLat)) * MINI.H; }
  function initMinimap() {
    if (!minimapEl || typeof document.createElement !== "function") return;
    const lats = networkData.stations.map((s) => s.lat), lons = networkData.stations.map((s) => s.lon);
    const padLat = (Math.max(...lats) - Math.min(...lats)) * 0.06;
    const padLon = (Math.max(...lons) - Math.min(...lons)) * 0.06;
    MINI.minLat = Math.min(...lats) - padLat; MINI.maxLat = Math.max(...lats) + padLat;
    MINI.minLon = Math.min(...lons) - padLon; MINI.maxLon = Math.max(...lons) + padLon;
    let svg = '<svg viewBox="0 0 ' + MINI.W + " " + MINI.H + '" preserveAspectRatio="none" aria-hidden="true">';
    networkData.lines.forEach((l) => {
      const pts = routeCoords(l).map((p) => miniX(p[1]).toFixed(1) + "," + miniY(p[0]).toFixed(1)).join(" ");
      svg += '<polyline points="' + pts + '" fill="none" stroke="' + l.color + '" stroke-opacity=".28" stroke-width="1"/>';
    });
    networkData.stations.forEach((s) => {
      const r = (s.routes || []).length >= 4 ? 2 : 1.4;
      svg += '<circle class="mm-dot" data-id="' + s.id + '" cx="' + miniX(s.lon).toFixed(1) + '" cy="' + miniY(s.lat).toFixed(1) + '" r="' + r + '"/>';
    });
    svg += '<rect class="mm-view" x="0" y="0" width="0" height="0" rx="2"/></svg>';
    minimapEl.innerHTML = svg;
    MINI.ready = true;
    if (minimapEl.addEventListener) {
      minimapEl.addEventListener("click", (e) => {
        const rect = minimapEl.getBoundingClientRect();
        const x = ((e.clientX - rect.left) / rect.width) * MINI.W;
        const y = ((e.clientY - rect.top) / rect.height) * MINI.H;
        const lon = MINI.minLon + (x / MINI.W) * (MINI.maxLon - MINI.minLon);
        const lat = MINI.maxLat - (y / MINI.H) * (MINI.maxLat - MINI.minLat);
        const z = Math.max(13, map.getZoom ? map.getZoom() : 14);
        if (typeof map.setView === "function") map.setView([lat, lon], z);
      });
    }
  }
  function updateMinimap() {
    if (!MINI.ready || !minimapEl || !minimapEl.querySelectorAll) return;
    Array.prototype.forEach.call(minimapEl.querySelectorAll(".mm-dot"), (dot) => {
      const id = dot.getAttribute("data-id");
      dot.classList.toggle("owned", !!(state.owned && state.owned[id]));
      dot.classList.toggle("lit", !!(state.lines && Object.keys(state.lines).some((l) => state.lines[l] && state.lines[l][id])));
    });
    const rect = minimapEl.querySelector(".mm-view");
    const view = map.getBounds && map.getBounds();
    if (!rect || !view || typeof view.getWest !== "function") return;
    const x1 = Math.max(0, miniX(view.getWest())), x2 = Math.min(MINI.W, miniX(view.getEast()));
    const y1 = Math.max(0, miniY(view.getNorth())), y2 = Math.min(MINI.H, miniY(view.getSouth()));
    rect.setAttribute("x", x1.toFixed(1));
    rect.setAttribute("y", y1.toFixed(1));
    rect.setAttribute("width", Math.max(0, x2 - x1).toFixed(1));
    rect.setAttribute("height", Math.max(0, y2 - y1).toFixed(1));
  }

  // ---------- Lost & Found ----------
  let lostFound = null;
  let nextLostAt = Date.now() + 45000;
  function removeLostFound() {
    if (lostFound && lostFound.marker && map.removeLayer) map.removeLayer(lostFound.marker);
    lostFound = null;
  }
  function spawnLostFound() {
    if (!hasRich || lostFound) return;
    let ids = Object.keys(state.owned || {}).filter((id) => stationsById[id]);
    if (!ids.length) return;
    // Prefere estações visíveis no ecrã, para o objeto perdido poder ser clicado.
    const view = map.getBounds && map.getBounds();
    if (view && typeof view.contains === "function") {
      const visible = ids.filter((id) => view.contains([stationsById[id].lat, stationsById[id].lon]));
      if (visible.length) ids = visible;
    }
    const s = stationsById[ids[Math.floor(Math.random() * ids.length)]];
    const latlng = [s.lat + 0.0006, s.lon + 0.0009];
    const icon = L.divIcon({
      className: "lf-marker",
      html: '<div class="lf"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (visuals.LOST_ICON || "") + '"/></svg><span class="lf-label">Objeto perdido</span></div>',
      iconSize: [0, 0],
    });
    const marker = L.marker(latlng, { icon, pane: "lf", interactive: true, keyboard: false }).addTo(map);
    marker.on("click", () => {
      const res = engine.collectLostFound(state, Date.now());
      floatNumber([s.lat, s.lon], "+" + engine.fmt(res.reward), "gain");
      toast("Objeto perdido devolvido · +" + engine.fmt(res.reward), 3200);
      playTone("reward");
      removeLostFound();
      nextLostAt = Date.now() + 45000 + Math.random() * 45000;
      save(true);
    });
    lostFound = { marker, stationId: s.id, until: Date.now() + 40000 };
  }
  function updateLostFound(now) {
    if (!hasRich) return;
    if (lostFound && now > lostFound.until) {
      removeLostFound();
      nextLostAt = now + 30000;
    }
    if (!lostFound && now >= nextLostAt) spawnLostFound();
  }

  // ---------- Eventos: banner ----------
  const eventBanner = document.getElementById("eventBanner");
  function renderEventBanner() {
    if (!eventBanner) return;
    const ev = engine.activeEvent(state, Date.now());
    if (!ev) {
      eventBanner.hidden = true;
      if (eventBanner.classList) eventBanner.classList.remove("show");
      return;
    }
    const secs = Math.max(0, Math.ceil(ev.remaining / 1000));
    eventBanner.hidden = false;
    eventBanner.className = "event-banner show" + (ev.mult < 1 ? " bad" : "");
    eventBanner.innerHTML = '<span class="ev-icon">' + ev.icon + '</span><span class="ev-text"><strong>' + esc(ev.name) +
      "</strong><small>" + esc(ev.desc) + '</small></span><b class="ev-timer">' + secs + "s</b>";
  }

  // ---------- HUD, painéis e menu ----------
  const moneyEl = document.getElementById("money");
  const incomeEl = document.getElementById("income");
  const panel = document.getElementById("panel");
  const panelTitle = document.getElementById("panelTitle");
  const panelInfo = document.getElementById("panelInfo");
  const panelLines = document.getElementById("panelLines");
  const panelServices = document.getElementById("panelServices");
  const actionBtn = document.getElementById("actionBtn");
  const saveHintEl = document.getElementById("saveHint");
  const menuEl = document.getElementById("menu");
  const menuBody = document.getElementById("menuBody");
  const importFile = document.getElementById("importFile");
  const linesPanel = document.getElementById("linesPanel");
  const fleetPanel = document.getElementById("fleetPanel");
  const financePanel = document.getElementById("financePanel");
  const sidePanel = document.getElementById("sidePanel");
  let activeId = null;
  let panelLine = null;
  let reformArmed = false;
  let lastFocused = null;
  let theme = "auto";
  let pinnedLine = null;
  let hoverLine = null;
  let sideTab = "lines";
  let sideHover = false;
  let fleetLine = null;

  {
    const savedTheme = readStorage(THEME_KEY);
    if (savedTheme === "auto" || savedTheme === "light" || savedTheme === "dark") theme = savedTheme;
    else theme = state.dark ? "dark" : "auto";
  }

  function toast(msg, ms) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.textContent = msg;
    el.style.display = "block";
    clearTimeout(window._t);
    window._t = setTimeout(() => { el.style.display = "none"; }, ms || 2600);
  }

  function goalsText(list) {
    return list && list.length
      ? " · Meta: " + list.map((g) => g.title + " +" + engine.fmt(g.reward)).join(" · ")
      : "";
  }
  function linesText(ids) {
    return ids && ids.length
      ? " · Linha " + ids.map((id) => engine.lineLetter(id)).join(", ") + " completa! +25%"
      : "";
  }

  function renderMoney() {
    if (moneyEl) moneyEl.textContent = engine.fmt(state.money);
    if (incomeEl) incomeEl.textContent = "+" + engine.totalIncome(state) + " €/s";
  }

  const trend = [];
  function updateTrend() {
    trend.push(engine.totalIncome(state));
    if (trend.length > 48) trend.shift();
    const el = document.getElementById("trendLine");
    if (el && visuals && el.setAttribute) el.setAttribute("d", visuals.sparkPath(trend, 64, 20));
  }
  function updateGoalChip() {
    const chip = document.getElementById("goalChip");
    if (!chip) return;
    const next = engine.goals(state).find((g) => !g.claimed) || null;
    if (!next && !engine.goals(state).some((g) => !g.claimed)) {
      const done = engine.goals(state).length > 0;
      if (done && !chip.dataset.done) {
        chip.dataset.done = "1";
        chip.innerHTML = "<span><em>Todas as metas concluídas</em><b>✓</b></span>";
        chip.classList.add("show");
      }
      return;
    }
    if (!next) return;
    delete chip.dataset.done;
    const pct = next.target ? Math.min(100, Math.round((next.progress / next.target) * 100)) : 0;
    chip.innerHTML = "<span><em>Meta: " + esc(next.title) + "</em><b>" + next.progress + "/" + next.target + "</b></span>" +
      "<span class='bar'><i style='width:" + pct + "%'></i></span>";
    chip.classList.add("show");
  }

  let saveHintTimer = null;
  function showSaved() {
    if (!saveHintEl) return;
    saveHintEl.textContent = "Guardado";
    saveHintEl.classList.add("show");
    clearTimeout(saveHintTimer);
    saveHintTimer = setTimeout(() => saveHintEl.classList.remove("show"), 1600);
  }

  function save(showHint) {
    state.lastSeen = Date.now();
    const ok = writeStorage(SAVE_KEY, JSON.stringify(state));
    if (!ok) {
      if (storageOk) {
        storageOk = false;
        toast("Não foi possível guardar. O jogo continua, mas o progresso não fica guardado.", 4000);
      }
    } else if (showHint) {
      showSaved();
    }
    renderMoney();
    refreshMarkers();
    if (trainSig() !== lastTrainSig) spawnTrains();
    renderSide();
    updateMinimap();
  }

  function isNight() {
    if (!visuals) return !!state.dark;
    return visuals.resolveTheme(theme, Date.now()) === "dark";
  }
  function applyTheme() {
    const dark = isNight();
    if (document.body && document.body.classList) {
      document.body.classList.toggle("dark", dark);
      document.body.classList.toggle("night", dark);
    }
  }

  function applySpeedUi() {
    applySpeed();
  }

  // Zoom semântico: longe = diagrama, perto = detalhe.
  function applyLod() {
    const z = map.getZoom ? map.getZoom() : 14;
    const lod = visuals ? visuals.zoomLod(z) : "mid";
    const container = map.getContainer && map.getContainer();
    const target = container || document.body;
    if (target && target.classList) {
      target.classList.remove("lod-far", "lod-mid", "lod-near");
      target.classList.add("lod-" + lod);
    }
  }

  function focusStation(s, zoom) {
    const z = Math.max(map.getZoom ? map.getZoom() : 14, zoom || 15);
    if (typeof map.flyTo === "function") map.flyTo([s.lat, s.lon], z, { duration: 0.6 });
    else map.setView([s.lat, s.lon], z);
  }
  function flyBounds(bounds, maxZoom) {
    if (typeof map.flyToBounds === "function") map.flyToBounds(bounds, { padding: [70, 70], maxZoom: maxZoom || 15, duration: 0.6 });
    else map.fitBounds(bounds, { padding: [60, 60], maxZoom: maxZoom || 15 });
  }

  // ---------- Aba Linhas ----------
  function stationCrowd(id) {
    const s = stationsById[id];
    if (!s || !state.owned[id]) return 0;
    return capsuleState(s).occ;
  }

  function renderLinesPanel() {
    if (!linesPanel) return;
    linesPanel.innerHTML = networkData.lines.map((l) => {
      const ids = (l.stops || []).map((x) => x.id);
      const own = ids.filter((id) => engine.lineOwns(state, l.id, id)).length;
      const pct = ids.length ? Math.round((own / ids.length) * 100) : 0;
      const complete = ids.length > 0 && own === ids.length;
      const active = (hoverLine || pinnedLine) === l.id;
      const letter = engine.lineLetter(l.id);
      const crowd = ids.filter((id) => engine.lineOwns(state, l.id, id) && stationCrowd(id) >= 0.8);
      const lineTrains = engine.fleetOnLine(state, l.id);
      const repairCost = engine.lineRepairCost(state, l.id);
      let extra = "";
      if (crowd.length) {
        const worst = crowd.slice().sort((a, b) => stationCrowd(b) - stationCrowd(a))[0];
        extra += '<button type="button" class="line-chip warn" data-center-station="' + worst + '" title="Centrar na estação sobrelotada">⚠ ' +
          crowd.length + (crowd.length === 1 ? " sobrelotada" : " sobrelotadas") + "</button>";
      }
      if (lineTrains.length) {
        const health = Math.round(lineTrains.reduce((sum, t) => sum + (t.health || 0), 0) / lineTrains.length);
        extra += '<span class="line-chip" title="Comboios na linha e saúde média">🚆 ' + lineTrains.length + " · " + health + "%</span>";
        if (repairCost > 0) {
          extra += '<button type="button" class="line-chip repair" data-repair-line="' + l.id + '"' + (state.money < repairCost ? " disabled" : "") +
            ' title="Reparar todos os comboios da linha">Reparar ' + engine.fmt(repairCost) + "</button>";
        }
      }
      return '<div class="line-block">' +
        '<button type="button" class="line-card' + (complete ? " done" : "") + (active ? " focus" : "") +
        '" data-line="' + l.id + '" style="--c:' + l.color + '" aria-pressed="' + (pinnedLine === l.id) +
        '" aria-label="Linha ' + letter + ", " + own + " de " + ids.length + ' estações">' +
        '<span class="lc-letter">' + letter + "</span>" +
        '<span class="lc-body"><span class="lc-top"><strong>Linha ' + letter + '</strong><span class="lc-count">' +
        own + "/" + ids.length + (complete ? " ✓" : "") + "</span></span>" +
        '<span class="lc-bar"><i style="width:' + pct + '%"></i></span></span></button>' +
        (extra ? '<div class="line-extra">' + extra + "</div>" : "") + "</div>";
    }).join("");
  }
  function applyLineFocus() {
    if (!hasRich) return;
    const active = hoverLine || pinnedLine;
    networkData.lines.forEach((l) => {
      const layers = lineLayers[l.id] || [];
      const isActive = l.id === active;
      if (layers[0] && layers[0].setStyle) layers[0].setStyle({ opacity: active ? (isActive ? 0.85 : 0.12) : 0.4, weight: isActive ? 7 : 6.5 });
      if (layers[1] && layers[1].setStyle) layers[1].setStyle({ opacity: active ? (isActive ? 0.9 : 0.08) : 0.28, weight: isActive ? 4.5 : 2.6 });
      (completedLayers[l.id] || []).forEach((ly) => { if (ly.setStyle) ly.setStyle({ opacity: active && !isActive ? 0.1 : 0.75 }); });
    });
    Object.keys(capsuleEls).forEach((id) => {
      const el = capsuleEls[id], s = stationsById[id];
      if (!el || !el.querySelector) return;
      const cap = el.querySelector(".st-cap");
      if (cap) cap.classList.toggle("st-focus", !!active && (s.routes || []).includes(active));
    });
    const c = map.getContainer && map.getContainer();
    if (c && c.classList) c.classList.toggle("line-focus", !!active);
    if (linesPanel && linesPanel.querySelectorAll) {
      Array.prototype.forEach.call(linesPanel.querySelectorAll(".line-card"), (card) => {
        card.classList.toggle("focus", (hoverLine || pinnedLine) === card.dataset.line);
        card.setAttribute("aria-pressed", String(pinnedLine === card.dataset.line));
      });
    }
  }
  function focusLine(lineId) {
    const line = networkData.lines.find((l) => l.id === lineId);
    if (!line) return;
    const ids = (line.stops || []).map((x) => x.id);
    const ownPts = ids.filter((id) => engine.lineOwns(state, line.id, id)).map((id) => stationsById[id]).filter(Boolean).map((s) => [s.lat, s.lon]);
    const allPts = ids.map((id) => stationsById[id]).filter(Boolean).map((s) => [s.lat, s.lon]);
    const pts = ownPts.length >= 2 ? ownPts : allPts;
    if (pts.length < 2) return;
    flyBounds(L.latLngBounds(pts), 14.5);
  }
  function centerStationAndOpen(id) {
    const s = stationsById[id];
    if (!s) return;
    focusStation(s, 15);
    openStation(id);
  }
  if (linesPanel && linesPanel.addEventListener) {
    const cardOf = (e) => (e.target && e.target.closest ? e.target.closest(".line-card") : null);
    linesPanel.addEventListener("mouseover", (e) => {
      const c = cardOf(e);
      if (c && hoverLine !== c.dataset.line) { hoverLine = c.dataset.line; applyLineFocus(); }
    });
    linesPanel.addEventListener("mouseout", (e) => {
      const c = cardOf(e);
      if (!c) return;
      if (e.relatedTarget && c.contains && c.contains(e.relatedTarget)) return;
      hoverLine = null;
      applyLineFocus();
    });
    linesPanel.addEventListener("focusin", (e) => {
      const c = cardOf(e);
      if (c) { hoverLine = c.dataset.line; applyLineFocus(); }
    });
    linesPanel.addEventListener("focusout", () => { hoverLine = null; applyLineFocus(); });
    linesPanel.addEventListener("click", (e) => {
      const target = e.target && e.target.closest ? e.target : null;
      const repair = target ? target.closest("[data-repair-line]") : null;
      if (repair) {
        const lineId = repair.getAttribute("data-repair-line");
        repairLineAction(lineId);
        return;
      }
      const crowd = target ? target.closest("[data-center-station]") : null;
      if (crowd) {
        centerStationAndOpen(crowd.getAttribute("data-center-station"));
        return;
      }
      const c = cardOf(e);
      if (!c) return;
      pinnedLine = pinnedLine === c.dataset.line ? null : c.dataset.line;
      applyLineFocus();
      if (pinnedLine) focusLine(pinnedLine);
    });
  }

  // ---------- Aba Frota ----------
  function renderFleetPanel() {
    if (!fleetPanel) return;
    const eligible = engine.eligibleLinesForTrain(state).map((l) => l.id);
    if (!eligible.includes(fleetLine)) fleetLine = eligible[0] || null;
    const models = Object.values(engine.TRAIN_MODELS);
    const shop = models.map((m) => {
      const net = engine.trainIncome({ model: m.key, level: 1, health: 100 }, state);
      return '<div class="shop-card"><div class="sc-head"><strong>' + esc(m.name) + '</strong><span class="badge">' + m.cars + " carr.</span></div>" +
        '<p class="sc-desc">' + esc(m.desc) + "</p>" +
        '<div class="sc-stats"><span>Cap. ' + m.capacity + "</span><span>Vel. " + String(m.speed).replace(".", ",") + "×</span><span>Manut. " +
        String(m.maintenance).replace(".", ",") + " €/s</span><span>Rede ~" + (net >= 0 ? "+" : "") + net + " €/s</span></div>" +
        '<button type="button" class="btn-buy" data-buy-train="' + m.key + '"' + (!fleetLine || state.money < m.cost ? " disabled" : "") +
        ">Comprar · " + engine.fmt(m.cost) + "</button></div>";
    }).join("");
    const selector = eligible.length
      ? '<label class="fleet-pick"><span>Linha</span><select id="fleetLine">' + eligible.map((id) =>
        '<option value="' + id + '"' + (id === fleetLine ? " selected" : "") + ">Linha " + engine.lineLetter(id) + "</option>").join("") + "</select></label>"
      : '<p class="small muted">Abre duas estações seguidas numa linha para poderes pôr lá um comboio.</p>';
    const list = (state.fleet || []).map((tr) => {
      const m = engine.TRAIN_MODELS[tr.model];
      if (!m) return "";
      const net = engine.trainIncome(tr, state);
      const cap = engine.trainCapacity(tr);
      const health = Math.round(tr.health || 0);
      const hCls = health >= 60 ? "ok" : health >= 25 ? "warn" : "hot";
      const upCost = engine.trainUpgradeCost(tr);
      const repCost = engine.trainRepairCost(tr);
      const maxed = tr.level >= MAX_TRAIN_LEVEL;
      return '<div class="fleet-card" style="--c:' + (lineColors[tr.lineId] || "#64748b") + '">' +
        '<div class="fc-head"><strong>' + esc(m.name) + '</strong><span class="badge line">Linha ' + engine.lineLetter(tr.lineId) +
        '</span><span class="badge">Nv ' + tr.level + " · " + engine.trainCars(tr) + " carr.</span></div>" +
        '<div class="fc-row"><span>Saúde</span><span class="bar ' + hCls + '"><i style="width:' + health + '%"></i></span><b>' + health + "%</b></div>" +
        "<div class=\"fc-stats\"><span>👥 " + tr.passengers + "/" + cap + "</span><span>🔁 " + tr.trips + " viagens</span><span>💶 " +
        engine.fmt(tr.revenue) + "</span><span>" + (net >= 0 ? "+" : "") + net + " €/s</span></div>" +
        '<div class="fc-actions">' +
        '<button type="button" class="mini-btn" data-upgrade-train="' + tr.id + '"' + (maxed || state.money < upCost ? " disabled" : "") + ">" +
        (maxed ? "Nível máximo" : "Melhorar · " + engine.fmt(upCost)) + "</button>" +
        '<button type="button" class="mini-btn" data-repair-train="' + tr.id + '"' + (repCost <= 0 || state.money < repCost ? " disabled" : "") + ">" +
        (repCost <= 0 ? "Como novo" : "Reparar · " + engine.fmt(repCost)) + "</button></div></div>";
    }).join("");
    fleetPanel.innerHTML = "<h3>Comprar comboio</h3>" + selector + '<div class="shop-grid">' + shop + "</div>" +
      "<h3>Frota (" + (state.fleet || []).length + ")</h3>" +
      (list || '<p class="small muted">Ainda não tens comboios. Um Eurotram custa ' + engine.fmt(600) + " e rende cerca de +4 €/s.</p>");
    const sel = document.getElementById("fleetLine");
    if (sel) sel.onchange = () => { fleetLine = sel.value; renderFleetPanel(); };
  }
  function repairLineAction(lineId) {
    const res = engine.repairLine(state, lineId);
    if (!res.ok) {
      toast(res.reason === "money" ? "Dinheiro insuficiente para reparar" : res.reason === "healthy" ? "Os comboios da linha estão como novos" : "Sem comboios nesta linha");
      return;
    }
    toast("Linha " + engine.lineLetter(lineId) + " reparada · " + res.count + (res.count === 1 ? " comboio" : " comboios") + " · -" + engine.fmt(res.cost));
    playTone("click");
    save(true);
    renderSide();
  }
  if (fleetPanel && fleetPanel.addEventListener) {
    fleetPanel.addEventListener("click", (e) => {
      const t = e.target && e.target.closest ? e.target.closest("[data-buy-train],[data-upgrade-train],[data-repair-train]") : null;
      if (!t) return;
      if (t.getAttribute("data-buy-train")) {
        const key = t.getAttribute("data-buy-train");
        const res = engine.buyTrain(state, fleetLine, key);
        if (!res.ok) {
          toast(res.reason === "money" ? "Dinheiro insuficiente" : "Abre duas estações seguidas na linha primeiro");
          return;
        }
        toast("Comboio " + engine.TRAIN_MODELS[key].name + " na Linha " + engine.lineLetter(fleetLine) + " · -" + engine.fmt(res.cost));
        playTone("buy");
        save(true);
        renderSide();
        renderMenuIfOpen();
        return;
      }
      if (t.getAttribute("data-upgrade-train")) {
        const res = engine.upgradeTrain(state, t.getAttribute("data-upgrade-train"));
        if (!res.ok) {
          toast(res.reason === "max" ? "Este comboio já está no nível máximo" : "Dinheiro insuficiente");
          return;
        }
        toast("Comboio " + res.train.id + " → nível " + res.level + " · -" + engine.fmt(res.cost));
        playTone("upgrade");
        save(true);
        renderSide();
        return;
      }
      if (t.getAttribute("data-repair-train")) {
        const res = engine.repairTrain(state, t.getAttribute("data-repair-train"));
        if (!res.ok) {
          toast(res.reason === "money" ? "Dinheiro insuficiente" : "O comboio já está como novo");
          return;
        }
        toast("Comboio " + res.train.id + " reparado · -" + engine.fmt(res.cost));
        playTone("click");
        save(true);
        renderSide();
      }
    });
  }

  // ---------- Aba Finanças ----------
  function renderFinancePanel() {
    if (!financePanel) return;
    const s = engine.stats(state);
    const fleetNet = (state.fleet || []).reduce((sum, tr) => sum + engine.trainIncome(tr, state), 0);
    const stationsNet = Math.max(0, s.income - fleetNet);
    const fare = engine.FARE_MODES[state.fare || "none"] || engine.FARE_MODES.none;
    const fareBtns = Object.values(engine.FARE_MODES).map((m) =>
      '<button type="button" class="seg-btn' + (m.key === fare.key ? " on" : "") + '" data-fare="' + m.key + '" title="' + esc(m.desc) +
      '" aria-pressed="' + (m.key === fare.key) + '">' + esc(m.name) + "</button>").join("");
    const rep = Math.round(s.reputation);
    const offer = engine.loanOffer(state);
    let loanHtml;
    if (state.loan) {
      loanHtml = '<div class="loan-box"><div class="fc-row"><span>Em dívida</span><b>' + engine.fmt(state.loan.remaining) + "</b></div>" +
        '<p class="small muted">Pediste ' + engine.fmt(state.loan.principal) + " com " + Math.round(LOAN_INTEREST * 100) +
        "% de juro. Total a devolver: " + engine.fmt(state.loan.remaining) + ".</p>" +
        '<div class="fc-actions"><button type="button" class="mini-btn" data-repay-loan="250"' + (state.money < 250 ? " disabled" : "") +
        ">Abater " + engine.fmt(250) + '</button><button type="button" class="mini-btn" data-repay-loan="all"' + (state.money < 1 ? " disabled" : "") +
        ">Pagar tudo · " + engine.fmt(Math.min(state.loan.remaining, Math.floor(state.money))) + "</button></div></div>";
    } else {
      loanHtml = '<p class="small muted">Podes pedir até ' + engine.fmt(offer.max) + ". Juro de " + Math.round(LOAN_INTEREST * 100) + "% num único pagamento.</p>" +
        '<div class="fc-actions">' + offer.options.map((a) => '<button type="button" class="mini-btn" data-take-loan="' + a + '">Pedir ' + engine.fmt(a) + "</button>").join("") + "</div>";
    }
    const ups = engine.globalUpgrades(state).map((u) => {
      const dots = Array.from({ length: u.max }, (_, i) => '<i class="' + (i < u.level ? "on" : "") + '"></i>').join("");
      return '<div class="up-card"><div class="up-head"><strong>' + esc(u.name) + '</strong><span class="badge">Nv ' + u.level + "/" + u.max + "</span></div>" +
        '<p class="small muted">' + esc(u.desc) + " · agora: " + esc(u.effect) + (u.maxed ? "" : " → " + esc(u.nextEffect)) + "</p>" +
        '<div class="up-dots">' + dots + "</div>" +
        '<button type="button" class="mini-btn" data-buy-upgrade="' + u.key + '"' + (u.maxed || state.money < u.cost ? " disabled" : "") + ">" +
        (u.maxed ? "Nível máximo" : "Comprar · " + engine.fmt(u.cost)) + "</button></div>";
    }).join("");
    const logs = (state.logs || []).slice(0, 12).map((entry) => {
      const d = new Date(entry.t);
      const hh = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
      return "<li><span>" + hh + "</span>" + esc(entry.text) + "</li>";
    }).join("");
    financePanel.innerHTML =
      "<h3>Resumo</h3><div class=\"fin-grid\">" +
      "<div><span>Rendimento</span><strong>+" + s.income + " €/s</strong><small>cota " + stationsNet + " · frota " + (fleetNet >= 0 ? "+" : "") + fleetNet + "</small></div>" +
      "<div><span>Reputação</span><strong>" + rep + '/100</strong><span class="bar ' + (rep >= 55 ? "ok" : rep >= 40 ? "warn" : "hot") + '"><i style="width:' + rep + '%"></i></span></div>' +
      "<div><span>Serviços</span><strong>" + s.services + "</strong></div>" +
      "<div><span>Passageiros</span><strong>" + s.passengers.toLocaleString("pt-PT") + "</strong></div></div>" +
      "<h3>Controlo de bilhete</h3><div class=\"seg\">" + fareBtns + '</div><p class="small muted">' + esc(fare.desc) +
      ". A reputação muda devagar e mexe no rendimento (até ±10%).</p>" +
      "<h3>Empréstimo</h3>" + loanHtml +
      "<h3>Upgrades globais</h3><div class=\"up-list\">" + ups + "</div>" +
      "<h3>Registo recente</h3>" + (logs ? '<ul class="logs">' + logs + "</ul>" : '<p class="small muted">Sem registos.</p>');
  }
  if (financePanel && financePanel.addEventListener) {
    financePanel.addEventListener("click", (e) => {
      const t = e.target && e.target.closest ? e.target.closest("[data-fare],[data-take-loan],[data-repay-loan],[data-buy-upgrade]") : null;
      if (!t) return;
      if (t.getAttribute("data-fare")) {
        const res = engine.setFareMode(state, t.getAttribute("data-fare"));
        if (res.ok) {
          toast("Controlo de bilhete: " + engine.FARE_MODES[res.mode].name);
          playTone("click");
          save(true);
          renderSide();
        }
        return;
      }
      if (t.getAttribute("data-take-loan")) {
        const res = engine.takeLoan(state, Number(t.getAttribute("data-take-loan")));
        if (!res.ok) {
          toast(res.reason === "active" ? "Já tens um empréstimo por pagar" : "Não podes pedir esse valor");
          return;
        }
        toast("Empréstimo de " + engine.fmt(res.amount) + " recebido · a devolver " + engine.fmt(res.loan.remaining));
        playTone("buy");
        save(true);
        renderSide();
        return;
      }
      if (t.getAttribute("data-repay-loan")) {
        const raw = t.getAttribute("data-repay-loan");
        const res = engine.repayLoan(state, raw === "all" ? null : Number(raw));
        if (!res.ok) {
          toast(res.reason === "money" ? "Dinheiro insuficiente" : "Não tens empréstimo");
          return;
        }
        toast(res.cleared ? "Empréstimo pago!" : "Abateste " + engine.fmt(res.paid) + " · faltam " + engine.fmt(res.remaining));
        playTone("reward");
        save(true);
        renderSide();
        return;
      }
      if (t.getAttribute("data-buy-upgrade")) {
        const key = t.getAttribute("data-buy-upgrade");
        const res = engine.buyGlobalUpgrade(state, key);
        if (!res.ok) {
          toast(res.reason === "max" ? "Já está no nível máximo" : "Dinheiro insuficiente");
          return;
        }
        toast(engine.GLOBAL_UPGRADES[key].name + " → nível " + res.level + " · -" + engine.fmt(res.cost));
        playTone("upgrade");
        save(true);
        renderSide();
        openRefresh();
      }
    });
  }

  // ---------- Separadores laterais ----------
  function setSideTab(tab) {
    if (tab !== "lines" && tab !== "fleet" && tab !== "finance") return;
    sideTab = tab;
    [["lines", "linesPanel"], ["fleet", "fleetPanel"], ["finance", "financePanel"]].forEach((pair) => {
      const body = document.getElementById(pair[1]);
      if (!body) return;
      const on = pair[0] === tab;
      if (body.style) body.style.display = on ? "" : "none";
      if ("hidden" in body) body.hidden = !on;
    });
    [["tabLines", "lines"], ["tabFleet", "fleet"], ["tabFinance", "finance"]].forEach((pair) => {
      const btn = document.getElementById(pair[0]);
      if (!btn || !btn.classList) return;
      const on = pair[1] === tab;
      btn.classList.toggle("active", on);
      btn.setAttribute("aria-selected", String(on));
    });
    renderSide();
  }
  function renderSide() {
    if (sideTab === "fleet") renderFleetPanel();
    else if (sideTab === "finance") renderFinancePanel();
    else renderLinesPanel();
  }
  [["tabLines", "lines"], ["tabFleet", "fleet"], ["tabFinance", "finance"]].forEach((pair) => {
    const btn = document.getElementById(pair[0]);
    if (btn) btn.onclick = () => setSideTab(pair[1]);
  });
  if (sidePanel && sidePanel.addEventListener) {
    sidePanel.addEventListener("mouseenter", () => { sideHover = true; });
    sidePanel.addEventListener("mouseleave", () => { sideHover = false; });
  }

  // ---------- Painel de estação ----------
  function closePanel() {
    const wasOpen = panel.style.display === "block";
    activeId = null;
    panelLine = null;
    panel.style.display = "none";
    if (wasOpen && lastFocused && typeof lastFocused.focus === "function") {
      try { lastFocused.focus(); } catch { /* ignore */ }
    }
  }

  function openRefresh() {
    if (activeId && panel.style.display === "block") openStation(activeId);
  }

  function openStation(id, keepLine) {
    const s = stationsById[id];
    if (!s) return;
    const wasHidden = panel.style.display !== "block";
    if (activeId !== id) panelLine = null;
    activeId = id;
    if (wasHidden && typeof document.activeElement === "object") lastFocused = document.activeElement;
    panel.style.display = "block";
    if (wasHidden && typeof panel.focus === "function") panel.focus();
    panelTitle.textContent = s.name;

    const owned = state.owned[id] || 0;
    const routeIds = s.routes || [];
    const best = engine.bestOpen(state, id);
    if (!keepLine) {
      if (owned) {
        const ownedLines = routeIds.filter((r) => engine.lineOwns(state, r, id));
        if (!panelLine || !ownedLines.includes(panelLine)) panelLine = ownedLines[0] || null;
      } else if (!panelLine || engine.openInfo(state, id, panelLine).status !== "open") {
        panelLine = best.status === "open" ? best.lineId : null;
      }
    }
    const selected = !owned && panelLine ? engine.openInfo(state, id, panelLine) : null;

    if (panelLines) {
      panelLines.innerHTML = routeIds.map((r) => {
        const color = lineColors[r] || "#64748b";
        const letter = engine.lineLetter(r);
        const ink = inkFor(color);
        if (engine.lineOwns(state, r, id)) {
          return '<span class="chip" style="--c:' + color + ";color:" + ink + '">Linha ' + letter + " ✓</span>";
        }
        const info = engine.openInfo(state, id, r);
        if (info.status === "open") {
          if (owned) {
            return '<button type="button" class="chip chip-btn" data-open-line="' + r + '" style="--c:' + color + ";color:" + ink + '"' +
              (state.money < info.cost ? " disabled" : "") + ' title="Abrir nesta linha' + (info.kind === "hub" ? " (hub: -50%)" : "") + '">+ Linha ' +
              letter + " · " + engine.fmt(info.cost) + (info.kind === "hub" ? " −50%" : "") + "</button>";
          }
          const isSel = panelLine === r;
          return '<button type="button" class="chip chip-btn' + (isSel ? " sel" : "") + '" data-pick-line="' + r + '" style="--c:' + color + ";color:" + ink +
            '" aria-pressed="' + isSel + '" title="Comprar na Linha ' + letter + '">Linha ' + letter + " · " + engine.fmt(info.cost) +
            (info.kind === "hub" ? " −50%" : "") + "</button>";
        }
        return '<span class="chip locked" style="--c:' + color + '" title="Ainda bloqueada nesta linha">Linha ' + letter + " 🔒</span>";
      }).join("");
    }

    const b = engine.stationBreakdown(id, state);

    if (owned) {
      const lv = state.owned[id];
      const next = engine.yieldAt(id, lv + 1, state);
      const cost = engine.upgradeCost(id, lv);
      const lines = ["Nível " + lv + " · +" + b.total + " €/s", "Base: " + b.baseText];
      if (b.notes.length) lines.push("Bónus: " + b.notes.join(" · "));
      const openElsewhere = routeIds.filter((r) => !engine.lineOwns(state, r, id) && engine.openInfo(state, id, r).status === "open");
      if (openElsewhere.length) lines.push("Podes abrir esta estação noutras linhas nos botões acima (hub: -50%).");
      lines.push("Melhorar → nível " + (lv + 1) + " (+" + next + " €/s)");
      panelInfo.textContent = lines.join("\n");
      actionBtn.textContent = "Melhorar · " + engine.fmt(cost);
      actionBtn.className = "action upgrade";
      actionBtn.disabled = state.money < cost;
      actionBtn.dataset.mode = "upgrade";
      actionBtn.dataset.cost = String(cost);
      delete actionBtn.dataset.from;

      if (panelServices) {
        panelServices.innerHTML = "<h3>Serviços da estação</h3>" + engine.serviceList().map((sv) => {
          const installed = Array.isArray(state.services[id]) && state.services[id].includes(sv.key);
          return '<button type="button" class="svc' + (installed ? " on" : "") + '" data-service="' + sv.key + '"' +
            (installed || state.money < sv.cost ? " disabled" : "") + '><span><strong>' + esc(sv.name) + "</strong><small>" + esc(sv.desc) +
            "</small></span><b>" + (installed ? "✓" : engine.fmt(sv.cost)) + "</b></button>";
        }).join("") + '<p class="svc-cap">Capacidade: ' + engine.stationCapacity(state, id) + " passageiros</p>";
      }
    } else {
      if (panelServices) panelServices.innerHTML = "";
      const info = selected && selected.status === "open" ? selected : best;
      const lines = ["Base: " + b.baseText];
      if (b.notes.length) lines.push("Especial: " + b.notes.join(" · "));
      if (info.status === "open") {
        const cost = info.cost;
        const prev = engine.previewBuy(state, id, info.lineId);
        const letter = engine.lineLetter(info.lineId);
        if (info.kind === "hub") lines.unshift("Esta estação já existe noutra linha. Expansão de plataforma na Linha " + letter + " com -50%.");
        else if (info.kind === "start") lines.unshift("Primeira estação da Linha " + letter + ".");
        else lines.unshift("Estação disponível. Compra para ligar à tua rede.");
        lines.push("Comprar rende +" + prev.gain + " €/s.");
        panelInfo.textContent = lines.join("\n");
        actionBtn.textContent = "Comprar · " + engine.fmt(cost) + " · Linha " + letter;
        actionBtn.className = "action";
        actionBtn.disabled = state.money < cost;
        actionBtn.dataset.mode = "buy";
        actionBtn.dataset.cost = String(cost);
        actionBtn.dataset.from = info.from;
      } else {
        const nb = engine.neighborInfo(id);
        lines.unshift("Ainda não podes comprar. Expande a rede até chegar aqui.");
        if (nb.length) {
          lines.push("Vizinhos: " + nb.map((n) => n.name + " (Linha" + (n.lines.length > 1 ? "s " : " ") + n.lines.join(", ") + ")").join("; "));
        }
        panelInfo.textContent = lines.join("\n");
        actionBtn.textContent = "Bloqueada";
        actionBtn.className = "action locked";
        actionBtn.disabled = true;
        actionBtn.dataset.mode = "";
        actionBtn.dataset.cost = "0";
        delete actionBtn.dataset.from;
      }
    }
  }

  if (panelLines && panelLines.addEventListener) {
    panelLines.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-pick-line],[data-open-line]") : null;
      if (!btn || !activeId || btn.disabled) return;
      if (btn.getAttribute("data-pick-line")) {
        panelLine = btn.getAttribute("data-pick-line");
        openStation(activeId, true);
        return;
      }
      const lineId = btn.getAttribute("data-open-line");
      buyInLine(activeId, lineId);
    });
  }
  if (panelServices && panelServices.addEventListener) {
    panelServices.addEventListener("click", (e) => {
      const btn = e.target && e.target.closest ? e.target.closest("[data-service]") : null;
      if (!btn || !activeId || btn.disabled) return;
      const res = engine.installService(state, activeId, btn.getAttribute("data-service"));
      if (!res.ok) {
        toast(res.reason === "money" ? "Dinheiro insuficiente" : res.reason === "installed" ? "Já está instalado" : "Não podes instalar aqui");
        return;
      }
      toast(engine.SERVICES[res.kind].name + " em " + res.station + " · -" + engine.fmt(res.cost));
      playTone("upgrade");
      const s = stationsById[activeId];
      if (s) floatNumber([s.lat, s.lon], "-" + engine.fmt(res.cost), "cost");
      save(true);
      openRefresh();
      renderMenuIfOpen();
    });
  }

  function buyInLine(id, lineId) {
    const s = stationsById[id];
    if (!s) return;
    const res = engine.buy(state, id, lineId);
    if (!res.ok) {
      toast(res.reason === "money" ? "Dinheiro insuficiente" : res.reason === "owned" ? "Já tens esta estação nessa linha" : "Ainda não podes abrir aqui");
      return;
    }
    panelLine = res.lineId || lineId;
    finishBuy(res);
  }
  function finishBuy(res) {
    const s = stationsById[res.to];
    redrawEdges();
    updateLineHighlights();
    floatNumber([s.lat, s.lon], "-" + engine.fmt(res.cost), "cost");
    floatNumber([s.lat, s.lon - 0.0012], "+" + res.gain + " €/s", "gain");
    const linePart = res.lineId ? " · Linha " + engine.lineLetter(res.lineId) : "";
    const kindPart = res.kind === "hub" ? " (hub −50%)" : res.kind === "start" ? " (início de linha)" : "";
    toast("Compraste " + res.station + " · +" + res.gain + " €/s" + linePart + kindPart + linesText(res.completedLines) + goalsText(res.goals), 3600);
    playTone("buy");
    save(true);
    openStation(res.to, true);
    renderMenuIfOpen();
    renderSide();
  }

  function renderMenuIfOpen() {
    if (menuEl && menuEl.style.display === "block") renderMenu();
  }

  function closeMenu() {
    if (menuEl) menuEl.style.display = "none";
    reformArmed = false;
  }

  function bindMenu(id, handler) {
    const el = document.getElementById(id);
    if (el) el.onclick = handler;
  }

  function exportSaveFile() {
    try {
      const blob = new Blob([engine.exportSave(state)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "metro-porto-tycoon-save.json";
      document.body.appendChild(a);
      a.click();
      if (typeof a.remove === "function") a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Save exportado");
    } catch {
      toast("Não foi possível exportar o save");
    }
  }

  function renderMenu() {
    if (!menuBody) return;
    const s = engine.stats(state);
    const list = engine.goals(state);
    const r = engine.reformInfo(state);
    const goalHtml = list.map((g) => {
      const pct = g.target ? Math.round((g.progress / g.target) * 100) : 0;
      return '<div class="goal' + (g.claimed ? " done" : "") + '"><div class="goal-top"><span>' + (g.claimed ? "✓ " : "") + g.title +
        '</span><span class="goal-meta">' + g.progress + "/" + g.target + " · +" + engine.fmt(g.reward) + "</span></div>" +
        '<span class="goal-bar"><i style="width:' + Math.min(100, pct) + '%"></i></span></div>';
    }).join("");
    const bonusHtml = s.bonuses.length
      ? s.bonuses.map((b) => "<li>" + esc(b) + "</li>").join("")
      : '<li class="none">Sem bónus ativos.</li>';
    const reformText = r.canReform
      ? "Podes reformar a rede agora. Ficas com +" + r.percentNext + "% de rendimento para sempre (agora tens +" + r.percentNow + "%)."
      : "Para reformar precisas de " + engine.fmt(r.threshold) + " ganhos no total (tens " + engine.fmt(s.totalEarned) + ").";
    const themeName = visuals ? visuals.themeLabel(theme) : (state.dark ? "Escuro" : "Claro");

    menuBody.innerHTML =
      '<div class="stats">' +
        "<div><span>Total ganho</span><strong>" + engine.fmt(s.totalEarned) + "</strong></div>" +
        "<div><span>Estações</span><strong>" + s.stations + "/" + s.totalStations + "</strong></div>" +
        "<div><span>Rendimento</span><strong>+" + s.income + " €/s</strong></div>" +
        "<div><span>Linhas abertas</span><strong>" + s.linesOpened + "/" + networkData.lines.length + "</strong></div>" +
        "<div><span>Comboios</span><strong>" + s.fleet + "</strong></div>" +
        "<div><span>Reputação</span><strong>" + Math.round(s.reputation) + "/100</strong></div>" +
      "</div>" +
      '<h3>Bónus ativos</h3><ul class="bonuses">' + bonusHtml + "</ul>" +
      "<h3>Metas</h3>" + goalHtml +
      '<h3>Mapa</h3><div class="menu-actions">' +
        '<button id="toggleDark" class="ghost">Tema: ' + themeName + "</button>" +
        '<button id="centerNetwork" class="ghost">Centrar na rede</button>' +
        '<button id="exportSave" class="ghost">Exportar save</button>' +
        '<button id="importSave" class="ghost">Importar save</button>' +
      "</div>" +
      "<h3>Reforma da rede</h3>" +
      '<p class="small">A reforma começa de novo com Trindade e Lapa e €500. Perdes estações, comboios, serviços, melhorias, dinheiro e metas. ' +
      "Em troca ficas com +15% de rendimento para sempre, e podes reformar outra vez mais tarde. " + reformText + "</p>" +
      '<button id="reformBtn" class="ghost danger' + (reformArmed ? " armed" : "") + '"' + (r.canReform ? "" : " disabled") + ">" +
      (reformArmed ? "Confirmar reforma" : "Reforma da rede") + "</button>";

    bindMenu("toggleDark", () => {
      if (visuals) theme = visuals.nextTheme(theme);
      else theme = state.dark ? "auto" : "dark";
      state.dark = isNight();
      writeStorage(THEME_KEY, theme);
      applyTheme();
      renderMenu();
      save(true);
    });
    bindMenu("centerNetwork", () => {
      closeMenu();
      centerOnNetwork();
    });
    bindMenu("exportSave", exportSaveFile);
    bindMenu("importSave", () => {
      if (!importFile) return;
      importFile.value = "";
      if (typeof importFile.click === "function") importFile.click();
    });
    bindMenu("reformBtn", () => {
      if (!engine.reformInfo(state).canReform) return;
      if (!reformArmed) {
        reformArmed = true;
        renderMenu();
        return;
      }
      const res = engine.reform(state, Date.now());
      if (!res.ok) return;
      state = res.state;
      reformArmed = false;
      removeLostFound();
      applyTheme();
      redrawEdges();
      spawnTrains();
      updateLineHighlights();
      closeMenu();
      closePanel();
      renderSide();
      updateMinimap();
      toast("Reforma feita! +15% de rendimento para sempre");
      playTone("reward");
      save(true);
    });
  }

  if (importFile) {
    importFile.onchange = async () => {
      const file = importFile.files && importFile.files[0];
      if (!file) return;
      try {
        const text = await file.text();
        const next = engine.parseImport(text, Date.now());
        state = next;
        activeId = null;
        panelLine = null;
        panel.style.display = "none";
        removeLostFound();
        applyTheme();
        redrawEdges();
        spawnTrains();
        updateLineHighlights();
        renderSide();
        updateMinimap();
        save(true);
        renderMenuIfOpen();
        toast("Save importado");
      } catch {
        toast("Save inválido");
      }
      importFile.value = "";
    };
  }

  function centerOnNetwork() {
    const pts = Object.keys(state.owned)
      .map((id) => stationsById[id])
      .filter(Boolean)
      .map((s) => [s.lat, s.lon]);
    if (!pts.length) return;
    if (pts.length === 1) focusStation({ lat: pts[0][0], lon: pts[0][1] }, 15);
    else flyBounds(L.latLngBounds(pts), 15);
  }

  actionBtn.onclick = () => {
    if (!activeId) return;
    const mode = actionBtn.dataset.mode;
    if (!mode) {
      toast("Dinheiro insuficiente");
      return;
    }

    if (mode === "buy") {
      const res = engine.buy(state, activeId, panelLine || undefined);
      if (!res.ok) {
        toast(res.reason === "money" ? "Dinheiro insuficiente" : "Ainda não podes comprar");
        return;
      }
      finishBuy(res);
      return;
    }

    if (mode === "upgrade") {
      const res = engine.upgrade(state, activeId);
      if (!res.ok) {
        toast("Dinheiro insuficiente");
        return;
      }
      const st = stationsById[activeId];
      if (st) {
        floatNumber([st.lat, st.lon], "-" + engine.fmt(res.cost), "cost");
        floatNumber([st.lat, st.lon - 0.0012], "+" + res.gain + " €/s", "gain");
      }
      toast(st.name + " → nível " + res.level + " · +" + res.gain + " €/s" + goalsText(res.goals));
      playTone("upgrade");
      save(true);
      openStation(activeId, true);
      renderMenuIfOpen();
      renderSide();
    }
  };

  document.getElementById("closePanel").onclick = closePanel;
  document.getElementById("zoomIn").onclick = () => map.zoomIn();
  document.getElementById("zoomOut").onclick = () => map.zoomOut();
  const centerMapBtn = document.getElementById("centerMap");
  if (centerMapBtn) {
    centerMapBtn.onclick = () => {
      if (activeId && panel.style.display === "block") {
        const s = stationsById[activeId];
        if (s) focusStation(s, 15);
      } else {
        centerOnNetwork();
      }
    };
  }
  const centerStationBtn = document.getElementById("centerStation");
  if (centerStationBtn) {
    centerStationBtn.onclick = () => {
      const s = activeId ? stationsById[activeId] : null;
      if (s) focusStation(s, 15);
    };
  }

  const menuBtn = document.getElementById("menuBtn");
  if (menuBtn) {
    menuBtn.onclick = () => {
      if (menuEl && menuEl.style.display === "block") {
        closeMenu();
        return;
      }
      closePanel();
      renderMenu();
      if (menuEl) {
        menuEl.style.display = "block";
        if (typeof menuEl.focus === "function") menuEl.focus();
      }
    };
  }
  const closeMenuBtn = document.getElementById("closeMenu");
  if (closeMenuBtn) closeMenuBtn.onclick = closeMenu;

  if (typeof document.addEventListener === "function") {
    document.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName;
      const typing = tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA";
      if (e.key === "Escape") {
        if (menuEl && menuEl.style.display === "block") closeMenu();
        else if (panel.style.display === "block") closePanel();
        return;
      }
      if (typing) return;
      if (e.key === "m" || e.key === "M") { toggleSound(); return; }
      if (e.key === "f" || e.key === "F") { toggleFullscreen(); return; }
      if (e.key === " " && typeof e.preventDefault === "function") {
        e.preventDefault();
        speedMult = speedMult === 0 ? 1 : 0;
        applySpeed();
        toast(speedMult === 0 ? "Jogo em pausa" : "Jogo a andar");
      }
    });
  }
  if (typeof window.addEventListener === "function") {
    window.addEventListener("pagehide", () => {
      state.lastSeen = Date.now();
      writeStorage(SAVE_KEY, JSON.stringify(state));
    });
  }

  networkData.stations.forEach((s) => {
    const m = L.circleMarker([s.lat, s.lon], styleOf(s)).addTo(map);
    if (hasRich) {
      m.on("mouseover", () => { showStationTip(s); });
      m.on("mouseout", () => hideTip());
    } else {
      m.bindTooltip(s.name, { permanent: false, direction: "top", offset: [0, -6], className: "station-label" });
    }
    m.on("click", () => openStation(s.id));
    markers[s.id] = m;
  });

  if (hasRich) {
    initRichStations();
    applyLod();
    applyLineFocus();
  }
  applyTheme();
  applySpeedUi();
  applySoundUi();
  initMinimap();

  map.on("zoomend", () => {
    if (hasRich) {
      applyLod();
      redrawEdges();
      spawnTrains();
      applyLineFocus();
      updateMinimap();
      return;
    }
    const show = map.getZoom() >= 13.5;
    Object.values(markers).forEach((m) => {
      if (show) { if (!m.isTooltipOpen()) m.openTooltip(); }
      else if (m.isTooltipOpen()) m.closeTooltip();
    });
  });
  map.on("moveend", () => { updateMinimap(); });

  let tickCount = 0;
  setInterval(() => {
    const now = Date.now();
    const started = engine.maybeStartEvent(state, now, Math.random);
    const res = engine.tick(state, speedMult, now);
    if (started) {
      toast("Evento: " + started.icon + " " + started.name + " · " + started.desc, 4200);
      playTone(started.mult < 1 ? "alert" : "reward");
    }
    renderMoney();
    if (activeId && panel.style.display === "block") openStation(activeId, true);
    renderMenuIfOpen();
    updateTrend();
    applyTheme();
    updateGoalChip();
    renderEventBanner();
    if (hasRich) refreshCapsules();
    updateLostFound(now);
    if (tickCount % 3 === 0) updateMinimap();
    tickCount += 1;
    if (!sideHover && tickCount % 2 === 0) renderSide();
    if (tickCount % 5 === 0) save(false);
    if (res.goals.length) {
      toast("Meta concluída: " + res.goals.map((g) => g.title + " +" + engine.fmt(g.reward)).join(" · "));
      playTone("reward");
      save(false);
    }
  }, 1000);

  const bootGoals = engine.checkGoals(state);
  renderMoney();
  updateTrend();
  refreshMarkers();
  spawnTrains();
  updateLineHighlights();
  updateGoalChip();
  renderEventBanner();
  applyTheme();
  renderSide();
  updateMinimap();
  requestAnimationFrame(animateTrains);
  save(false);

  const tr = stationsById["M5726"], la = stationsById["M5713"];
  if (tr && la) {
    map.fitBounds(L.latLngBounds([[tr.lat, tr.lon], [la.lat, la.lon]]), { padding: [60, 60], maxZoom: 15 });
  }

  const hint = hasRich
    ? "Clica numa estação para comprar ou melhorar · abre a aba Frota para pôr comboios a circular"
    : "Laranja = comprar · Verde = tua (melhora para mais €/s)";
  let bootMsg = offlineMessage;
  if (bootGoals.length) bootMsg = (bootMsg ? bootMsg + " · " : "") + "Meta concluída: " + bootGoals.map((g) => g.title + " +" + engine.fmt(g.reward)).join(" · ");
  if (bootMsg) {
    toast(bootMsg, 5000);
    setTimeout(() => toast(hint), 5400);
  } else {
    setTimeout(() => toast(hint), 500);
  }
})();
