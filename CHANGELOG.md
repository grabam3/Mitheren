# Changelog

All notable changes to Mitheren. Newest first. Project planning and backlog live in the QSol vault (`03 Music & Audio/Mitheren/Statuses.md`). This file tracks what changed in the code.

## [Unreleased]

### Added
- **Piano keyboard ROI layout.** Settings → **ROI layout** → **Piano keyboard** arranges the ROIs as piano keys (white and black) in keyboard note order, in place of the 8-box C-major grid. ROIs behave the same as the grid; only the layout and notes differ.
  - **Keys:** *By octaves* (start at C1–C7, 1–7 octaves, or **Auto (fit screen)**, which fits as many octaves as stay playable), or *Full 88 keys* (A0–C8).
  - **Direction:** *Horizontal* (keys side by side) or *Sideways* (keys stacked as long bars, low notes at the bottom, black keys on the left) for wide views.
  - **Size:** Width/Height sliders, **Fit to view**, and drag-to-move / corner-resize of the whole keyboard in Adjust ROIs mode.
  - Black keys are cut out of the white keys' detection areas, so a black-key hit doesn't also trigger the white key under it.
- `src/keyboardLayout.ts`: key geometry (octave ranges, horizontal/sideways layouts), with unit tests in `src/keyboardLayout.test.ts`.
- `MotionDetector.clearROIs()` and optional per-ROI `excludes` areas, which are skipped during motion scoring.

### Changed
- ROI dragging uses pointer events, so it works with touch as well as a mouse.
- The settings panel opens under the ⚙ button and scrolls when it's taller than the screen. It no longer runs off the bottom on mobile or desktop.
- `#app` height uses `100dvh`, so mobile browser toolbars don't cover content.
- Start and Adjust ROIs buttons share one row.

### Known issues
- **Full 88 keys is too small for reliable detection.** The detector analyzes a 160×120 frame, so each white key is about 3 px wide and each black key about 2 px.
- **The ROI overlay and the detector see different areas.** The video uses `object-fit: cover` (cropped on screen), but the detector reads the full camera frame. Wide layouts drift near the edges, most on portrait phones.
- **Keyboard layout settings reset on reload.**
- **The threshold and cooldown dials do nothing.** `recalculateParams()` in `detector.ts` derives threshold and cooldown from the FPS dial too.
- **Dial value readouts (`#fpsValue` etc.) never update.**
- **`npm audit` reported 2 high-severity dependency issues** as of 2026-10-14 (build tooling). Recheck before release.

## 2026-10-14: production build fixed
- **Changed:** `package.json` → `devDependencies` gained `"terser": "^5.51.2"` (installed with `npm install -D terser`).
- **Why:** `npm run build` / `vite build` failed with `terser not found` (Vite needs it for minification, and it's an optional dependency since Vite 3).
- **Result:** the build succeeds and writes `dist/` (`index.html`, `assets/index-*.js` ~242 KB, `assets/index-*.css`).
- **Noted, not changed:** `npm audit` reports 2 high-severity vulnerabilities in dependencies. Review before releasing.
