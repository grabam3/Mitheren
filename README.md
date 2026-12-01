# Mitheren

Play a keyboard drawn on any flat surface, using a webcam.

Mitheren watches regions of your camera image (ROIs) and gives each one a note. When something moves inside a region, such as a hand or a stick, it plays that note on a built-in synth in the browser. Draw or tape out keys on a table, line the regions up with them, and play. Or play the regions in the air.

There are two ROI layouts:

- **Grid:** 8 boxes, one per note of a C major scale (C4 to C5). Each box can be moved and resized on its own.
- **Piano keyboard:** the ROIs are shaped and ordered like piano keys, white and black, one or more octaves. The whole keyboard moves and scales as one piece.

## Use it

1. Open the app in a desktop browser and allow camera access when asked.
2. Click **⚙** to show the controls, then **Start**.
3. Click **Adjust ROIs** to move or resize the regions so they sit over your keys (drag a box to move it; drag its bottom-right corner to resize).
4. Optional: pick a layout under **ROI layout** (see below).
5. Tune the dials:
   - **FPS**: how often the camera is checked.
   - **Threshold**: how much movement counts as a hit.
   - **Cooldown**: how long a region waits before it can play again.
6. Click **Start** again (it reads **Stop** while running) to stop playback and release the camera.

### Piano keyboard layout

Choose **ROI layout → Piano keyboard**, then set:

- **Direction**
  - **Horizontal:** keys side by side, low notes on the left.
  - **Sideways:** the keyboard turned 90°. Keys are long bars stacked top to bottom, low notes at the bottom, black keys on the left. Good for wide camera views.
- **Keys**
  - **By octaves:** pick the starting C (C1–C7) and the number of octaves (1–7). **Auto (fit screen)** picks as many octaves as fit while keys stay large enough to play.
  - **Full 88 keys:** A0 to C8. See the known issues before using this.
- **Width / Height:** scale the keyboard. **Fit to view** resets its size and position.

In **Adjust ROIs** mode, drag inside the keyboard to move it, or drag its bottom-right corner to resize it. Black keys are cut out of the white keys' detection areas, so a hit on a black key doesn't also play the white key underneath.

## Requirements

- A browser with a webcam. Built for desktop browsers. Dragging ROIs supports touch, but mobile use is still being tested.
- The page must be served over **HTTPS** (or `localhost`); browsers only allow camera access on secure pages.
- Sound plays in the browser. Mitheren doesn't send MIDI to external devices.

## Known issues

See the **Known issues** list in [CHANGELOG.md](CHANGELOG.md).

## Develop

```bash
npm install
npm run dev      # HTTPS dev server (self-signed certificate)
npm test         # unit tests (vitest)
npm run build    # production build in dist/
```

## License

MIT. See [LICENSE](LICENSE). Open-source packages included in the build are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
