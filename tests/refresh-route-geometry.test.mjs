import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { formatNetworkData } from "../scripts/refresh-route-geometry.mjs";

const sample = {
  stations: [
    { id: "M5726", name: "Trindade", lat: 41.1523, lon: -8.6099, routes: ["MA"] },
  ],
  lines: [],
};

test("formatNetworkData writes a valid JS file with a real newline", () => {
  const output = formatNetworkData(sample);
  const lines = output.split("\n");

  // A comment line, then the data assignment on its own line.
  assert.match(lines[0], /^\/\/ /);
  assert.match(lines[1], /^window\.METRO_NETWORK_DATA = \{/);
  assert.ok(output.endsWith(";\n"), "output must end with a real newline");
  assert.ok(!output.includes("\\n"), "output must not contain a literal backslash-n");
});

test("formatted output loads the network data in a browser-like global", () => {
  const output = formatNetworkData(sample);
  const window = {};

  vm.runInNewContext(output, { window });

  assert.deepEqual(JSON.parse(JSON.stringify(window.METRO_NETWORK_DATA)), sample);
});
