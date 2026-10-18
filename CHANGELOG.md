# Mitheren change log

Mitheren isn't a git repo yet, so changes made outside normal development are recorded here.
Newest first.

## 2026-10-14: production build fixed
- **Changed:** `package.json` → `devDependencies` gained `"terser": "^5.51.2"` (installed with `npm install -D terser`).
- **Why:** `npm run build` / `vite build` failed with `terser not found` (Vite needs it for minification, and it's an optional dependency since Vite 3).
- **Result:** the build succeeds and writes `dist/` (`index.html`, `assets/index-*.js` ~242 KB, `assets/index-*.css`). Served locally, all three files load. The camera/MIDI behavior wasn't tested headless; check in a real browser with a webcam.
- **Noted, not changed:** `npm audit` reports 2 high-severity vulnerabilities in dependencies. Review with `npm audit` before releasing Mitheren (part of the licensing/release work).
