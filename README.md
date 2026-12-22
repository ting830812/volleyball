# Volleyball 3D Rally Replay (排球 3D 軌跡重播)

Interactive 3D volleyball rally visualizer built with Three.js + Vite.

## Features
- **17 Sets / 778 Rallies** across 3 match days (`11/26`, `12/3`, `12/10`)
- **3 Camera Modes**:
  - Free Orbit (`1`): Mouse drag to orbit, right-drag to pan, scroll to zoom, 5 quick presets (`R` resets)
  - Auto-Follow Ball (`2`): Smoothly tracks the ball with mouse orbit/zoom offset
  - Player POV (`3` or click any player on court): 1st-person eye cam & 3rd-person over-the-shoulder cam
- **Dual Timeline Controls**: Single-rally touch scrubber (with event markers, slow-motion `0.25x–1.5x`, `Space` play/pause) + full-set multi-rally timeline bar

## Local Development
```bash
npm install
npm run dev
```

## Adding New Match Dates / Sets
Drop any new set JSON file (matching `schemaVersion: 1`) into `src/data/sets/` (e.g. `2026-12-17-set1.json`) and push to `main` — it will be automatically detected and deployed to GitHub Pages.
