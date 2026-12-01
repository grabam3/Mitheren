/**
 * Pure geometry for piano-key-shaped ROI layouts. All coordinates are
 * normalized (0–1) relative to the camera view, matching ROIBox.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface KeyRect extends Rect {
  midiNote: number;
  noteName: string;
  octave: number;
  isBlack: boolean;
  /** Areas inside this key's bounding box that belong to another key (black keys over a white key). */
  excludes: Rect[];
}

/**
 * horizontal: keys side by side, low notes on the left, black keys at the top.
 * sideways:   the keyboard turned 90°, keys are long bars stacked top to bottom,
 *             low notes at the bottom, black keys on the left. Each key spans the
 *             width of the view, which suits wide (landscape) camera views.
 */
export type KeyboardOrientation = 'horizontal' | 'sideways';

export const PIANO_MIN_MIDI = 21;  // A0
export const PIANO_MAX_MIDI = 108; // C8

const NOTE_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);

/** Black key width and height as fractions of a white key's width and the frame height. */
export const BLACK_KEY_WIDTH_RATIO = 0.6;
export const BLACK_KEY_HEIGHT_RATIO = 0.62;

export function isBlackKey(midiNote: number): boolean {
  return BLACK_PITCH_CLASSES.has(((midiNote % 12) + 12) % 12);
}

export function noteName(midiNote: number): string {
  return NOTE_NAMES[midiNote % 12];
}

export function noteOctave(midiNote: number): number {
  return Math.floor(midiNote / 12) - 1;
}

/**
 * MIDI range for `count` octaves starting at C{startOctave}, including the top C
 * (so 1 octave = C4..C5 = 8 white keys, same as the grid's C-major set).
 * Clamped to the 88-key piano range.
 */
export function octaveRange(startOctave: number, count: number): { min: number; max: number } {
  const lowC = (startOctave + 1) * 12;
  const min = Math.max(PIANO_MIN_MIDI, lowC);
  const max = Math.min(PIANO_MAX_MIDI, lowC + Math.max(1, count) * 12);
  return { min, max };
}

export function fullPianoRange(): { min: number; max: number } {
  return { min: PIANO_MIN_MIDI, max: PIANO_MAX_MIDI };
}

/**
 * Lay out keys for MIDI notes min..max inside `frame`. White keys share the
 * keyboard's length equally; black keys straddle the boundary between
 * neighbours and are clipped to the frame at the edges.
 */
export function buildKeyboardLayout(
  minMidi: number,
  maxMidi: number,
  frame: Rect,
  orientation: KeyboardOrientation = 'horizontal'
): KeyRect[] {
  // Lay out horizontally in a unit square, then map into the frame.
  const unit = buildHorizontalLayout(minMidi, maxMidi, { x: 0, y: 0, w: 1, h: 1 });
  const place = (r: Rect): Rect =>
    orientation === 'sideways'
      ? {
          // along-the-keyboard (unit x) runs bottom→top, key depth (unit y) runs left→right
          x: frame.x + r.y * frame.w,
          y: frame.y + (1 - r.x - r.w) * frame.h,
          w: r.h * frame.w,
          h: r.w * frame.h,
        }
      : { x: frame.x + r.x * frame.w, y: frame.y + r.y * frame.h, w: r.w * frame.w, h: r.h * frame.h };

  return unit.map((key) => ({ ...key, ...place(key), excludes: key.excludes.map(place) }));
}

function buildHorizontalLayout(minMidi: number, maxMidi: number, frame: Rect): KeyRect[] {
  if (minMidi > maxMidi) throw new Error('minMidi must be <= maxMidi');

  let whiteCount = 0;
  for (let n = minMidi; n <= maxMidi; n++) if (!isBlackKey(n)) whiteCount++;
  if (whiteCount === 0) whiteCount = 1; // degenerate range of a single black key

  const whiteW = frame.w / whiteCount;
  const blackW = whiteW * BLACK_KEY_WIDTH_RATIO;
  const blackH = frame.h * BLACK_KEY_HEIGHT_RATIO;
  const frameRight = frame.x + frame.w;

  const keys: KeyRect[] = [];
  let whiteIndex = 0;

  for (let n = minMidi; n <= maxMidi; n++) {
    const base = { midiNote: n, noteName: noteName(n), octave: noteOctave(n), excludes: [] as Rect[] };

    if (isBlackKey(n)) {
      const centre = frame.x + whiteIndex * whiteW;
      const left = Math.max(frame.x, centre - blackW / 2);
      const right = Math.min(frameRight, centre + blackW / 2);
      keys.push({ ...base, isBlack: true, x: left, y: frame.y, w: Math.max(0, right - left), h: blackH });
    } else {
      keys.push({ ...base, isBlack: false, x: frame.x + whiteIndex * whiteW, y: frame.y, w: whiteW, h: frame.h });
      whiteIndex++;
    }
  }

  // Cut black keys out of the white keys they overlap, so a hand on a black
  // key doesn't also trigger the white keys underneath it.
  const blacks = keys.filter((k) => k.isBlack && k.w > 0);
  for (const white of keys) {
    if (white.isBlack) continue;
    for (const black of blacks) {
      const left = Math.max(white.x, black.x);
      const right = Math.min(white.x + white.w, black.x + black.w);
      if (right > left) white.excludes.push({ x: left, y: black.y, w: right - left, h: black.h });
    }
  }

  return keys;
}
