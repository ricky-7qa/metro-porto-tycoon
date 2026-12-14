import { readFileSync, writeFileSync } from "node:fs";

const FILE = "data/metro-network.js";
const API = "https://openstreetmap.tools/api/route_master/";
const ROUTE_MASTERS = {
  MA: 6064925,
  MB: 6161229,
  MC: 6065645,
  MD: 6063097,
  ME: 6063237,
  MF: 6064751,
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function getRouteMaster(id) {
  let lastError;
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await fetch(API + id, {
        headers: { "accept": "application/json", "user-agent": "Metro-Porto-Tycoon/1.0 (route geometry import)" }
      });
      if (!response.ok) throw new Error(`HTTP ${response.status} for relation ${id}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      await sleep(1200 * (attempt + 1));
    }
  }
  throw lastError;
}

function haversine(a, b) {
  const rad = Math.PI / 180;
  const dLat = (b[0] - a[0]) * rad;
  const dLon = (b[1] - a[1]) * rad;
  const x = Math.sin(dLat / 2) ** 2 +
    Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x));
}

function pointToSegmentMeters(point, a, b) {
  const rad = Math.PI / 180;
  const cosLat = Math.cos(point[0] * rad);
  const ax = (a[1] - point[1]) * rad * 6371000 * cosLat;
  const ay = (a[0] - point[0]) * rad * 6371000;
  const bx = (b[1] - point[1]) * rad * 6371000 * cosLat;
  const by = (b[0] - point[0]) * rad * 6371000;
  const dx = bx - ax, dy = by - ay;
  const denom = dx * dx + dy * dy;
  const t = denom ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denom)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy);
}

function nearestDistance(point, coords) {
  let best = Infinity;
  for (let i = 1; i < coords.length; i++) {
    best = Math.min(best, pointToSegmentMeters(point, coords[i - 1], coords[i]));
  }
  return best;
}

function lineGeometry(route) {
  const features = route?.geojson?.features || [];
  const feature = features.find(f =>
    f.geometry && (f.geometry.type === "LineString" || f.geometry.type === "MultiLineString")
  );
  if (!feature) return null;
  let raw = feature.geometry.coordinates;
  if (feature.geometry.type === "MultiLineString") {
    raw = raw.flat();
  }
  const coords = raw
    .filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([lon, lat]) => [lat, lon]);
  return coords.length > 1 ? coords : null;
}

function bestGeometry(line, master, stations) {
  const stops = line.stops.map(stop => stations.get(stop.id));
  if (stops.some(stop => !stop)) throw new Error(`Missing station coordinate for ${line.id}`);
  const start = [stops[0].lat, stops[0].lon];
  const end = [stops.at(-1).lat, stops.at(-1).lon];
  const candidates = [];

  for (const route of master.routes || []) {
    const coords = lineGeometry(route);
    if (!coords || coords.length < 20) continue;
    for (const reversed of [false, true]) {
      const oriented = reversed ? [...coords].reverse() : coords;
      const startGap = haversine(start, oriented[0]);
      const endGap = haversine(end, oriented.at(-1));
      const stopGaps = stops.map(s => nearestDistance([s.lat, s.lon], oriented));
      const meanGap = stopGaps.reduce((sum, n) => sum + n, 0) / stopGaps.length;
      const maxGap = Math.max(...stopGaps);
      const score = startGap + endGap + meanGap * 2 + maxGap;
      candidates.push({ oriented, startGap, endGap, meanGap, maxGap, score, routeName: route.name || "" });
    }
  }

  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  if (!best) throw new Error(`No usable OSM route geometry found for ${line.id} (relation ${ROUTE_MASTERS[line.id]})`);
  if (best.startGap > 800 || best.endGap > 800 || best.meanGap > 180 || best.maxGap > 500) {
    throw new Error(
      `OSM geometry for ${line.id} did not align closely enough with the existing stops: ` +
      `endpoints ${Math.round(best.startGap)}/${Math.round(best.endGap)}m, ` +
      `mean stop gap ${Math.round(best.meanGap)}m, max ${Math.round(best.maxGap)}m. ` +
      `Best relation: ${best.routeName}`
    );
  }

  // Preserve the station coordinates exactly; only add the route's track geometry.
  const geometry = best.oriented.map(p => [Number(p[0].toFixed(6)), Number(p[1].toFixed(6))]);
  if (haversine(start, geometry[0]) > 5) geometry.unshift(start);
  if (haversine(end, geometry.at(-1)) > 5) geometry.push(end);
  return { geometry, diagnostics: best };
}

const source = readFileSync(FILE, "utf8");
const first = source.indexOf("{");
const last = source.lastIndexOf("}");
if (first < 0 || last <= first) throw new Error("Could not parse network data file");
const network = JSON.parse(source.slice(first, last + 1));
const stations = new Map(network.stations.map(s => [s.id, s]));

for (const line of network.lines) {
  const relationId = ROUTE_MASTERS[line.id];
  if (!relationId) throw new Error(`No OSM relation configured for ${line.id}`);
  console.log(`Fetching OSM route geometry for line ${line.short} (relation ${relationId})...`);
  const master = await getRouteMaster(relationId);
  const result = bestGeometry(line, master, stations);
  line.geometry = result.geometry;
  console.log(
    `  ${line.id}: ${result.geometry.length} track points; ` +
    `mean station offset ${Math.round(result.diagnostics.meanGap)}m; ` +
    `max ${Math.round(result.diagnostics.maxGap)}m; ` +
    `route ${result.diagnostics.routeName}`
  );
}

if (network.lines.length !== 6 || network.lines.some(line => !Array.isArray(line.geometry) || line.geometry.length < 20)) {
  throw new Error("Not all six Metro do Porto lines received detailed geometry");
}

const output =
  "// Station coordinates are preserved from the existing dataset. Track geometry is derived from OpenStreetMap route relations (ODbL), retrieved via openstreetmap.tools.\n" +
  "window.METRO_NETWORK_DATA = " + JSON.stringify(network, null, 2) + ";\n";
writeFileSync(FILE, output);
console.log("Updated six route geometries. Station records and coordinates were not changed.");
