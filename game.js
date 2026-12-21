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

  const engine = window.MetroEngine.createEngine(networkData);
  const stationsById = engine.stationsById;
  const lineColors = Object.fromEntries(networkData.lines.map((l) => [l.id, l.color]));
  // On touch screens, draw bigger dots so a finger can hit a station more easily.
  const touchPad = window.matchMedia && window.matchMedia("(pointer: coarse)").matches ? 5 : 0;

  const SAVE_KEY = "mptPlayV6";
  const OLD_SAVE_KEY = "mptPlayV5";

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

  // Completed lines get a brighter trace so the bonus stands out on the map.
  const lineHighlightLayers = [];
  function updateLineHighlights() {
    lineHighlightLayers.forEach((layer) => map.removeLayer(layer));
    lineHighlightLayers.length = 0;
    engine.completedLines(state).forEach((l) => {
      const c = routeCoords(l);
      if (c.length < 2) return;
      lineHighlightLayers.push(L.polyline(c, { pane: "bg", color: "#fff", weight: 9, opacity: 0.65, interactive: false }).addTo(map));
      lineHighlightLayers.push(L.polyline(c, { pane: "bg", color: l.color, weight: 6, opacity: 0.75, interactive: false }).addTo(map));
    });
  }

  const ownedEdgeLayers = new Map();
  function drawEdge(id1, id2) {
    const key = engine.edgeKey(id1, id2);
    if (ownedEdgeLayers.has(key)) return;
    const a = stationsById[id1], b = stationsById[id2];
    if (!a || !b) return;
    const layer = L.polyline([[a.lat, a.lon], [b.lat, b.lon]], {
      pane: "owned", color: "#16a34a", weight: 5, opacity: 1, interactive: false,
    }).addTo(map);
    ownedEdgeLayers.set(key, layer);
  }
  function redrawEdges() {
    ownedEdgeLayers.forEach((layer) => map.removeLayer(layer));
    ownedEdgeLayers.clear();
    state.edges.forEach((k) => {
      const [a, b] = k.split("|");
      drawEdge(a, b);
    });
  }
  redrawEdges();

  const trains = [];
  function spawnTrains() {
    trains.forEach((t) => map.removeLayer(t.marker));
    trains.length = 0;
    networkData.lines.forEach((line) => {
      const ids = (line.stops || []).map((s) => s.id).filter((id) => state.owned[id]);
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
    if (state.owned[s.id]) {
      const lv = state.owned[s.id];
      return { radius: 5 + Math.min(lv, 5) + touchPad, color: "#fff", weight: 2.5, fillColor: "#16a34a", fillOpacity: 1 };
    }
    if (engine.canReach(s.id, state)) {
      return { radius: 7 + touchPad, color: "#fff", weight: 2.5, fillColor: "#d97706", fillOpacity: 1 };
    }
    return { radius: 4 + touchPad, color: "#fff", weight: 2, fillColor: lineColors[(s.routes || [])[0]] || "#94a3b8", fillOpacity: 0.95 };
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
  const saveHintEl = document.getElementById("saveHint");
  const menuEl = document.getElementById("menu");
  const menuBody = document.getElementById("menuBody");
  const importFile = document.getElementById("importFile");
  let activeId = null;
  let reformArmed = false;
  let lastFocused = null;

  function toast(msg, ms) {
    const el = document.getElementById("toast");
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
    moneyEl.textContent = engine.fmt(state.money);
    incomeEl.textContent = "+" + engine.totalIncome(state) + " €/s";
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
    spawnTrains();
  }

  function applyDark() {
    if (document.body && document.body.classList) {
      document.body.classList.toggle("dark", !!state.dark);
    }
  }

  function closePanel() {
    const wasOpen = panel.style.display === "block";
    activeId = null;
    panel.style.display = "none";
    if (wasOpen && lastFocused && typeof lastFocused.focus === "function") {
      try { lastFocused.focus(); } catch { /* ignore */ }
    }
  }

  function openStation(id) {
    const s = stationsById[id];
    if (!s) return;
    const wasHidden = panel.style.display !== "block";
    activeId = id;
    if (wasHidden && typeof document.activeElement === "object") lastFocused = document.activeElement;
    panel.style.display = "block";
    if (wasHidden && typeof panel.focus === "function") panel.focus();
    panelTitle.textContent = s.name;

    const b = engine.stationBreakdown(id, state);

    if (state.owned[id]) {
      const lv = state.owned[id];
      const next = engine.yieldAt(id, lv + 1, state);
      const cost = engine.upgradeCost(id, lv);
      const lines = ["Nível " + lv + " · +" + b.total + " €/s", "Base: " + b.baseText];
      if (b.notes.length) lines.push("Bónus: " + b.notes.join(" · "));
      lines.push("Melhorar → nível " + (lv + 1) + " (+" + next + " €/s)");
      panelInfo.textContent = lines.join("\n");
      actionBtn.textContent = "Melhorar · " + engine.fmt(cost);
      actionBtn.className = "action upgrade";
      actionBtn.disabled = state.money < cost;
      actionBtn.dataset.mode = "upgrade";
      actionBtn.dataset.cost = String(cost);
      delete actionBtn.dataset.from;
    } else {
      const from = engine.canReach(id, state);
      const lines = ["Base: " + b.baseText];
      if (b.notes.length) lines.push("Especial: " + b.notes.join(" · "));
      if (from) {
        const cost = engine.buyCost(from, id);
        const prev = engine.previewBuy(state, id);
        lines.unshift("Estação disponível. Compra para ligar à tua rede.");
        lines.push("Comprar rende +" + prev.gain + " €/s.");
        panelInfo.textContent = lines.join("\n");
        actionBtn.textContent = "Comprar · " + engine.fmt(cost);
        actionBtn.className = "action";
        actionBtn.disabled = state.money < cost;
        actionBtn.dataset.mode = "buy";
        actionBtn.dataset.cost = String(cost);
        actionBtn.dataset.from = from;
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
    const goalHtml = list.map((g) =>
      '<div class="goal' + (g.claimed ? " done" : "") + '"><span>' + (g.claimed ? "✓ " : "") + g.title +
      '</span><span class="goal-meta">' + g.progress + "/" + g.target + " · +" + engine.fmt(g.reward) + "</span></div>"
    ).join("");
    const bonusHtml = s.bonuses.length
      ? s.bonuses.map((b) => "<li>" + b + "</li>").join("")
      : "<li>Sem bónus ativos.</li>";
    const reformText = r.canReform
      ? "Podes reformar a rede agora. Ficas com +" + r.percentNext + "% de rendimento para sempre (agora tens +" + r.percentNow + "%)."
      : "Para reformar precisas de " + engine.fmt(r.threshold) + " ganhos no total (tens " + engine.fmt(s.totalEarned) + ").";

    menuBody.innerHTML =
      '<div class="stats">' +
        "<div><span>Total ganho</span><strong>" + engine.fmt(s.totalEarned) + "</strong></div>" +
        "<div><span>Estações</span><strong>" + s.stations + "/" + s.totalStations + "</strong></div>" +
        "<div><span>Rendimento</span><strong>+" + s.income + " €/s</strong></div>" +
      "</div>" +
      '<h3>Bónus ativos</h3><ul class="bonuses">' + bonusHtml + "</ul>" +
      "<h3>Metas</h3>" + goalHtml +
      '<h3>Mapa</h3><div class="menu-actions">' +
        '<button id="toggleDark" class="ghost">' + (state.dark ? "Mapa claro" : "Mapa escuro") + "</button>" +
        '<button id="centerNetwork" class="ghost">Centrar na rede</button>' +
        '<button id="exportSave" class="ghost">Exportar save</button>' +
        '<button id="importSave" class="ghost">Importar save</button>' +
      "</div>" +
      "<h3>Reforma da rede</h3>" +
      '<p class="small">A reforma começa de novo com Trindade e Lapa e €500. Perdes estações, melhorias, dinheiro e metas. ' +
      "Em troca ficas com +15% de rendimento para sempre, e podes reformar outra vez mais tarde. " + reformText + "</p>" +
      '<button id="reformBtn" class="ghost danger"' + (r.canReform ? "" : " disabled") + ">" +
      (reformArmed ? "Confirmar reforma" : "Reforma da rede") + "</button>";

    bindMenu("toggleDark", () => {
      state.dark = !state.dark;
      applyDark();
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
      applyDark();
      redrawEdges();
      spawnTrains();
      updateLineHighlights();
      closeMenu();
      closePanel();
      toast("Reforma feita! +15% de rendimento para sempre");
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
        panel.style.display = "none";
        applyDark();
        redrawEdges();
        spawnTrains();
        updateLineHighlights();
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
    if (pts.length === 1) map.setView(pts[0], 15);
    else map.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 15 });
  }

  actionBtn.onclick = () => {
    if (!activeId) return;
    const mode = actionBtn.dataset.mode;
    if (!mode) {
      toast("Dinheiro insuficiente");
      return;
    }

    if (mode === "buy") {
      const res = engine.buy(state, activeId);
      if (!res.ok) {
        toast(res.reason === "money" ? "Dinheiro insuficiente" : "Ainda não podes comprar");
        return;
      }
      drawEdge(res.from, activeId);
      updateLineHighlights();
      toast("Compraste " + res.station + " · +" + res.gain + " €/s" + linesText(res.completedLines) + goalsText(res.goals));
      save(true);
      openStation(activeId);
      renderMenuIfOpen();
      return;
    }

    if (mode === "upgrade") {
      const res = engine.upgrade(state, activeId);
      if (!res.ok) {
        toast("Dinheiro insuficiente");
        return;
      }
      toast(stationsById[activeId].name + " → nível " + res.level + " · +" + res.gain + " €/s" + goalsText(res.goals));
      save(true);
      openStation(activeId);
      renderMenuIfOpen();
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
        if (s) map.setView([s.lat, s.lon], Math.max(map.getZoom(), 15));
      } else {
        centerOnNetwork();
      }
    };
  }
  const centerStationBtn = document.getElementById("centerStation");
  if (centerStationBtn) {
    centerStationBtn.onclick = () => {
      const s = activeId ? stationsById[activeId] : null;
      if (s) map.setView([s.lat, s.lon], Math.max(map.getZoom(), 15));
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
      if (e.key !== "Escape") return;
      if (menuEl && menuEl.style.display === "block") closeMenu();
      else if (panel.style.display === "block") closePanel();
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

  let tickCount = 0;
  setInterval(() => {
    const res = engine.tick(state);
    renderMoney();
    if (activeId && panel.style.display === "block") openStation(activeId);
    renderMenuIfOpen();
    tickCount += 1;
    if (tickCount % 5 === 0) save(false);
    if (res.goals.length) toast("Meta concluída: " + res.goals.map((g) => g.title + " +" + engine.fmt(g.reward)).join(" · "));
  }, 1000);

  const bootGoals = engine.checkGoals(state);
  renderMoney();
  refreshMarkers();
  spawnTrains();
  updateLineHighlights();
  applyDark();
  requestAnimationFrame(animateTrains);
  save(false);

  const tr = stationsById["M5726"], la = stationsById["M5713"];
  if (tr && la) {
    map.fitBounds(L.latLngBounds([[tr.lat, tr.lon], [la.lat, la.lon]]), { padding: [60, 60], maxZoom: 15 });
  }

  const hint = "Laranja = comprar · Verde = tua (melhora para mais €/s)";
  let bootMsg = offlineMessage;
  if (bootGoals.length) bootMsg = (bootMsg ? bootMsg + " · " : "") + "Meta concluída: " + bootGoals.map((g) => g.title + " +" + engine.fmt(g.reward)).join(" · ");
  if (bootMsg) {
    toast(bootMsg, 5000);
    setTimeout(() => toast(hint), 5400);
  } else {
    setTimeout(() => toast(hint), 500);
  }
})();
