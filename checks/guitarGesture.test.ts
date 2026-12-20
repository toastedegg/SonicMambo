import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { GuitarGesture } from '../src/audio/guitarGesture.ts';

function feedRange(
  gesture: GuitarGesture,
  midi: number | null,
  startMs: number,
  endMs: number,
  stepMs = 20,
): number[] {
  const firedAt: number[] = [];
  for (let t = startMs; t <= endMs; t += stepMs) {
    if (gesture.push(midi, t)) {
      firedAt.push(t);
    }
  }
  return firedAt;
}

describe('GuitarGesture', () => {
  it('detects broken E minor chord with fractional MIDI drift and fires once', () => {
    const gesture = new GuitarGesture();

    // E2 with slight tuning drift, stable at t=80 (0 -> 80)
    assert.equal(gesture.push(39.7, 0), false);
    assert.equal(gesture.push(40.1, 20), false);
    assert.equal(gesture.push(40.3, 40), false);
    assert.equal(gesture.push(39.9, 60), false);
    assert.equal(gesture.push(40.0, 80), false);

    // Gap before G2
    assert.deepEqual(feedRange(gesture, null, 100, 200), []);

    // G2 with slight drift, stable at t=300 (220 -> 300)
    assert.equal(gesture.push(42.7, 220), false);
    assert.equal(gesture.push(43.2, 240), false);
    assert.equal(gesture.push(43.4, 260), false);
    assert.equal(gesture.push(43.0, 280), false);
    assert.equal(gesture.push(42.9, 300), false);

    // B2 with slight drift, stable at t=400 (320 -> 400 -> 80ms)
    assert.equal(gesture.push(46.6, 320), false);
    assert.equal(gesture.push(47.1, 340), false);
    assert.equal(gesture.push(47.4, 360), false);
    assert.equal(gesture.push(47.0, 380), false);
    assert.equal(gesture.push(46.9, 390), true);

    // Continuing to hold B2 must not fire again
    assert.deepEqual(feedRange(gesture, 47.0, 410, 600), []);
  });

  it('allows ringing previous note before next chord note', () => {
    const gesture = new GuitarGesture();
    assert.deepEqual(feedRange(gesture, 40, 0, 300), []);
    assert.deepEqual(feedRange(gesture, 43, 320, 600), []);
    assert.deepEqual(feedRange(gesture, 47, 620, 720), [700]);
  });

  it('requires release before firing again, and supports reset()', () => {
    const gesture = new GuitarGesture();
    feedRange(gesture, 40, 0, 80);
    feedRange(gesture, 43, 100, 180);
    assert.deepEqual(feedRange(gesture, 47, 200, 280), [280]);

    // Without release, replaying the chord does not fire
    feedRange(gesture, 40, 300, 380);
    feedRange(gesture, 43, 400, 480);
    assert.deepEqual(feedRange(gesture, 47, 500, 580), []);

    // Brief dropout (<80ms) followed by B2 does not count as release
    assert.equal(gesture.push(null, 600), false);
    assert.equal(gesture.push(null, 640), false);
    assert.equal(gesture.push(47, 660), false);

    // Sustained silence releases and allows repetition
    assert.deepEqual(feedRange(gesture, null, 700, 820), []);
    feedRange(gesture, 40, 840, 920);
    feedRange(gesture, 43, 940, 1020);
    assert.deepEqual(feedRange(gesture, 47, 1040, 1120), [1120]);

    // reset() immediately re-arms and clears clock state
    gesture.reset();
    feedRange(gesture, 40, 0, 80);
    feedRange(gesture, 43, 100, 180);
    assert.deepEqual(feedRange(gesture, 47, 200, 280), [280]);
  });

  it('rejects notes held shorter than ~70ms', () => {
    const gesture = new GuitarGesture();
    assert.deepEqual(feedRange(gesture, 40, 0, 50, 10), []);
    assert.deepEqual(feedRange(gesture, 43, 60, 110, 10), []);
    assert.deepEqual(feedRange(gesture, 47, 120, 170, 10), []);

    gesture.reset();
    feedRange(gesture, 40, 0, 80);
    feedRange(gesture, 43, 100, 180);
    assert.deepEqual(feedRange(gesture, 47, 200, 260, 20), []);
  });

  it('tolerates short dropouts mid-note and resets note hold on long dropouts', () => {
    const gesture = new GuitarGesture();

    // E2 with a 40ms dropout (<= 80ms) still confirms at t=80
    assert.equal(gesture.push(40, 0), false);
    assert.equal(gesture.push(40, 20), false);
    assert.equal(gesture.push(null, 40), false);
    assert.equal(gesture.push(40, 60), false);
    assert.equal(gesture.push(40, 80), false);

    // G2 with a 40ms dropout confirms at t=180
    assert.equal(gesture.push(43, 100), false);
    assert.equal(gesture.push(null, 120), false);
    assert.equal(gesture.push(null, 140), false);
    assert.equal(gesture.push(43, 160), false);
    assert.equal(gesture.push(43, 180), false);

    // B2 with a long dropout (120ms > 80ms) restarts B2's hold timer
    assert.equal(gesture.push(47, 200), false);
    assert.equal(gesture.push(47, 220), false);
    assert.equal(gesture.push(null, 240), false);
    assert.equal(gesture.push(null, 320), false);
    assert.equal(gesture.push(47, 340), false);
    assert.equal(gesture.push(47, 380), false); // only 40ms since restart
    assert.equal(gesture.push(47, 400), false); // only 60ms since restart
    assert.equal(gesture.push(47, 420), true); // 80ms since restart
  });

  it('times out after 3s and accepts a fresh sequence afterwards', () => {
    const gesture = new GuitarGesture();
    feedRange(gesture, 40, 0, 80);
    feedRange(gesture, 43, 1000, 1080);

    // Exceeds 3000ms from sequence start (t=0)
    assert.deepEqual(feedRange(gesture, 47, 2980, 3060), []);

    // A fresh chord after timeout succeeds
    feedRange(gesture, 40, 3200, 3280);
    feedRange(gesture, 43, 3300, 3380);
    assert.deepEqual(feedRange(gesture, 47, 3400, 3480), [3480]);
  });

  it('rejects wrong notes, wrong order, and ambiguous midpoints', () => {
    const wrongNote = new GuitarGesture();
    feedRange(wrongNote, 40, 0, 80);
    feedRange(wrongNote, 43, 100, 180);
    assert.equal(wrongNote.push(42, 200), false); // F#2 breaks sequence
    assert.deepEqual(feedRange(wrongNote, 47, 220, 320), []);

    const wrongOrder = new GuitarGesture();
    feedRange(wrongOrder, 40, 0, 80);
    feedRange(wrongOrder, 47, 100, 180);
    assert.deepEqual(feedRange(wrongOrder, 43, 200, 300), []);

    const backToE2 = new GuitarGesture();
    feedRange(backToE2, 40, 0, 80);
    feedRange(backToE2, 43, 100, 180);
    assert.equal(backToE2.push(40, 200), false);
    assert.deepEqual(feedRange(backToE2, 47, 220, 320), []);

    const midpoint = new GuitarGesture();
    assert.deepEqual(feedRange(midpoint, 40.5, 0, 100), []);
    assert.deepEqual(feedRange(midpoint, 43, 120, 200), []);
    assert.deepEqual(feedRange(midpoint, 47, 220, 300), []);
  });

  it('rejects noise, non-finite values, and single held tones', () => {
    const gesture = new GuitarGesture();
    const noise = [35, 52, 40, 61, 43, 28, 47, Number.NaN, Number.POSITIVE_INFINITY, 40, 43, 47];
    noise.forEach((midi, idx) => {
      assert.equal(gesture.push(midi, idx * 20), false);
    });

    for (const pitch of [40, 43, 47]) {
      gesture.reset();
      assert.deepEqual(feedRange(gesture, pitch, 0, 2000), []);
    }
  });

  it('rejects backward and non-finite timestamps', () => {
    const gesture = new GuitarGesture();
    feedRange(gesture, 40, 0, 80);
    feedRange(gesture, 43, 100, 180);
    assert.equal(gesture.push(47, 150), false); // backward time resets progress
    assert.deepEqual(feedRange(gesture, 47, 200, 300), []);

    // Backward time mid-note prevents accumulating prior duration
    gesture.reset();
    assert.equal(gesture.push(40, 100), false);
    assert.equal(gesture.push(40, 140), false);
    assert.equal(gesture.push(40, 120), false); // backward reset
    assert.equal(gesture.push(40, 180), false); // new hold starts at 180
    feedRange(gesture, 43, 200, 280);
    assert.deepEqual(feedRange(gesture, 47, 300, 380), []);

    // Non-finite timestamp resets
    gesture.reset();
    feedRange(gesture, 40, 0, 80);
    assert.equal(gesture.push(43, Number.NaN), false);
    feedRange(gesture, 43, 100, 180);
    assert.deepEqual(feedRange(gesture, 47, 200, 280), []);
  });
});
