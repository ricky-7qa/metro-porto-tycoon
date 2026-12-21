/**
 * Metro Porto Tycoon — regras puras do jogo (economia, compras, bónus, metas, save).
 * Não usa o DOM nem o Leaflet. Funciona no browser (window.MetroEngine) e em Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MetroEngine = api;
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : (typeof module === "object" && module.exports ? null : globalThis)), function () {
  "use strict";

  const SAVE_VERSION = 6;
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

  // Estações icónicas: multiplicador no rendimento da própria estação.
  const SPECIALS = {
    M5726: { mult: 1.25, text: "Trindade: interface central (×1,25)" },
    M5703: { mult: 1.25, text: "Campanhã: interface ferroviária (×1,25)" },
    M5778: { mult: 1.5, text: "São Bento: estação histórica (×1,5)" },
  };

  function fmtMult(v) {
    return "×" + (Math.round(v * 100) / 100).toString().replace(".", ",");
  }

  function fmt(n) {
    return "€" + Math.floor(Number(n) || 0).toLocaleString("pt-PT");
  }

  function createEngine(networkData) {
    const stations = (networkData && networkData.stations) || [];
    const lines = (networkData && networkData.lines) || [];
    const stationsById = Object.fromEntries(stations.map((s) => [s.id, s]));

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

    function ownedCount(state) {
      return Object.keys((state && state.owned) || {}).length;
    }

    function upgradeCount(state) {
      return Object.values((state && state.owned) || {}).reduce((sum, lv) => sum + Math.max(0, lv - 1), 0);
    }

    function completedLines(state) {
      const owned = (state && state.owned) || {};
      return lines.filter((l) => {
        const ids = lineIdsOf(l);
        return ids.length > 0 && ids.every((id) => owned[id]);
      });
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

      if (id !== AIRPORT_ID && owned[AIRPORT_ID]) {
        const viaAirport = lines.filter((l) => lineHas(l, AIRPORT_ID) && lineHas(l, id));
        if (viaAirport.length) {
          mult *= 1 + AIRPORT_BONUS;
          notes.push("Aeroporto: +" + Math.round(AIRPORT_BONUS * 100) + "% na Linha " + viaAirport.map((l) => lineLetter(l.id)).join(", "));
        }
      }

      const prestigeMult = 1 + PRESTIGE_STEP * ((state && state.prestige) || 0);
      if (prestigeMult > 1) {
        mult *= prestigeMult;
        notes.push("Reforma da rede: " + fmtMult(prestigeMult));
      }

      return {
        id, base, baseText: baseYieldText(id), level, baseIncome,
        mult, total: Math.round(baseIncome * mult), notes, special: sp || null,
      };
    }

    function yieldAt(id, level, state) {
      const b = stationBreakdown(id, state, level);
      return b ? b.total : 0;
    }

    function stationIncome(id, state) {
      const b = stationBreakdown(id, state);
      return b ? b.total : 0;
    }

    function totalIncome(state) {
      let sum = 0;
      for (const id of Object.keys((state && state.owned) || {})) {
        sum += stationIncome(id, state);
      }
      return Math.max(1, sum);
    }

    function canReach(id, state) {
      const n = neighbors[id];
      if (!n) return null;
      let best = null, bestCost = Infinity;
      for (const x of [...n].sort()) {
        if (state && state.owned && state.owned[x]) {
          const c = buyCost(x, id);
          if (c < bestCost) { bestCost = c; best = x; }
        }
      }
      return best;
    }

    function previewBuy(state, toId) {
      const incomeBefore = totalIncome(state);
      const temp = { ...state, owned: { ...state.owned, [toId]: 1 } };
      const incomeAfter = totalIncome(temp);
      const before = new Set(completedLines(state).map((l) => l.id));
      const completed = completedLines(temp).filter((l) => !before.has(l.id)).map((l) => l.id);
      return { incomeBefore, incomeAfter, gain: incomeAfter - incomeBefore, completedLines: completed };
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
        out.push("Aeroporto: +" + Math.round(AIRPORT_BONUS * 100) + "% na Linha " + via.map((l) => lineLetter(l.id)).join(", "));
      }
      for (const [id, sp] of Object.entries(SPECIALS)) {
        if (owned[id]) out.push(sp.text);
      }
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

    const lineA = lines.find((l) => l.id === "MA");
    const lineAStops = lineA ? lineIdsOf(lineA).length : 0;
    const GOALS = [
      { id: "ligar10", title: "Liga 10 estações", target: 10, reward: 250, progress: (s) => ownedCount(s) },
      { id: "linhaA", title: "Completa a Linha A", target: lineAStops, reward: 500, progress: (s) => (lineA ? lineIdsOf(lineA).filter((id) => s.owned && s.owned[id]).length : 0) },
      { id: "melhorias", title: "Faz 5 melhorias", target: 5, reward: 300, progress: (s) => upgradeCount(s) },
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

    function defaultState(now) {
      const t = typeof now === "number" ? now : Date.now();
      return {
        version: SAVE_VERSION,
        money: 500,
        totalEarned: 0,
        owned: { [START_ID]: 1, [FREE_ID]: 1 },
        edges: [edgeKey(START_ID, FREE_ID)],
        goals: [],
        prestige: 0,
        dark: false,
        lastSeen: t,
      };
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

      const knownGoals = GOALS.map((g) => g.id);
      s.goals = Array.isArray(raw.goals) ? knownGoals.filter((id) => raw.goals.includes(id)) : [];
      return s;
    }

    function migrate(raw, now) {
      if (!raw || typeof raw !== "object") return null;
      if (raw.version === SAVE_VERSION || raw.version === 5) return normalize(raw, now);
      return null;
    }

    function buy(state, toId) {
      const s = stationsById[toId];
      if (!s) return { ok: false, reason: "unknown" };
      if (state.owned && state.owned[toId]) return { ok: false, reason: "owned" };
      const from = canReach(toId, state);
      if (!from) return { ok: false, reason: "locked" };
      const cost = buyCost(from, toId);
      if (state.money < cost) return { ok: false, reason: "money", cost };
      const prev = previewBuy(state, toId);
      state.money -= cost;
      state.owned[toId] = 1;
      const key = edgeKey(from, toId);
      if (!state.edges.includes(key)) state.edges.push(key);
      const claimed = checkGoals(state);
      return { ok: true, from, to: toId, station: s.name, cost, ...prev, goals: claimed };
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
      const claimed = checkGoals(state);
      return { ok: true, id, level: lv + 1, cost, incomeBefore, incomeAfter, gain: incomeAfter - incomeBefore, completedLines: [], goals: claimed };
    }

    function tick(state, seconds) {
      const gain = totalIncome(state) * (Number.isFinite(seconds) ? seconds : 1);
      state.money += gain;
      state.totalEarned += gain;
      const claimed = checkGoals(state);
      return { gain, goals: claimed };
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
      };
    }

    function exportSave(state) {
      return JSON.stringify(state, null, 2);
    }

    function parseImport(text, now) {
      let raw;
      try { raw = JSON.parse(text); } catch { throw new Error("Save inválido"); }
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Save inválido");
      if (raw.version !== 5 && raw.version !== SAVE_VERSION) throw new Error("Save inválido");
      if (!raw.owned || typeof raw.owned !== "object") throw new Error("Save inválido");
      const s = normalize(raw, now);
      if (!s) throw new Error("Save inválido");
      return s;
    }

    return {
      stationsById, lines, neighbors, edgeKey, lineLetter,
      distKm, buyCost, baseYield, baseYieldText, upgradeCost,
      completedLines, stationBreakdown, yieldAt, stationIncome, totalIncome,
      canReach, previewBuy, activeBonuses, neighborInfo,
      goals, checkGoals,
      defaultState, normalize, migrate,
      buy, upgrade, tick, offlineEarnings,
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
    fmt, fmtMult,
  };
});
