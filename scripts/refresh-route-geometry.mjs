import { readFileSync, writeFileSync } from "node:fs";

const FILE = "data/metro-network.js";
const API = "https://openstreetmap.tools/api/route/";
const ROUTE_RELATIONS = {
  MA: 2174525,
  MB: 2904254,
  MC: 6065644,
  MD: 2567504,
  ME: 15866973,
  MF: 2465891,
};

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getRoute(id) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(API + id, {
        headers: {
          accept: "application/json",
          "user-agent": "Metro-Porto-Tycoon/1.0 (OpenStreetMap route geometry import)"
        }
      });
      if (response.status === 404) throw new Error(`OSM route relation ${id} was not found`);
      if (response.status === 429 || response.status >= 500) {
        throw new Error(`Temporary OSM geometry API response: HTTP ${response.status}`);
      }
      if (!response.ok) throw new Error(`HTTP ${response.status} for relation ${id}`);
      return await response.json();
    } catch (error) {
      lastError = error;
      if (/was not found/.test(error.message)) throw error;
      if (attempt < 2) await sleep(2500 * (attempt + 1));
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

function pointToSegment(point, a, b) {
  const rad = Math.PI / 180;
  const cosLat = Math.cos(point[0] * rad);
  const ax = (a[1] - point[1]) * rad * 6371000 * cosLat;
  const ay = (a[0] - point[0]) * rad * 6371000;
  const bx = (b[1] - point[1]) * rad * 6371000 * cosLat;
  const by = (b[0] - point[0]) * rad * 6371000;
  const dx = bx - ax, dy = by - ay;
  const denom = dx * dx + dy * dy;
  const t = denom ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / denom)) : 0;
  const projected = [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t
  ];
  return { distance: Math.hypot(ax + t * dx, ay + t * dy), t, point: projected };
}

function nearestProjection(point, coords) {
  let best = { distance: Infinity, position: 0, point: null };
  for (let i = 1; i < coords.length; i++) {
    const p = pointToSegment(point, coords[i - 1], coords[i]);
    if (p.distance < best.distance) {
      best = { distance: p.distance, position: i - 1 + p.t, point: p.point };
    }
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
  if (feature.geometry.type === "MultiLineString") raw = raw.flat();
  const coords = raw
    .filter(p => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]))
    .map(([lon, lat]) => [lat, lon]);
  return coords.length > 1 ? coords : null;
}

function bestGeometry(line, route, stations) {
  const stops = line.stops.map(stop => stations.get(stop.id));
  if (stops.some(stop => !stop)) throw new Error(`Missing station coordinate for ${line.id}`);
  const stopCoords = stops.map(s => [s.lat, s.lon]);
  const raw = lineGeometry(route);
  if (!raw || raw.length < 20) {
    throw new Error(`OSM route ${ROUTE_RELATIONS[line.id]} has no detailed LineString geometry`);
  }

  const candidates = [];
  for (const reversed of [false, true]) {
    const coords = reversed ? [...raw].reverse() : raw;
    const projections = stopCoords.map(point => nearestProjection(point, coords));
    const ordered = projections.every((p, i) => i === 0 || p.position >= projections[i - 1].position - 0.01);
    if (!ordered) continue;

    const gaps = projections.map(p => p.distance);
    const meanGap = gaps.reduce((sum, n) => sum + n, 0) / gaps.length;
    const maxGap = Math.max(...gaps);
    const score = meanGap * 2 + maxGap;
    candidates.push({ coords, projections, meanGap, maxGap, score, reversed });
  }

  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  if (!best) throw new Error(`OSM route geometry for ${line.id} does not follow the existing station order`);
  if (best.meanGap > 180 || best.maxGap > 500) {
    throw new Error(
      `OSM geometry for ${line.id} does not align closely enough with the existing stations: ` +
      `mean offset ${Math.round(best.meanGap)}m, max offset ${Math.round(best.maxGap)}m`
    );
  }

  const first = best.projections[0];
  const last = best.projections.at(-1);
  const geometry = [first.point];
  for (let i = Math.floor(first.position) + 1; i < Math.ceil(last.position); i++) {
    if (i > 0 && i < best.coords.length - 1) geometry.push(best.coords[i]);
  }
  geometry.push(last.point);

  // The station records and coordinates are not changed. Route endpoints are
  // attached to the existing station coordinates only for a clean map join.
  const exact = [
    stopCoords[0],
    ...geometry.slice(1, -1),
    stopCoords.at(-1)
  ];
  const cleaned = [];
  for (const point of exact) {
    const rounded = [Number(point[0].toFixed(6)), Number(point[1].toFixed(6))];
    if (!cleaned.length || haversine(cleaned.at(-1), rounded) > 1) cleaned.push(rounded);
  }
  return { geometry: cleaned, meanGap: best.meanGap, maxGap: best.maxGap, reversed: best.reversed };
}

const source = readFileSync(FILE, "utf8");
const first = source.indexOf("{");
const last = source.lastIndexOf("}");
if (first < 0 || last <= first) throw new Error("Could not parse network data file");
const network = JSON.parse(source.slice(first, last + 1));
const stations = new Map(network.stations.map(s => [s.id, s]));

for (const line of network.lines) {
  const relationId = ROUTE_RELATIONS[line.id];
  if (!relationId) throw new Error(`No OSM route relation configured for ${line.id}`);
  console.log(`Fetching OSM track geometry for line ${line.short} (relation ${relationId})...`);
  const route = await getRoute(relationId);
  const result = bestGeometry(line, route, stations);
  line.geometry = result.geometry;
  console.log(
    `  ${line.id}: ${result.geometry.length} track points; ` +
    `mean station offset ${Math.round(result.meanGap)}m; ` +
    `max ${Math.round(result.maxGap)}m; ` +
    `direction reversed: ${result.reversed}`
  );
  await sleep(2200);
}

if (network.lines.length !== 6 || network.lines.some(line => !Array.isArray(line.geometry) || line.geometry.length < 20)) {
  throw new Error("Not all six Metro do Porto lines received detailed geometry");
}

const output =
  "// Station coordinates are preserved from the existing dataset. Track geometry is derived from OpenStreetMap route relations (ODbL), retrieved via openstreetmap.tools.\n" +
  "window.METRO_NETWORK_DATA = " + JSON.stringify(network, null, 2) + ";\n";
writeFileSync(FILE, output);
console.log("Updated six route geometries. Station records and coordinates were not changed.");
