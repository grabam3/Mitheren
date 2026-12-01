import { describe, it, expect } from 'vitest';
import { buildKeyboardLayout, octaveRange, fullPianoRange, isBlackKey } from './keyboardLayout';

const frame = { x: 0, y: 0.5, w: 1, h: 0.5 };

describe('octaveRange', () => {
  it('spans C{start} to the C above the last octave', () => {
    expect(octaveRange(4, 1)).toEqual({ min: 60, max: 72 });
    expect(octaveRange(3, 2)).toEqual({ min: 48, max: 72 });
  });

  it('clamps to the 88-key range', () => {
    expect(octaveRange(0, 1).min).toBe(21);
    expect(octaveRange(7, 3).max).toBe(108);
  });
});

describe('buildKeyboardLayout', () => {
  it('one octave has 8 white + 5 black keys filling the frame', () => {
    const keys = buildKeyboardLayout(60, 72, frame);
    expect(keys).toHaveLength(13);
    const whites = keys.filter((k) => !k.isBlack);
    expect(whites).toHaveLength(8);
    const last = whites[whites.length - 1];
    expect(last.x + last.w).toBeCloseTo(1);
  });

  it('full piano has 52 white and 36 black keys', () => {
    const { min, max } = fullPianoRange();
    const keys = buildKeyboardLayout(min, max, frame);
    expect(keys.filter((k) => !k.isBlack)).toHaveLength(52);
    expect(keys.filter((k) => k.isBlack)).toHaveLength(36);
  });

  it('black keys sit inside the frame and are shorter than white keys', () => {
    for (const k of buildKeyboardLayout(21, 108, frame).filter((k) => k.isBlack)) {
      expect(k.x).toBeGreaterThanOrEqual(frame.x);
      expect(k.x + k.w).toBeLessThanOrEqual(frame.x + frame.w + 1e-9);
      expect(k.h).toBeLessThan(frame.h);
    }
  });

  it('white keys exclude the black keys overlapping them', () => {
    const keys = buildKeyboardLayout(60, 72, frame);
    const c = keys.find((k) => k.midiNote === 60)!;
    const e = keys.find((k) => k.midiNote === 64)!;
    const f = keys.find((k) => k.midiNote === 65)!;
    expect(c.excludes).toHaveLength(1); // C♯ on its right
    expect(e.excludes).toHaveLength(1); // D♯ on its left
    expect(f.excludes).toHaveLength(1); // F♯ on its right
    const d = keys.find((k) => k.midiNote === 62)!;
    expect(d.excludes).toHaveLength(2);
  });

  it('identifies black keys by pitch class', () => {
    expect([61, 63, 66, 68, 70].every(isBlackKey)).toBe(true);
    expect([60, 62, 64, 65, 67, 69, 71].some(isBlackKey)).toBe(false);
  });
});

describe('sideways orientation', () => {
  const view = { x: 0, y: 0, w: 1, h: 1 };
  const keys = buildKeyboardLayout(60, 72, view, 'sideways');

  it('stacks white keys top to bottom with the lowest note at the bottom', () => {
    const whites = keys.filter((k) => !k.isBlack);
    const c4 = whites[0];
    const c5 = whites[whites.length - 1];
    expect(c4.y + c4.h).toBeCloseTo(1);
    expect(c5.y).toBeCloseTo(0);
    for (const k of whites) expect(k.w).toBeCloseTo(1); // full width bars
  });

  it('puts black keys on the left and keeps excludes inside their white key', () => {
    for (const k of keys.filter((k) => k.isBlack)) expect(k.x).toBeCloseTo(0);
    for (const white of keys.filter((k) => !k.isBlack)) {
      for (const e of white.excludes) {
        expect(e.y).toBeGreaterThanOrEqual(white.y - 1e-9);
        expect(e.y + e.h).toBeLessThanOrEqual(white.y + white.h + 1e-9);
      }
    }
  });
});

