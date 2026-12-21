/**
 * Metro Porto Tycoon — regras puras do jogo (economia, compras por linha, frota, serviços, eventos, save).
 * Não usa o DOM nem o Leaflet. Funciona no browser (window.MetroEngine) e em Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MetroEngine = api;
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : (typeof module === "object" && module.exports ? null : globalThis)), function () {
  "use strict";

  const SAVE_VERSION = 7;
  const START_ID = "M5726";
  const FREE_ID = "M5713";
  const LINE_BONUS = 0.25;
  const PRESTIGE_STEP = 0.15;
  const PRESTIGE_BASE = 50000;
  const OFFLINE_CAP_MS = 2 * 60 * 60 * 1000;
  const OFFLINE_MIN_MS = 60 * 1000;
  const OFFLINE_RATE = 0.5;
  const AIRPORT_ID = "M5782";
  const AIRPORT_BONUS = 0.25;
  // Hubs partilhados: abrir a estação noutra linha custa metade e dá +10% por linha extra.
  const HUB_DISCOUNT = 0.5;
  const HUB_LINE_BONUS = 0.1;
  const REPUTATION_BASE = 60;
  const REPUTATION_FACTOR = 0.001;
  const LOAN_INTEREST = 0.2;
  const TRAIN_MAX_LEVEL = 5;

  // Estações icónicas: multiplicador no rendimento da própria estação.
  const SPECIALS = {
    M5726: { mult: 1.25, text: "Trindade: interface central (×1,25)" },
    M5703: { mult: 1.25, text: "Campanhã: interface ferroviária (×1,25)" },
    M5778: { mult: 1.5, text: "São Bento: estação histórica (×1,5)" },
  };

  const TRAIN_MODELS = {
    eurotram: { key: "eurotram", name: "Eurotram", cars: 2, cost: 600, capacity: 120, speed: 1, maintenance: 2, wear: 0.6, desc: "Urbano, ágil e económico" },
    flexity: { key: "flexity", name: "Flexity Swift", cars: 2, cost: 1400, capacity: 180, speed: 1.25, maintenance: 4.5, wear: 0.8, desc: "Mais rápido e espaçoso" },
    tramtrain: { key: "tramtrain", name: "Tram-Train", cars: 3, cost: 3200, capacity: 240, speed: 1.6, maintenance: 9, wear: 1, desc: "Alta velocidade para as periferias" },
    crrc: { key: "crrc", name: "CRRC CT", cars: 3, cost: 6500, capacity: 320, speed: 1.4, maintenance: 14, wear: 0.9, desc: "Máxima capacidade e conforto" },
  };

  const SERVICES = {
    andante: { key: "andante", name: "Máquinas Andante", cost: 320, income: 3, tariff: 0.05, capacity: 0, desc: "Receita passiva e bónus na tarifa" },
    shops: { key: "shops", name: "Lojas & Quiosques", cost: 900, income: 12, tariff: 0, capacity: 0, desc: "Receita passiva elevada" },
    security: { key: "security", name: "Segurança & Limpeza", cost: 480, income: 0, tariff: 0.08, capacity: 0, desc: "Bónus na tarifa" },
    lifts: { key: "lifts", name: "Elevadores & Acessos", cost: 520, income: 0, tariff: 0, capacity: 0.25, desc: "Mais capacidade de passageiros" },
    wifi: { key: "wifi", name: "Wi-Fi & Painéis LED", cost: 760, income: 5, tariff: 0.05, capacity: 0.15, desc: "Receita passiva, mais capacidade e tarifa" },
  };

  const GLOBAL_UPGRADES = {
    tariff: { key: "tariff", name: "Bónus de tarifa", desc: "+6% de rendimento por nível", max: 10, base: 400, growth: 1.6, text: (lv) => "+" + Math.round(lv * 6) + "% de rendimento" },
    speed: { key: "speed", name: "Velocidade comercial", desc: "+5% de velocidade dos comboios por nível", max: 10, base: 500, growth: 1.6, text: (lv) => "+" + lv * 5 + "% de velocidade" },
    wear: { key: "wear", name: "Manutenção preventiva", desc: "-8% de desgaste dos comboios por nível", max: 8, base: 450, growth: 1.6, text: (lv) => "-" + lv * 8 + "% de desgaste" },
  };

  const FARE_MODES = {
    none: { key: "none", name: "Sem controlo", desc: "Receita ×1,00 · reputação estável", revenue: 1, rep: 60 },
    random: { key: "random", name: "Controlo aleatório", desc: "Receita ×1,05 · reputação média", revenue: 1.05, rep: 52 },
    full: { key: "full", name: "Controlo total", desc: "Receita ×1,10 · reputação baixa", revenue: 1.1, rep: 42 },
  };

  const EVENTS = [
    { id: "jogo", name: "Jogo no Estádio do Dragão", desc: "+35% de procura", mult: 1.35, ms: 60000, icon: "⚽" },
    { id: "baixa", name: "Festival na Baixa", desc: "+30% de procura", mult: 1.3, ms: 50000, icon: "🎉" },
    { id: "chuva", name: "Chuva forte", desc: "+20% de procura", mult: 1.2, ms: 45000, icon: "🌧" },
    { id: "feriado", name: "Feriado municipal", desc: "+15% de procura", mult: 1.15, ms: 70000, icon: "🎈" },
    { id: "greve", name: "Greve parcial", desc: "-25% de procura", mult: 0.75, ms: 40000, icon: "⚠" },
    { id: "avaria", name: "Avaria na sinalização", desc: "-15% de procura", mult: 0.85, ms: 35000, icon: "🛠" },
  ];

  function fmtMult(v) {
    return "×" + (Math.round(v * 100) / 100).toString().replace(".", ",");
  }

  function fmt(n) {
    return "€" + Math.floor(Number(n) || 0).toLocaleString("pt-PT");
  }

  function hashString(str) {
    let h = 2166136261;
    const s = String(str);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function createEngine(networkData) {
    const stations = (networkData && networkData.stations) || [];
    const lines = (networkData && networkData.lines) || [];
    const stationsById = Object.fromEntries(stations.map((s) => [s.id, s]));
    const linesById = Object.fromEntries(lines.map((l) => [l.id, l]));

    function edgeKey(id1, id2) {
      return id1 < id2 ? id1 + "|" + id2 : id2 + "|" + id1;
    }

    const neighbors = {};
    const neighborLines = {};
    stations.forEach((s) => { neighbors[s.id] = new Set(); });

    function link(a, b, lineId) {
      if (!neighbors[a] || !neighbors[b]) return;
      neighbors[a].add(b);
      neighbors[b].add(a);
      const key = edgeKey(a, b);
      if (!neighborLines[key]) neighborLines[key] = new Set();
      neighborLines[key].add(lineId);
    }

    lines.forEach((line) => {
      const stops = (line.stops || []).filter((st) => stationsById[st.id]);
      for (let i = 0; i < stops.length - 1; i++) {
        link(stops[i].id, stops[i + 1].id, line.id);
      }
    });

    function lineLetter(lineId) {
      return String(lineId).replace(/^M/, "");
    }

    function lineIdsOf(line) {
      return (line.stops || []).filter((st) => stationsById[st.id]).map((st) => st.id);
    }

    function lineHas(line, id) {
      return (line.stops || []).some((st) => st.id === id);
    }

    function distKm(a, b) {
      const R = 6371;
      const dLat = ((b.lat - a.lat) * Math.PI) / 180;
      const dLon = ((b.lon - a.lon) * Math.PI) / 180;
      const lat1 = (a.lat * Math.PI) / 180, lat2 = (b.lat * Math.PI) / 180;
      const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
      return R * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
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

    function baseYieldText(id) {
      const s = stationsById[id];
      const n = s ? (s.routes || []).length : 1;
      return n + (n === 1 ? " linha" : " linhas") + " = base " + baseYield(id);
    }

    function upgradeCost(id, level) {
      const base = baseYield(id) * 40;
      return Math.round(base * Math.pow(1.55, level));
    }

    // ---------- Propriedade por linha ----------
    // state.owned[estação] = nível da estação (partilhado por todas as linhas).
    // state.lines[linha][estação] = 1 quando a estação está aberta nessa linha.
    function lineOwns(state, lineId, id) {
      return !!(state && state.lines && state.lines[lineId] && state.lines[lineId][id]);
    }

    function linesOwnedAt(state, id) {
      let n = 0;
      for (const l of lines) if (lineOwns(state, l.id, id)) n += 1;
      return n;
    }

    function linesOpened(state) {
      let n = 0;
      for (const l of lines) {
        if (state && state.lines && state.lines[l.id] && Object.keys(state.lines[l.id]).length > 0) n += 1;
      }
      return n;
    }

    function ownedCount(state) {
      return Object.keys((state && state.owned) || {}).length;
    }

    function upgradeCount(state) {
      return Object.values((state && state.owned) || {}).reduce((sum, lv) => sum + Math.max(0, lv - 1), 0);
    }

    function fleetCount(state) {
      return Array.isArray(state && state.fleet) ? state.fleet.length : 0;
    }

    function completedLines(state) {
      return lines.filter((l) => {
        const ids = lineIdsOf(l);
        return ids.length > 0 && ids.every((id) => lineOwns(state, l.id, id));
      });
    }

    function nearestOwnedRef(state, toId) {
      const owned = (state && state.owned) || {};
      let best = null;
      for (const x of [...(neighbors[toId] || [])].sort()) {
        if (!owned[x]) continue;
        const c = buyCost(x, toId);
        if (!best || c < best.cost) best = { from: x, cost: c };
      }
      if (best) return best;
      for (const x of Object.keys(owned).sort()) {
        if (x === toId || !stationsById[x]) continue;
        const c = buyCost(x, toId);
        if (!best || c < best.cost) best = { from: x, cost: c };
      }
      return best;
    }

    // O que é preciso para abrir a estação `toId` na linha `lineId`.
    function openInfo(state, toId, lineId) {
      const line = linesById[lineId];
      if (!line || !lineHas(line, toId)) return { status: "locked", lineId, cost: 0, kind: null, from: null, discount: 0 };
      if (lineOwns(state, lineId, toId)) return { status: "owned", lineId, cost: 0, kind: null, from: null, discount: 0 };
      const ids = lineIdsOf(line);
      const i = ids.indexOf(toId);
      const adj = [ids[i - 1], ids[i + 1]].filter(Boolean);
      const ownedAdj = adj.filter((x) => lineOwns(state, lineId, x));
      if (ownedAdj.length) {
        let best = null;
        for (const x of ownedAdj.sort()) {
          const c = buyCost(x, toId);
          if (!best || c < best.cost) best = { from: x, cost: c };
        }
        return { status: "open", kind: "next", lineId, from: best.from, cost: best.cost, discount: 0 };
      }
      // Hub partilhado: a estação já existe noutra linha. Expansão de plataforma com desconto.
      if (state && state.owned && state.owned[toId]) {
        const ref = nearestOwnedRef(state, toId);
        if (!ref) return { status: "locked", lineId, cost: 0, kind: null, from: null, discount: 0 };
        return { status: "open", kind: "hub", lineId, from: ref.from, cost: Math.max(40, Math.round(ref.cost * HUB_DISCOUNT)), discount: HUB_DISCOUNT };
      }
      // Linha ainda sem estações: pode começar por um dos extremos da linha.
      const lineCount = ids.filter((x) => lineOwns(state, lineId, x)).length;
      if (lineCount === 0 && (i === 0 || i === ids.length - 1)) {
        const ref = nearestOwnedRef(state, toId);
        if (!ref) return { status: "locked", lineId, cost: 0, kind: null, from: null, discount: 0 };
        return { status: "open", kind: "start", lineId, from: ref.from, cost: ref.cost, discount: 0 };
      }
      return { status: "locked", lineId, cost: 0, kind: null, from: null, discount: 0 };
    }

    // Melhor forma de comprar a estação: numa linha indicada ou na mais barata.
    function bestOpen(state, toId, lineId) {
      if (!stationsById[toId]) return { status: "unknown", lineId: null, cost: 0, kind: null, from: null, discount: 0 };
      if (lineId) return openInfo(state, toId, lineId);
      let best = null, firstOwned = null, firstLine = null;
      for (const l of lines) {
        if (!lineHas(l, toId)) continue;
        const info = openInfo(state, toId, l.id);
        if (!firstLine) firstLine = info;
        if (info.status === "open") {
          if (!best || info.cost < best.cost) best = info;
        } else if (info.status === "owned" && !firstOwned) {
          firstOwned = info;
        }
      }
      return best || firstOwned || firstLine || { status: "locked", lineId: null, cost: 0, kind: null, from: null, discount: 0 };
    }

    function canReach(id, state, lineId) {
      const info = bestOpen(state, id, lineId);
      return info.status === "open" ? info.from : null;
    }

    // ---------- Rendimento ----------
    function trainCapacity(train) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 0;
      return Math.round(model.capacity * (1 + 0.15 * ((train.level || 1) - 1)));
    }

    function trainCars(train) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 2;
      return Math.max(model.cars || 2, (train.level || 1) >= 3 ? 3 : 2);
    }

    function trainSpeed(train, state) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 1;
      const speedLv = Number(state && state.upgrades && state.upgrades.speed) || 0;
      return model.speed * (1 + 0.05 * ((train.level || 1) - 1) + 0.05 * speedLv);
    }

    function trainIncome(train, state) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 0;
      const health = Number.isFinite(train.health) ? train.health : 100;
      if (health <= 0) return 0;
      const healthFactor = Math.max(0.1, Math.min(1, health / 100));
      const fare = FARE_MODES[(state && state.fare) || "none"] || FARE_MODES.none;
      const gross = trainSpeed(train, state) * trainCapacity(train) * 0.05 * fare.revenue;
      const maintenance = model.maintenance * (1 + 0.1 * ((train.level || 1) - 1));
      return Math.round(gross * healthFactor - maintenance);
    }

    function stationBreakdown(id, state, levelOverride) {
      const s = stationsById[id];
      if (!s) return null;
      const owned = (state && state.owned) || {};
      const level = Number.isFinite(levelOverride) ? levelOverride : (owned[id] || 0);
      const base = baseYield(id);
      const baseIncome = base * level;
      let mult = 1;
      const notes = [];

      const sp = SPECIALS[id];
      if (sp) {
        mult *= sp.mult;
        notes.push(sp.text);
      }

      const complete = completedLines(state).filter((l) => lineHas(l, id));
      if (complete.length) {
        mult *= 1 + LINE_BONUS * complete.length;
        notes.push(
          "Linha" + (complete.length > 1 ? "s" : "") + " " + complete.map((l) => lineLetter(l.id)).join(", ") +
          " completa" + (complete.length > 1 ? "s" : "") + ": +" + Math.round(LINE_BONUS * 100 * complete.length) + "%"
        );
      }

      const hubLines = linesOwnedAt(state, id);
      if (hubLines > 1) {
        mult *= 1 + HUB_LINE_BONUS * (hubLines - 1);
        notes.push("Interface em " + hubLines + " linhas: +" + Math.round(HUB_LINE_BONUS * 100 * (hubLines - 1)) + "%");
      }

      if (id !== AIRPORT_ID && owned[AIRPORT_ID]) {
        const viaAirport = lines.filter((l) => lineHas(l, AIRPORT_ID) && lineHas(l, id));
        if (viaAirport.length) {
          mult *= 1 + AIRPORT_BONUS;
          notes.push("Aeroporto: +" + Math.round(AIRPORT_BONUS * 100) + "% na Linha " + viaAirport.map((l) => lineLetter(l.id)).join(", "));
        }
      }

      const installed = state && state.services && Array.isArray(state.services[id]) ? state.services[id] : [];
      let serviceFlat = 0, tariff = 0;
      installed.forEach((kind) => {
        const sv = SERVICES[kind];
        if (!sv) return;
        tariff += sv.tariff;
        serviceFlat += sv.income * level;
      });
      if (tariff > 0) {
        mult *= 1 + tariff;
        notes.push("Serviços: +" + Math.round(tariff * 100) + "% na tarifa");
      }
      if (serviceFlat > 0) notes.push("Serviços: +" + serviceFlat + " €/s");

      const up = (state && state.upgrades) || {};
      const tariffLv = Number(up.tariff) || 0;
      if (tariffLv > 0) {
        mult *= 1 + 0.06 * tariffLv;
        notes.push("Bónus de tarifa: +" + Math.round(tariffLv * 6) + "%");
      }

      const prestigeMult = 1 + PRESTIGE_STEP * ((state && state.prestige) || 0);
      if (prestigeMult > 1) {
        mult *= prestigeMult;
        notes.push("Reforma da rede: " + fmtMult(prestigeMult));
      }

      const rep = state && Number.isFinite(state.reputation) ? state.reputation : REPUTATION_BASE;
      const repMult = Math.max(0.9, Math.min(1.1, 1 + (rep - REPUTATION_BASE) * REPUTATION_FACTOR));
      if (Math.abs(repMult - 1) > 0.0005) {
        mult *= repMult;
        notes.push("Reputação " + Math.round(rep) + ": " + (repMult >= 1 ? "+" : "") + Math.round((repMult - 1) * 100) + "%");
      }

      return {
        id, base, baseText: baseYieldText(id), level, baseIncome,
        mult, serviceFlat, tariff, total: Math.round(baseIncome * mult + serviceFlat), notes, special: sp || null,
      };
    }

    function yieldAt(id, level, state) {
      const b = stationBreakdown(id, state, level);
      return b ? b.total : 0;
    }

    function stationIncome(id, state) {
      if (!state || !state.owned || !state.owned[id]) return 0;
      const b = stationBreakdown(id, state);
      return b ? b.total : 0;
    }

    function totalIncome(state) {
      let sum = 0;
      for (const id of Object.keys((state && state.owned) || {})) {
        sum += stationIncome(id, state);
      }
      if (Array.isArray(state && state.fleet)) {
        for (const tr of state.fleet) sum += trainIncome(tr, state);
      }
      return Math.max(1, sum);
    }

    function previewBuy(state, toId, lineId) {
      const info = bestOpen(state, toId, lineId);
      if (info.status !== "open") {
        return { lineId: info.lineId, cost: 0, kind: null, discount: 0, incomeBefore: totalIncome(state), incomeAfter: totalIncome(state), gain: 0, completedLines: [] };
      }
      const incomeBefore = totalIncome(state);
      const temp = {
        ...state,
        owned: { ...state.owned, [toId]: state.owned[toId] || 1 },
        lines: { ...(state.lines || {}), [info.lineId]: { ...((state.lines && state.lines[info.lineId]) || {}), [toId]: 1 } },
      };
      const incomeAfter = totalIncome(temp);
      const before = new Set(completedLines(state).map((l) => l.id));
      const completed = completedLines(temp).filter((l) => !before.has(l.id)).map((l) => l.id);
      return {
        incomeBefore, incomeAfter, gain: incomeAfter - incomeBefore, completedLines: completed,
        lineId: info.lineId, cost: info.cost, kind: info.kind, discount: info.discount || 0,
      };
    }

    function fareMode(state) {
      return FARE_MODES[(state && state.fare) || "none"] || FARE_MODES.none;
    }

    function activeBonuses(state) {
      const out = [];
      const owned = (state && state.owned) || {};
      const prestige = (state && state.prestige) || 0;
      if (prestige > 0) {
        out.push("Reforma da rede: " + fmtMult(1 + PRESTIGE_STEP * prestige) + " (" + prestige + (prestige === 1 ? " reforma" : " reformas") + ")");
      }
      for (const l of completedLines(state)) {
        out.push("Linha " + lineLetter(l.id) + " completa: +" + Math.round(LINE_BONUS * 100) + "% nas estações dela");
      }
      if (owned[AIRPORT_ID]) {
        const via = lines.filter((l) => lineHas(l, AIRPORT_ID));
        out.push("Aeroporto: +" + Math.round(AIRPORT_BONUS * 100) + "% nas estações da Linha " + via.map((l) => lineLetter(l.id)).join(", "));
      }
      for (const [id, sp] of Object.entries(SPECIALS)) {
        if (owned[id]) out.push(sp.text);
      }
      const up = (state && state.upgrades) || {};
      for (const def of Object.values(GLOBAL_UPGRADES)) {
        const lv = Number(up[def.key]) || 0;
        if (lv > 0) out.push(def.name + ": " + def.text(lv));
      }
      const fare = fareMode(state);
      if (fare.revenue !== 1) out.push("Controlo de bilhete (" + fare.name + "): receita " + fmtMult(fare.revenue));
      const rep = state && Number.isFinite(state.reputation) ? state.reputation : REPUTATION_BASE;
      if (Math.abs(rep - REPUTATION_BASE) >= 1) out.push("Reputação: " + Math.round(rep) + "/100");
      return out;
    }

    function neighborInfo(id) {
      const n = neighbors[id];
      if (!n) return [];
      return [...n]
        .map((x) => ({
          id: x,
          name: stationsById[x].name,
          lines: [...(neighborLines[edgeKey(id, x)] || [])].sort().map(lineLetter),
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "pt"));
    }

    // ---------- Metas / missões ----------
    const lineA = lines.find((l) => l.id === "MA");
    const lineAStops = lineA ? lineIdsOf(lineA).length : 0;
    const GOALS = [
      { id: "ligar10", title: "Liga 10 estações", target: 10, reward: 250, progress: (s) => ownedCount(s) },
      { id: "linhaA", title: "Completa a Linha A", target: lineAStops, reward: 500, progress: (s) => (lineA ? lineIdsOf(lineA).filter((id) => lineOwns(s, "MA", id)).length : 0) },
      { id: "melhorias", title: "Faz 5 melhorias", target: 5, reward: 300, progress: (s) => upgradeCount(s) },
      { id: "linhas3", title: "Abre estações em 3 linhas", target: 3, reward: 400, progress: (s) => linesOpened(s) },
      { id: "frota2", title: "Põe 2 comboios em serviço", target: 2, reward: 350, progress: (s) => fleetCount(s) },
      { id: "rendimento", title: "Chega a 1.000 €/s", target: 1000, reward: 2000, progress: (s) => totalIncome(s) },
    ];

    function goals(state) {
      const claimedIds = Array.isArray(state.goals) ? state.goals : [];
      return GOALS.map((g) => {
        const raw = g.progress(state);
        const progress = Math.min(g.target, Math.max(0, Math.floor(raw)));
        return {
          id: g.id, title: g.title, target: g.target, reward: g.reward,
          progress, done: raw >= g.target, claimed: claimedIds.includes(g.id),
        };
      });
    }

    function checkGoals(state) {
      const claimedNow = [];
      if (!Array.isArray(state.goals)) state.goals = [];
      for (const g of GOALS) {
        if (state.goals.includes(g.id)) continue;
        if (g.progress(state) >= g.target) {
          state.goals.push(g.id);
          state.money += g.reward;
          state.totalEarned += g.reward;
          claimedNow.push({ id: g.id, title: g.title, reward: g.reward });
        }
      }
      return claimedNow;
    }

    // ---------- Registo (logs) ----------
    function addLog(state, text, now) {
      const t = typeof now === "number" ? now : Date.now();
      if (!Array.isArray(state.logs)) state.logs = [];
      state.logs.unshift({ t, text: String(text) });
      if (state.logs.length > 30) state.logs.length = 30;
      return state.logs;
    }

    // ---------- Save ----------
    function defaultState(now) {
      const t = typeof now === "number" ? now : Date.now();
      return {
        version: SAVE_VERSION,
        money: 500,
        totalEarned: 0,
        owned: { [START_ID]: 1, [FREE_ID]: 1 },
        lines: { MA: { [START_ID]: 1, [FREE_ID]: 1 } },
        edges: [edgeKey(START_ID, FREE_ID)],
        goals: [],
        prestige: 0,
        dark: false,
        lastSeen: t,
        fleet: [],
        services: {},
        upgrades: { tariff: 0, speed: 0, wear: 0 },
        fare: "none",
        reputation: REPUTATION_BASE,
        loan: null,
        event: null,
        nextEventAt: t + 45000,
        nextTrainId: 1,
        stats: { trips: 0, passengers: 0, fares: 0 },
        logs: [],
      };
    }

    // Saves antigos (sem `lines`): distribuímos as estações pelas linhas usando os troços comprados.
    function deriveLines(rawOwned, rawEdges) {
      const out = {};
      const assigned = new Set();
      const edgeSet = new Set(rawEdges);
      const ownIds = Object.keys(rawOwned);
      for (const l of lines) {
        const ids = lineIdsOf(l);
        const stops = new Set(ids);
        const hasEdge = [];
        for (const e of edgeSet) {
          const [a, b] = e.split("|");
          if (!stops.has(a) || !stops.has(b)) continue;
          const ia = ids.indexOf(a), ib = ids.indexOf(b);
          if (Math.abs(ia - ib) === 1) hasEdge.push([a, b]);
        }
        const local = new Set();
        for (const [a, b] of hasEdge) {
          if (rawOwned[a] && !assigned.has(a)) { local.add(a); assigned.add(a); }
          if (rawOwned[b] && !assigned.has(b)) { local.add(b); assigned.add(b); }
        }
        if (local.size) out[l.id] = Object.fromEntries([...local].map((id) => [id, 1]));
      }
      for (const id of ownIds) {
        if (assigned.has(id)) continue;
        const l = lines.find((line) => lineHas(line, id));
        if (!l) continue;
        if (!out[l.id]) out[l.id] = {};
        out[l.id][id] = 1;
        assigned.add(id);
      }
      return out;
    }

    function normalize(raw, now) {
      if (!raw || typeof raw !== "object") return null;
      const t = typeof now === "number" ? now : Date.now();
      const s = defaultState(t);
      s.money = Number.isFinite(raw.money) && raw.money >= 0 ? raw.money : 500;
      s.totalEarned = Number.isFinite(raw.totalEarned) && raw.totalEarned >= 0 ? raw.totalEarned : 0;
      s.prestige = Number.isFinite(raw.prestige) && raw.prestige > 0 ? Math.floor(raw.prestige) : 0;
      s.dark = raw.dark === true;
      s.lastSeen = Number.isFinite(raw.lastSeen) ? raw.lastSeen : t;

      const owned = {};
      if (raw.owned && typeof raw.owned === "object") {
        for (const [id, lv] of Object.entries(raw.owned)) {
          if (stationsById[id] && Number.isFinite(lv) && lv >= 1) {
            owned[id] = Math.max(1, Math.floor(lv));
          }
        }
      }
      owned[START_ID] = owned[START_ID] || 1;
      owned[FREE_ID] = owned[FREE_ID] || 1;
      s.owned = owned;

      const edges = [];
      const seen = new Set();
      if (Array.isArray(raw.edges)) {
        for (const k of raw.edges) {
          if (typeof k !== "string") continue;
          const parts = k.split("|");
          if (parts.length !== 2) continue;
          const [a, b] = parts;
          if (!stationsById[a] || !stationsById[b] || !neighbors[a] || !neighbors[a].has(b)) continue;
          const key = edgeKey(a, b);
          if (!seen.has(key)) { seen.add(key); edges.push(key); }
        }
      }
      const startEdge = edgeKey(START_ID, FREE_ID);
      if (!seen.has(startEdge)) { edges.push(startEdge); seen.add(startEdge); }
      s.edges = edges;

      // Propriedade por linha.
      const rawLines = raw.lines && typeof raw.lines === "object" ? raw.lines : null;
      if (rawLines) {
        const linesOut = {};
        for (const l of lines) {
          const src = rawLines[l.id];
          if (!src || typeof src !== "object") continue;
          const local = {};
          for (const id of Object.keys(src)) {
            if (!stationsById[id] || !lineHas(l, id)) continue;
            local[id] = 1;
            if (!s.owned[id]) s.owned[id] = 1;
          }
          if (Object.keys(local).length) linesOut[l.id] = local;
        }
        s.lines = Object.keys(linesOut).length ? linesOut : deriveLines(s.owned, edges);
      } else {
        s.lines = deriveLines(s.owned, edges);
      }

      // Frota.
      const fleet = [];
      let maxTrainSeq = 0;
      if (Array.isArray(raw.fleet)) {
        for (const tr of raw.fleet) {
          if (!tr || typeof tr !== "object") continue;
          if (!linesById[tr.lineId] || !TRAIN_MODELS[tr.model]) continue;
          const seq = Number.isFinite(tr.seq) ? tr.seq : fleet.length + 1;
          maxTrainSeq = Math.max(maxTrainSeq, seq);
          fleet.push({
            id: "T" + seq,
            seq,
            lineId: tr.lineId,
            model: tr.model,
            level: Math.max(1, Math.min(TRAIN_MAX_LEVEL, Number.isFinite(tr.level) ? Math.floor(tr.level) : 1)),
            health: Math.max(0, Math.min(100, Number.isFinite(tr.health) ? tr.health : 100)),
            passengers: Math.max(0, Math.floor(Number(tr.passengers) || 0)),
            trips: Math.max(0, Math.floor(Number(tr.trips) || 0)),
            revenue: Math.max(0, Number(tr.revenue) || 0),
            progress: Math.max(0, Number(tr.progress) || 0),
          });
        }
      }
      s.fleet = fleet;
      s.nextTrainId = Math.max(Number.isFinite(raw.nextTrainId) ? Math.floor(raw.nextTrainId) : 1, maxTrainSeq + 1);

      // Serviços.
      const services = {};
      if (raw.services && typeof raw.services === "object") {
        for (const [id, list] of Object.entries(raw.services)) {
          if (!s.owned[id] || !Array.isArray(list)) continue;
          const clean = [];
          for (const k of list) {
            if (SERVICES[k] && !clean.includes(k)) clean.push(k);
          }
          if (clean.length) services[id] = clean;
        }
      }
      s.services = services;

      // Upgrades globais.
      const up = raw.upgrades && typeof raw.upgrades === "object" ? raw.upgrades : {};
      s.upgrades = {};
      for (const def of Object.values(GLOBAL_UPGRADES)) {
        const lv = Number(up[def.key]);
        s.upgrades[def.key] = Number.isFinite(lv) ? Math.max(0, Math.min(def.max, Math.floor(lv))) : 0;
      }

      s.fare = FARE_MODES[raw.fare] ? raw.fare : "none";
      const rep = Number(raw.reputation);
      s.reputation = Number.isFinite(rep) ? Math.max(0, Math.min(100, rep)) : REPUTATION_BASE;

      if (raw.loan && typeof raw.loan === "object" && Number(raw.loan.principal) > 0 && Number(raw.loan.remaining) > 0) {
        s.loan = { principal: Math.floor(Number(raw.loan.principal)), remaining: Math.ceil(Number(raw.loan.remaining)) };
      } else {
        s.loan = null;
      }

      if (raw.event && typeof raw.event === "object" && EVENTS.some((e) => e.id === raw.event.id) && Number.isFinite(raw.event.until)) {
        s.event = { id: raw.event.id, until: raw.event.until };
      } else {
        s.event = null;
      }
      s.nextEventAt = Number.isFinite(raw.nextEventAt) ? raw.nextEventAt : t + 45000;

      const st = raw.stats && typeof raw.stats === "object" ? raw.stats : {};
      s.stats = {
        trips: Math.max(0, Math.floor(Number(st.trips) || 0)),
        passengers: Math.max(0, Math.floor(Number(st.passengers) || 0)),
        fares: Math.max(0, Number(st.fares) || 0),
      };

      const logs = [];
      if (Array.isArray(raw.logs)) {
        for (const entry of raw.logs.slice(0, 30)) {
          if (entry && typeof entry === "object" && typeof entry.text === "string" && Number.isFinite(entry.t)) {
            logs.push({ t: entry.t, text: entry.text });
          }
        }
      }
      s.logs = logs;

      const knownGoals = GOALS.map((g) => g.id);
      s.goals = Array.isArray(raw.goals) ? knownGoals.filter((id) => raw.goals.includes(id)) : [];
      return s;
    }

    function migrate(raw, now) {
      if (!raw || typeof raw !== "object") return null;
      if (raw.version === SAVE_VERSION || raw.version === 6 || raw.version === 5) return normalize(raw, now);
      return null;
    }

    // ---------- Comprar e melhorar ----------
    function buy(state, toId, lineId) {
      const s = stationsById[toId];
      if (!s) return { ok: false, reason: "unknown" };
      const info = bestOpen(state, toId, lineId);
      if (info.status === "owned") return { ok: false, reason: "owned", lineId: info.lineId };
      if (info.status !== "open") return { ok: false, reason: "locked", lineId: info.lineId };
      const cost = info.cost;
      if (state.money < cost) return { ok: false, reason: "money", cost, lineId: info.lineId };
      const prev = previewBuy(state, toId, info.lineId);
      state.money -= cost;
      if (!state.lines) state.lines = {};
      if (!state.lines[info.lineId]) state.lines[info.lineId] = {};
      state.lines[info.lineId][toId] = 1;
      if (!state.owned) state.owned = {};
      state.owned[toId] = state.owned[toId] || 1;
      const ids = lineIdsOf(linesById[info.lineId]);
      const i = ids.indexOf(toId);
      [ids[i - 1], ids[i + 1]].filter(Boolean).forEach((x) => {
        if (lineOwns(state, info.lineId, x)) {
          const key = edgeKey(x, toId);
          if (!state.edges.includes(key)) state.edges.push(key);
        }
      });
      addLog(state, "Compraste " + s.name + " (Linha " + lineLetter(info.lineId) + ")");
      const claimed = checkGoals(state);
      return {
        ok: true, from: info.from, to: toId, station: s.name, cost,
        lineId: info.lineId, kind: info.kind, discount: info.discount || 0,
        ...prev, goals: claimed,
      };
    }

    function upgrade(state, id) {
      if (!state.owned || !state.owned[id]) return { ok: false, reason: "notOwned" };
      const lv = state.owned[id];
      const cost = upgradeCost(id, lv);
      if (state.money < cost) return { ok: false, reason: "money", cost };
      const incomeBefore = totalIncome(state);
      state.money -= cost;
      state.owned[id] = lv + 1;
      const incomeAfter = totalIncome(state);
      const line = lines.find((l) => lineOwns(state, l.id, id));
      addLog(state, stationsById[id].name + " → nível " + (lv + 1) + (line ? " (Linha " + lineLetter(line.id) + ")" : ""));
      const claimed = checkGoals(state);
      return { ok: true, id, level: lv + 1, cost, incomeBefore, incomeAfter, gain: incomeAfter - incomeBefore, completedLines: [], goals: claimed };
    }

    // ---------- Tempo e eventos ----------
    function eventById(id) {
      return EVENTS.find((e) => e.id === id) || null;
    }

    function activeEvent(state, now) {
      const t = typeof now === "number" ? now : Date.now();
      if (!state || !state.event) return null;
      const def = EVENTS.find((e) => e.id === state.event.id);
      if (!def || !(state.event.until > t)) { state.event = null; return null; }
      return { id: def.id, name: def.name, desc: def.desc, mult: def.mult, icon: def.icon, until: state.event.until, remaining: state.event.until - t };
    }

    function maybeStartEvent(state, now, rng) {
      const t = typeof now === "number" ? now : Date.now();
      const r = typeof rng === "function" ? rng : Math.random;
      if (activeEvent(state, t)) return null;
      if (t < (state.nextEventAt || 0)) return null;
      state.nextEventAt = t + 60000 + Math.round(r() * 60000);
      const def = EVENTS[Math.min(EVENTS.length - 1, Math.max(0, Math.floor(r() * EVENTS.length)))];
      state.event = { id: def.id, until: t + def.ms };
      addLog(state, "Evento: " + def.name + " (" + def.desc + ")", t);
      return activeEvent(state, t);
    }

    function loadFactor(train, now, demandMult) {
      const h = hashString((train.id || "T") + train.lineId);
      const wave = 0.5 + 0.5 * Math.sin(now / 9000 + (h % 628) / 100);
      const dem = Number.isFinite(demandMult) ? demandMult : 1;
      return Math.max(0.05, Math.min(1, 0.35 + 0.4 * wave + (dem - 1) * 0.4));
    }

    function tick(state, seconds, now) {
      const t = typeof now === "number" ? now : Date.now();
      const sec = Number.isFinite(seconds) ? Math.max(0, seconds) : 1;
      const ev = activeEvent(state, t);
      const demand = ev ? ev.mult : 1;

      // A reputação aproxima-se do alvo do modo de controlo de bilhete.
      const mode = fareMode(state);
      const rep = Number.isFinite(state.reputation) ? state.reputation : REPUTATION_BASE;
      if (sec > 0 && Math.abs(mode.rep - rep) > 0.01) {
        state.reputation = Math.max(0, Math.min(100, rep + (mode.rep - rep) * Math.min(1, sec * 0.05)));
      }

      if (!state.stats) state.stats = { trips: 0, passengers: 0, fares: 0 };
      if (!Array.isArray(state.fleet)) state.fleet = [];
      const wearLv = Number(state.upgrades && state.upgrades.wear) || 0;
      state.fleet.forEach((tr) => {
        const model = TRAIN_MODELS[tr.model];
        if (!model) return;
        if (tr.health > 0) {
          const wearMult = (1 - 0.04 * ((tr.level || 1) - 1)) * (1 - 0.08 * wearLv);
          const wear = model.wear * 0.12 * sec * wearMult;
          if (wear > 0) tr.health = Math.max(0, Math.round((tr.health - wear) * 100) / 100);
          const net = trainIncome(tr, state);
          if (net > 0) tr.revenue = Math.round((tr.revenue || 0) + net * sec);
          const acc = (tr.progress || 0) + sec * model.speed * 0.08;
          const whole = Math.floor(acc);
          if (whole > 0) {
            tr.trips = (tr.trips || 0) + whole;
            const cap = trainCapacity(tr);
            for (let k = 0; k < whole; k++) {
              state.stats.trips += 1;
              const pax = Math.round(cap * loadFactor(tr, t + k * 1000, demand));
              tr.passengers = pax;
              state.stats.passengers += pax;
            }
          } else {
            tr.passengers = Math.round(trainCapacity(tr) * loadFactor(tr, t, demand));
          }
          tr.progress = acc - whole;
        } else {
          tr.passengers = 0;
        }
      });

      const gain = totalIncome(state) * demand * sec;
      state.money += gain;
      state.totalEarned += gain;
      state.stats.fares = (state.stats.fares || 0) + gain;
      const claimed = checkGoals(state);
      return { gain, goals: claimed, event: ev, demand };
    }

    function offlineEarnings(state, now) {
      const t = typeof now === "number" ? now : Date.now();
      const last = Number.isFinite(state.lastSeen) ? state.lastSeen : t;
      const rawMs = Math.max(0, t - last);
      const rate = totalIncome(state) * OFFLINE_RATE;
      if (rawMs < OFFLINE_MIN_MS) {
        return { amount: 0, ms: 0, rawMs, capped: false, rate };
      }
      const ms = Math.min(rawMs, OFFLINE_CAP_MS);
      return {
        amount: Math.floor((rate * ms) / 1000),
        ms,
        rawMs,
        capped: rawMs > OFFLINE_CAP_MS,
        rate,
      };
    }

    // ---------- Frota ----------
    function fleetOnLine(state, lineId) {
      return (Array.isArray(state && state.fleet) ? state.fleet : []).filter((t) => t.lineId === lineId);
    }

    function eligibleLinesForTrain(state) {
      return lines.filter((l) => {
        const ids = lineIdsOf(l);
        let run = 0;
        for (const id of ids) {
          if (lineOwns(state, l.id, id)) {
            run += 1;
            if (run >= 2) return true;
          } else run = 0;
        }
        return false;
      });
    }

    function buyTrain(state, lineId, modelKey) {
      const model = TRAIN_MODELS[modelKey];
      if (!model) return { ok: false, reason: "model" };
      if (!linesById[lineId]) return { ok: false, reason: "line" };
      if (!eligibleLinesForTrain(state).some((l) => l.id === lineId)) return { ok: false, reason: "line" };
      if (state.money < model.cost) return { ok: false, reason: "money", cost: model.cost };
      state.money -= model.cost;
      if (!Array.isArray(state.fleet)) state.fleet = [];
      const seq = Number.isFinite(state.nextTrainId) ? state.nextTrainId : state.fleet.length + 1;
      state.nextTrainId = seq + 1;
      const train = {
        id: "T" + seq, seq, lineId, model: modelKey, level: 1, health: 100,
        passengers: 0, trips: 0, revenue: 0, progress: 0,
      };
      state.fleet.push(train);
      addLog(state, "Comboio " + model.name + " comprado para a Linha " + lineLetter(lineId) + " (" + fmt(model.cost) + ")");
      const claimed = checkGoals(state);
      return { ok: true, train, cost: model.cost, goals: claimed };
    }

    function findTrain(state, trainId) {
      return (Array.isArray(state && state.fleet) ? state.fleet : []).find((t) => t.id === trainId) || null;
    }

    function trainUpgradeCost(train) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 0;
      return Math.round(model.cost * 0.3 * (train.level || 1));
    }

    function upgradeTrain(state, trainId) {
      const tr = findTrain(state, trainId);
      if (!tr) return { ok: false, reason: "notFound" };
      const lv = tr.level || 1;
      if (lv >= TRAIN_MAX_LEVEL) return { ok: false, reason: "max" };
      const cost = trainUpgradeCost(tr);
      if (state.money < cost) return { ok: false, reason: "money", cost };
      state.money -= cost;
      tr.level = lv + 1;
      addLog(state, TRAIN_MODELS[tr.model].name + " (" + tr.id + ") → nível " + tr.level);
      return { ok: true, train: tr, level: tr.level, cost };
    }

    function trainRepairCost(train) {
      const model = TRAIN_MODELS[train && train.model];
      if (!model) return 0;
      const health = Number.isFinite(train.health) ? train.health : 100;
      if (health >= 100) return 0;
      return Math.ceil(((100 - health) / 100) * model.cost * 0.35);
    }

    function repairTrain(state, trainId) {
      const tr = findTrain(state, trainId);
      if (!tr) return { ok: false, reason: "notFound" };
      const cost = trainRepairCost(tr);
      if (cost <= 0) return { ok: false, reason: "healthy", cost: 0 };
      if (state.money < cost) return { ok: false, reason: "money", cost };
      state.money -= cost;
      tr.health = 100;
      addLog(state, "Comboio " + tr.id + " reparado (" + fmt(cost) + ")");
      return { ok: true, train: tr, cost };
    }

    function lineRepairCost(state, lineId) {
      return fleetOnLine(state, lineId).reduce((sum, tr) => sum + trainRepairCost(tr), 0);
    }

    function repairLine(state, lineId) {
      const list = fleetOnLine(state, lineId);
      if (!list.length) return { ok: false, reason: "empty", cost: 0, count: 0 };
      const cost = list.reduce((sum, tr) => sum + trainRepairCost(tr), 0);
      if (cost <= 0) return { ok: false, reason: "healthy", cost: 0, count: 0 };
      if (state.money < cost) return { ok: false, reason: "money", cost, count: 0 };
      state.money -= cost;
      list.forEach((tr) => { tr.health = 100; });
      addLog(state, "Linha " + lineLetter(lineId) + " reparada (" + list.length + (list.length === 1 ? " comboio" : " comboios") + ", " + fmt(cost) + ")");
      return { ok: true, cost, count: list.length };
    }

    // ---------- Serviços de estação ----------
    function serviceList() {
      return Object.values(SERVICES).map((s) => ({ ...s }));
    }

    function installService(state, id, kind) {
      const sv = SERVICES[kind];
      const s = stationsById[id];
      if (!sv || !s) return { ok: false, reason: "unknown" };
      if (!state.owned || !state.owned[id]) return { ok: false, reason: "notOwned" };
      if (!state.services) state.services = {};
      const list = Array.isArray(state.services[id]) ? state.services[id] : [];
      if (list.includes(kind)) return { ok: false, reason: "installed", cost: sv.cost };
      if (state.money < sv.cost) return { ok: false, reason: "money", cost: sv.cost };
      state.money -= sv.cost;
      state.services[id] = list.concat(kind);
      addLog(state, sv.name + " instaladas em " + s.name + " (" + fmt(sv.cost) + ")");
      const claimed = checkGoals(state);
      return { ok: true, kind, cost: sv.cost, station: s.name, goals: claimed };
    }

    function stationCapacityBonus(state, id) {
      const list = state && state.services && Array.isArray(state.services[id]) ? state.services[id] : [];
      let bonus = 0;
      list.forEach((k) => { if (SERVICES[k]) bonus += SERVICES[k].capacity; });
      return Math.round(bonus * 100) / 100;
    }

    function stationCapacity(state, id) {
      const lv = (state && state.owned && state.owned[id]) || 0;
      if (!lv) return 0;
      return Math.round(60 * lv * (1 + stationCapacityBonus(state, id)));
    }

    // ---------- Empréstimos ----------
    function loanOffer(state) {
      const max = 500 + 250 * ownedCount(state);
      return {
        max,
        interest: LOAN_INTEREST,
        active: state.loan || null,
        options: [500, 1000, 2000, 4000].filter((a) => a <= max),
      };
    }

    function takeLoan(state, amount) {
      if (state.loan) return { ok: false, reason: "active" };
      const offer = loanOffer(state);
      const amt = Math.floor(Number(amount) || 0);
      if (amt < 100 || amt > offer.max) return { ok: false, reason: "amount", max: offer.max };
      state.money += amt;
      state.loan = { principal: amt, remaining: Math.round(amt * (1 + LOAN_INTEREST)) };
      addLog(state, "Empréstimo de " + fmt(amt) + " (a devolver " + fmt(state.loan.remaining) + ")");
      return { ok: true, amount: amt, loan: state.loan };
    }

    function repayLoan(state, amount) {
      if (!state.loan) return { ok: false, reason: "noLoan" };
      const remaining = state.loan.remaining;
      const want = amount == null ? remaining : Math.floor(Number(amount) || 0);
      const pay = Math.min(want, remaining, Math.floor(state.money));
      if (pay <= 0) return { ok: false, reason: "money", remaining };
      state.money -= pay;
      state.loan.remaining = remaining - pay;
      const cleared = state.loan.remaining <= 0;
      if (cleared) {
        state.loan = null;
        addLog(state, "Empréstimo pago");
      } else {
        addLog(state, "Abateste " + fmt(pay) + " ao empréstimo (faltam " + fmt(state.loan.remaining) + ")");
      }
      return { ok: true, paid: pay, remaining: cleared ? 0 : state.loan.remaining, cleared };
    }

    // ---------- Upgrades globais ----------
    function globalUpgradeCost(kind, level) {
      const def = GLOBAL_UPGRADES[kind];
      if (!def) return 0;
      const lv = Math.max(0, Math.min(def.max, Number(level) || 0));
      return Math.round(def.base * Math.pow(def.growth, lv));
    }

    function globalUpgrades(state) {
      const up = (state && state.upgrades) || {};
      return Object.values(GLOBAL_UPGRADES).map((def) => {
        const level = Number(up[def.key]) || 0;
        return {
          key: def.key, name: def.name, desc: def.desc, max: def.max, level, maxed: level >= def.max,
          cost: level >= def.max ? 0 : globalUpgradeCost(def.key, level), effect: def.text(level),
          nextEffect: level >= def.max ? def.text(level) : def.text(level + 1),
        };
      });
    }

    function buyGlobalUpgrade(state, kind) {
      const def = GLOBAL_UPGRADES[kind];
      if (!def) return { ok: false, reason: "unknown" };
      if (!state.upgrades) state.upgrades = { tariff: 0, speed: 0, wear: 0 };
      const lv = Number(state.upgrades[kind]) || 0;
      if (lv >= def.max) return { ok: false, reason: "max" };
      const cost = globalUpgradeCost(kind, lv);
      if (state.money < cost) return { ok: false, reason: "money", cost };
      state.money -= cost;
      state.upgrades[kind] = lv + 1;
      addLog(state, def.name + " → nível " + (lv + 1) + " (" + fmt(cost) + ")");
      const claimed = checkGoals(state);
      return { ok: true, kind, level: lv + 1, cost, goals: claimed };
    }

    // ---------- Controlo de bilhete ----------
    function setFareMode(state, mode) {
      if (!FARE_MODES[mode]) return { ok: false, reason: "mode" };
      if (state.fare === mode) return { ok: false, reason: "same" };
      state.fare = mode;
      addLog(state, "Controlo de bilhete: " + FARE_MODES[mode].name);
      return { ok: true, mode };
    }

    // ---------- Lost & Found ----------
    function lostFoundReward(state) {
      return 120 + 15 * ownedCount(state) + 50 * ((state && state.prestige) || 0);
    }

    function collectLostFound(state, now) {
      const reward = lostFoundReward(state);
      state.money += reward;
      state.totalEarned += reward;
      addLog(state, "Objeto perdido devolvido: +" + fmt(reward), now);
      return { ok: true, reward };
    }

    // ---------- Reforma ----------
    function prestigeThreshold(state) {
      return PRESTIGE_BASE * (((state && state.prestige) || 0) + 1);
    }

    function reformInfo(state) {
      const prestige = (state && state.prestige) || 0;
      const threshold = prestigeThreshold(state);
      const earned = (state && state.totalEarned) || 0;
      return {
        prestige,
        threshold,
        earned,
        canReform: earned >= threshold,
        bonusNow: 1 + PRESTIGE_STEP * prestige,
        bonusNext: 1 + PRESTIGE_STEP * (prestige + 1),
        percentNow: Math.round(PRESTIGE_STEP * 100 * prestige),
        percentNext: Math.round(PRESTIGE_STEP * 100 * (prestige + 1)),
      };
    }

    function reform(state, now) {
      const info = reformInfo(state);
      if (!info.canReform) return { ok: false, reason: "money" };
      const t = typeof now === "number" ? now : Date.now();
      const next = defaultState(t);
      next.prestige = info.prestige + 1;
      next.totalEarned = state.totalEarned || 0;
      next.dark = !!state.dark;
      return { ok: true, state: next };
    }

    function stats(state) {
      return {
        money: (state && state.money) || 0,
        income: totalIncome(state),
        totalEarned: (state && state.totalEarned) || 0,
        stations: ownedCount(state),
        totalStations: stations.length,
        prestige: (state && state.prestige) || 0,
        bonuses: activeBonuses(state),
        linesOpened: linesOpened(state),
        fleet: fleetCount(state),
        services: Object.values((state && state.services) || {}).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0),
        reputation: state && Number.isFinite(state.reputation) ? state.reputation : REPUTATION_BASE,
        fare: fareMode(state).key,
        loan: (state && state.loan) || null,
        trips: (state && state.stats && state.stats.trips) || 0,
        passengers: (state && state.stats && state.stats.passengers) || 0,
      };
    }

    function exportSave(state) {
      return JSON.stringify(state, null, 2);
    }

    function parseImport(text, now) {
      let raw;
      try { raw = JSON.parse(text); } catch { throw new Error("Save inválido"); }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Save inválido");
      if (raw.version !== 5 && raw.version !== 6 && raw.version !== SAVE_VERSION) throw new Error("Save inválido");
      if (!raw.owned || typeof raw.owned !== "object") throw new Error("Save inválido");
      const s = normalize(raw, now);
      if (!s) throw new Error("Save inválido");
      return s;
    }

    return {
      stationsById, lines, linesById, neighbors, edgeKey, lineLetter,
      distKm, buyCost, baseYield, baseYieldText, upgradeCost,
      lineOwns, linesOwnedAt, linesOpened,
      openInfo, bestOpen, canReach, previewBuy,
      completedLines, stationBreakdown, yieldAt, stationIncome, totalIncome,
      activeBonuses, neighborInfo,
      goals, checkGoals, addLog,
      defaultState, normalize, migrate,
      buy, upgrade, tick, offlineEarnings,
      eventById, activeEvent, maybeStartEvent,
      TRAIN_MODELS, SERVICES, GLOBAL_UPGRADES, FARE_MODES, EVENTS,
      trainCapacity, trainCars, trainSpeed, trainIncome, fleetOnLine, eligibleLinesForTrain,
      buyTrain, findTrain, trainUpgradeCost, upgradeTrain, trainRepairCost, repairTrain,
      lineRepairCost, repairLine,
      serviceList, installService, stationCapacity, stationCapacityBonus,
      loanOffer, takeLoan, repayLoan,
      globalUpgradeCost, globalUpgrades, buyGlobalUpgrade,
      setFareMode, fareMode, lostFoundReward, collectLostFound,
      prestigeThreshold, reformInfo, reform, stats,
      exportSave, parseImport, fmt, fmtMult,
    };
  }

  return {
    createEngine,
    SAVE_VERSION, START_ID, FREE_ID,
    LINE_BONUS, PRESTIGE_STEP, PRESTIGE_BASE,
    OFFLINE_CAP_MS, OFFLINE_MIN_MS, OFFLINE_RATE,
    AIRPORT_ID, AIRPORT_BONUS, SPECIALS,
    HUB_DISCOUNT, HUB_LINE_BONUS, REPUTATION_BASE, REPUTATION_FACTOR,
    LOAN_INTEREST, TRAIN_MAX_LEVEL,
    TRAIN_MODELS, SERVICES, GLOBAL_UPGRADES, FARE_MODES, EVENTS,
    fmt, fmtMult,
  };
});
