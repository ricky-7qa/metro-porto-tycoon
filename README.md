# Metro Porto Tycoon

A browser-based Metro Porto management game prototype built with HTML, CSS, JavaScript and Leaflet.

## Run locally

Open `index.html` in a modern browser with an internet connection. The map uses Leaflet and OpenStreetMap tiles.

## Project structure

- `index.html` — page structure and interface elements.
- `styles.css` — all visual styles and responsive layouts.
- `game.js` — game state, map setup, station selection, construction, saving and interface events.
- `data/metro-network.js` — Metro Porto station and line data used by the game.
- `.github/workflows/pages.yml` — deploys the game to GitHub Pages.

## Current prototype

- Interactive map with 85 station records and 6 metro lines.
- Station-by-station construction along Line A.
- Starting balance of €5,000 and a €250 construction cost per station.
- Local browser save using `localStorage`.
- Line visibility controls and responsive mobile layout.

## Publish with GitHub Pages

The GitHub Actions workflow in `.github/workflows/pages.yml` publishes the site after changes are pushed to `main`.

## Notes

This is an evolving prototype. The current economy and passenger count are basic placeholders; the other management tabs are not implemented yet.


## Network data

The station and line network is maintained in `data/metro-network.js` and rendered by `game.js`.

## Track geometry and attribution

The six route paths are reconstructed from mapped OpenStreetMap light-rail/subway track ways, following the existing station order. The 85 station records and their coordinates are preserved.

Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), available under the Open Database License (ODbL).

The network data file is kept as valid JavaScript so the map can initialize correctly.
