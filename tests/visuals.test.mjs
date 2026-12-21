import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const V = require("../visuals.js");

test("semantic zoom maps zoom levels to far, mid and near", () => {
  assert.equal(V.zoomLod(10), "far");
  assert.equal(V.zoomLod(12.9), "far");
  assert.equal(V.zoomLod(13), "mid");
  assert.equal(V.zoomLod(15.1), "mid");
  assert.equal(V.zoomLod(15.2), "near");
  assert.equal(V.zoomLod(17), "near");
  assert.equal(V.zoomLod(undefined), "far");
});

test("offsetLine keeps single lanes in place and puts parallel lanes on both sides", () => {
  const line = [[41.15, -8.61], [41.16, -8.61]]; // norte-sul
  const single = V.offsetLine(line, 30, 0, 1);
  assert.deepEqual(single, line);

  const left = V.offsetLine(line, 30, 0, 2);
  const right = V.offsetLine(line, 30, 1, 2);
  // A linha vai para norte, por isso as pistas ficam a leste e a oeste (lon diferente).
  assert.ok(left[0][1] < line[0][1], "first lane is west of the track");
  assert.ok(right[0][1] > line[0][1], "second lane is east of the track");
  assert.ok(Math.abs(left[0][0] - line[0][0]) < 1e-9, "latitude stays on the same track");
  assert.ok(Math.abs((right[0][1] - line[0][1]) + (left[0][1] - line[0][1])) < 1e-9, "lanes are symmetric");
  assert.equal(V.offsetLine([[1, 2]], 30, 0, 2).length, 1);
});

test("capsuleOrientation picks the dominant axis", () => {
  assert.equal(V.capsuleOrientation([41.15, -8.61], [41.15, -8.60]), "h");
  assert.equal(V.capsuleOrientation([41.15, -8.61], [41.16, -8.61]), "v");
  assert.equal(V.capsuleOrientation(null, null), "h");
});

test("visual occupancy is deterministic, bounded and grows with level", () => {
  const a = V.occupancy("M5726", 1, 2, 1000);
  const b = V.occupancy("M5726", 1, 2, 1000);
  assert.equal(a, b);
  assert.ok(a > 0 && a < 1);
  assert.equal(V.occupancy("M5726", 0, 2, 1000), 0);
  let lowSum = 0, highSum = 0;
  for (let t = 0; t < 24000; t += 2000) {
    lowSum += V.occupancy("M5699", 1, 3, t);
    highSum += V.occupancy("M5699", 6, 20, t);
  }
  assert.ok(highSum > lowSum, "higher level and bigger network mean more passengers");
  for (let i = 0; i < 50; i++) {
    const v = V.occupancy("M" + i, 1 + (i % 5), 1 + i, i * 777);
    assert.ok(v >= 0.05 && v <= 0.99, "occupancy stays in range");
  }
});

test("theme resolves automatic day/night and cycles manually", () => {
  const day = new Date(2026, 5, 21, 12, 0).getTime();
  const night = new Date(2026, 5, 21, 22, 0).getTime();
  const dawn = new Date(2026, 5, 21, 6, 30).getTime();
  assert.equal(V.resolveTheme("auto", day), "light");
  assert.equal(V.resolveTheme("auto", night), "dark");
  assert.equal(V.resolveTheme("auto", dawn), "dark");
  assert.equal(V.resolveTheme("light", night), "light");
  assert.equal(V.resolveTheme("dark", day), "dark");
  assert.equal(V.nextTheme("auto"), "light");
  assert.equal(V.nextTheme("light"), "dark");
  assert.equal(V.nextTheme("dark"), "auto");
  assert.equal(V.themeLabel("auto"), "Automático");
  assert.equal(V.themeLabel("dark"), "Escuro");
});

test("sparkPath builds a valid SVG path", () => {
  assert.equal(V.sparkPath([], 64, 20), "");
  assert.equal(V.sparkPath([5], 64, 20), "M0 10.0 L64.0 10.0");
  const path = V.sparkPath([1, 4, 2, 8], 30, 20);
  assert.match(path, /^M0\.0 20\.0 L10\.0 11\.4 L20\.0 17\.1 L30\.0 0\.0$/);
  assert.equal(V.sparkPath([3, 3, 3], 10, 10), "M0.0 10.0 L5.0 10.0 L10.0 10.0");
});

test("ellipsePoints returns a closed ring around the centre", () => {
  const pts = V.ellipsePoints(41.16, -8.68, 0.8, 0.4, 16);
  assert.equal(pts.length, 16);
  for (const [lat, lon] of pts) {
    assert.ok(lat > 41.15 && lat < 41.17);
    assert.ok(lon > -8.70 && lon < -8.66);
  }
});

test("city data has the Douro, three bridges, parks and landmarks", () => {
  assert.ok(V.CITY.river.points.length >= 8);
  assert.equal(V.CITY.bridges.length, 3);
  const names = V.CITY.bridges.map((b) => b.name).join(" | ");
  assert.match(names, /Arrábida/);
  assert.match(names, /D\. Luís I/);
  assert.match(names, /São João/);
  assert.ok(V.CITY.parks.some((p) => /Parque da Cidade/.test(p.name)));
  assert.ok(V.CITY.parks.some((p) => /Serra do Pilar/.test(p.name)));
  assert.ok(V.CITY.landmarks.length >= 4);
  for (const l of V.CITY.landmarks) assert.ok(V.LANDMARK_ICONS[l.kind], "landmark " + l.name + " has an icon");
  assert.match(V.landmarkSvg("tower"), /^<svg viewBox="0 0 24 24"/);
  assert.match(V.landmarkSvg("nao-existe"), /<path d="/);
});
