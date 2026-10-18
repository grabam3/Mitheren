# Mitheren

Play a keyboard drawn on any flat surface, using a webcam.

Mitheren watches 8 regions of your camera image, one for each note of a C major scale (C4 to C5). When something moves inside a region, such as a hand or a stick, it plays that note on a built-in synth in the browser. Draw or tape out 8 "keys" on a table, line the regions up with them, and play.

## Use it

1. Open the app in a desktop browser and allow camera access when asked.
2. Click **⚙** to show the controls, then **Start**.
3. Click **Adjust ROIs** to move or resize the regions so they sit over your keys (drag a box to move it; drag its bottom-right corner to resize).
4. Tune the dials:
   - **FPS**: how often the camera is checked.
   - **Threshold**: how much movement counts as a hit.
   - **Cooldown**: how long a region waits before it can play again.
5. Click **Start** again (it reads **Stop** while running) to stop playback and release the camera.

## Requirements

- A **desktop browser** with a webcam. Mobile and touch screens aren't supported yet.
- The page must be served over **HTTPS** (or `localhost`); browsers only allow camera access on secure pages.
- Sound plays in the browser. Mitheren doesn't send MIDI to external devices.

## Develop

```bash
npm install
npm run dev      # HTTPS dev server (self-signed certificate)
npm test         # unit tests (vitest)
npm run build    # production build in dist/
```

## License

MIT. See [LICENSE](LICENSE). Open-source packages included in the build are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
