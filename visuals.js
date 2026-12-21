/**
 * Metro Porto Tycoon — dados visuais da cidade e funções puras de apresentação.
 * Não usa o DOM nem o Leaflet. Funciona no browser (window.MetroVisuals) e em Node (module.exports).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.MetroVisuals = api;
})(typeof self !== "undefined" ? self : (typeof window !== "undefined" ? window : (typeof module === "object" && module.exports ? null : globalThis)), function () {
  "use strict";

  const LOD_FAR = 13;
  const LOD_NEAR = 15.2;
  const M_PER_DEG_LAT = 111320;

  // Nível de detalhe do mapa: longe (diagrama), médio, perto (detalhe).
  function zoomLod(zoom) {
    const z = Number(zoom) || 0;
    if (z < LOD_FAR) return "far";
    if (z >= LOD_NEAR) return "near";
    return "mid";
  }

  function metersPerPixel(lat, zoom) {
    return (156543.03392 * Math.cos(((Number(lat) || 0) * Math.PI) / 180)) / Math.pow(2, Number(zoom) || 0);
  }

  // Offset perpendicular de uma linha (lat/lon) em metros, em pistas paralelas.
  // index 0..count-1 fica centrado em torno da linha original.
  function offsetLine(points, meters, index, count) {
    if (!Array.isArray(points) || points.length < 2) return Array.isArray(points) ? points.map((p) => [p[0], p[1]]) : [];
    const n = Math.max(1, Number(count) || 1);
    const lane = (Number(index) || 0) - (n - 1) / 2;
    const d = (Number(meters) || 0) * lane;
    if (d === 0) return points.map((p) => [p[0], p[1]]);
    const out = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[Math.max(0, i - 1)];
      const b = points[Math.min(points.length - 1, i + 1)];
      const midLat = (a[0] + b[0]) / 2;
      const cosLat = Math.cos((midLat * Math.PI) / 180) || 1;
      const dy = (b[0] - a[0]) * M_PER_DEG_LAT; // norte, em metros
      const dx = (b[1] - a[1]) * M_PER_DEG_LAT * cosLat; // leste, em metros
      const len = Math.hypot(dx, dy) || 1;
      const nEast = dy / len;
      const nNorth = -dx / len;
      out.push([
        points[i][0] + (nNorth * d) / M_PER_DEG_LAT,
        points[i][1] + (nEast * d) / (M_PER_DEG_LAT * cosLat),
      ]);
    }
    return out;
  }

  // Orientação da cápsula: "h" se o eixo dominante for leste-oeste, "v" se for norte-sul.
  function capsuleOrientation(a, b) {
    if (!a || !b) return "h";
    const dLat = Math.abs(b[0] - a[0]);
    const dLon = Math.abs(b[1] - a[1]) * Math.cos((((a[0] + b[0]) / 2) * Math.PI) / 180);
    return dLon >= dLat ? "h" : "v";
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

  // Lotação visual (0..1) de uma estação: sobe com o nível e com o tamanho da rede.
  // `capacityBonus` (0..1) vem dos serviços (elevadores, Wi-Fi) e reduz a lotação.
  // É só apresentação — não altera a economia.
  function occupancy(id, level, ownedCount, timeMs, capacityBonus) {
    if (!level) return 0;
    const h = hashString(id);
    const phase = ((h % 1000) / 1000) * Math.PI * 2;
    const wave = 0.5 + 0.5 * Math.sin(((Number(timeMs) || 0) / 24000) + phase);
    const lv = Math.max(1, Number(level) || 1);
    const base = Math.min(0.72, 0.2 + (Number(ownedCount) || 1) * 0.035 + lv * 0.06);
    const v = base + wave * (0.26 + Math.min(0.2, lv * 0.03));
    const bonus = Math.max(0, Number(capacityBonus) || 0);
    const out = v / (1 + bonus);
    return Math.max(0.05, Math.min(0.99, Math.round(out * 100) / 100));
  }

  function hourOf(now) {
    const d = new Date(typeof now === "number" ? now : Date.now());
    return d.getHours() + d.getMinutes() / 60;
  }

  // Tema: "auto" usa noite entre as 20h e as 7h.
  function resolveTheme(theme, now) {
    if (theme === "dark") return "dark";
    if (theme === "light") return "light";
    const h = hourOf(now);
    return h >= 20 || h < 7 ? "dark" : "light";
  }

  function nextTheme(theme) {
    return theme === "auto" ? "light" : theme === "light" ? "dark" : "auto";
  }

  function themeLabel(theme) {
    return theme === "light" ? "Claro" : theme === "dark" ? "Escuro" : "Automático";
  }

  // Caminho SVG para uma sparkline simples.
  function sparkPath(values, width, height) {
    const w = Number(width) || 0;
    const h = Number(height) || 0;
    const list = Array.isArray(values) ? values.map(Number).filter(Number.isFinite) : [];
    if (!list.length) return "";
    if (list.length === 1) return "M0 " + (h / 2).toFixed(1) + " L" + w.toFixed(1) + " " + (h / 2).toFixed(1);
    const min = Math.min(...list);
    const max = Math.max(...list);
    const span = max - min || 1;
    return list
      .map((v, i) => {
        const x = (i / (list.length - 1)) * w;
        const y = h - ((v - min) / span) * h;
        return (i === 0 ? "M" : "L") + x.toFixed(1) + " " + y.toFixed(1);
      })
      .join(" ");
  }

  // Elipse em coordenadas geográficas (para zonas verdes).
  function ellipsePoints(lat, lon, rxKm, ryKm, steps) {
    const n = Math.max(8, Number(steps) || 28);
    const cosLat = Math.cos((lat * Math.PI) / 180) || 1;
    const pts = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      const dLat = ((Number(ryKm) || 0.3) * Math.sin(t)) / 110.574;
      const dLon = ((Number(rxKm) || 0.3) * Math.cos(t)) / (111.32 * cosLat);
      pts.push([lat + dLat, lon + dLon]);
    }
    return pts;
  }

  const LOST_ICON = "M7 7V5a5 5 0 0110 0v2h3l-1.2 13H5.2L4 7h3zm2 0h6V5a3 3 0 00-6 0v2zm-1.5 4v8h1.6v-8H7.5zm3.3 0v8h1.6v-8h-1.6zm3.2 0v8h1.6v-8h-1.6z";

  const LANDMARK_ICONS = {
    tower: "M10 22V7h4v15zM9 22V4h6v3H9zM11.5 1l1.2 2.2h-2.4zM7 22h10v1H7z",
    music: "M2 19c3-6 8-9 20-8v8zM4 21h16v1.5H4z",
    stadium: "M3 13c0-3 4-5 9-5s9 2 9 5-4 5-9 5-9-2-9-5zm2 0c0 1.7 3.1 3 7 3s7-1.3 7-3-3.1-3-7-3-7 1.3-7 3zM8 6l2-3h4l2 3z",
    church: "M12 2l2 3h-4zM11 5h2v3h3v3h-3v11h-2V11H8V8h3z",
    book: "M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM11.2 7.5v11h1.6v-11z",
    museum: "M3 9l9-5 9 5H3zm2 2h2v7H5zm4 0h2v7H9zm4 0h2v7h-2zm4 0h2v7h-2zM3 19h18v2H3z",
  };

  function landmarkSvg(kind) {
    const d = LANDMARK_ICONS[kind] || LANDMARK_ICONS.museum;
    return '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + d + '"/></svg>';
  }

  // Dados fixos da cidade do Porto (aproximados, só para desenhar o cenário).
  const CITY = {
    river: {
      name: "Rio Douro",
      points: [
        [41.1478, -8.6800], [41.1468, -8.6710], [41.1454, -8.6610], [41.1434, -8.6510],
        [41.1416, -8.6410], [41.1400, -8.6320], [41.1392, -8.6220], [41.1390, -8.6130],
        [41.1398, -8.6040], [41.1412, -8.5950], [41.1432, -8.5850], [41.1458, -8.5760],
        [41.1485, -8.5650], [41.1500, -8.5520], [41.1510, -8.5400], [41.1515, -8.5250],
      ],
      label: [41.1375, -8.6480],
    },
    oceanLabel: [41.1560, -8.7050],
    bridges: [
      {
        name: "Ponte da Arrábida", minor: true,
        from: [41.1478, -8.6428], to: [41.1438, -8.6392], label: [41.1460, -8.6435],
      },
      {
        name: "Ponte D. Luís I", minor: false, double: true,
        from: [41.1416, -8.6112], to: [41.1374, -8.6076], label: [41.1395, -8.6135],
      },
      {
        name: "Ponte de São João", minor: true,
        from: [41.1434, -8.5997], to: [41.1394, -8.5960], label: [41.1435, -8.6010],
      },
    ],
    parks: [
      { name: "Parque da Cidade", minor: true, lat: 41.1665, lon: -8.6800, rx: 0.95, ry: 0.5 },
      { name: "Serra do Pilar", minor: false, lat: 41.1378, lon: -8.6058, rx: 0.28, ry: 0.2 },
      { name: "Quinta do Covelo", minor: true, lat: 41.1605, lon: -8.6025, rx: 0.3, ry: 0.25 },
    ],
    places: [
      { name: "Matosinhos", minor: false, lat: 41.1820, lon: -8.6900 },
      { name: "Maia", minor: true, lat: 41.2280, lon: -8.6200 },
      { name: "Vila Nova de Gaia", minor: false, lat: 41.1300, lon: -8.6150 },
      { name: "Gondomar", minor: true, lat: 41.1440, lon: -8.5520 },
    ],
    landmarks: [
      { kind: "tower", name: "Torre dos Clérigos", lat: 41.1456, lon: -8.6147 },
      { kind: "music", name: "Casa da Música", lat: 41.1588, lon: -8.6357 },
      { kind: "stadium", name: "Estádio do Dragão", lat: 41.1618, lon: -8.5837 },
      { kind: "church", name: "Sé do Porto", lat: 41.1429, lon: -8.6112 },
      { kind: "book", name: "Livraria Lello", lat: 41.1469, lon: -8.6157 },
      { kind: "museum", name: "Museu Serralves", lat: 41.1591, lon: -8.6592 },
    ],
  };

  return {
    LOD_FAR, LOD_NEAR,
    zoomLod, metersPerPixel, offsetLine, capsuleOrientation,
    occupancy, resolveTheme, nextTheme, themeLabel,
    sparkPath, ellipsePoints, landmarkSvg, hashString, LOST_ICON,
    LANDMARK_ICONS, CITY,
  };
});
