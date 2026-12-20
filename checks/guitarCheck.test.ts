import assert from 'node:assert/strict';
import test from 'node:test';
import { GuitarCheck } from '../src/audio/guitarCheck.ts';
import type { PitchFrame } from '../src/dsp/types.ts';

function makeFrame(overrides: Partial<PitchFrame> = {}): PitchFrame {
  const rawHz = overrides.rawHz === undefined ? 110 : overrides.rawHz;
  return {
    timeMs: 0,
    rms: 0.15,
    rawHz,
    smoothedHz: rawHz,
    midi: null,
    centsOffset: null,
    label: null,
    confidence: 0.9,
    ...overrides,
  };
}

function centsToHz(baseHz: number, cents: number): number {
  return baseHz * Math.pow(2, cents / 1200);
}

test('latches true after >= 70ms of consecutive clear steady frames and not before', () => {
  const check = new GuitarCheck();
  const threshold = 0.05;

  // 10 ms hop: t = 0..60 ms should stay false, t = 70 ms latches true
  for (let t = 0; t <= 60; t += 10) {
    assert.equal(
      check.push(makeFrame({ timeMs: t, rawHz: 440 }), threshold),
      false,
      `expected false at ${t}ms`,
    );
  }
  assert.equal(check.push(makeFrame({ timeMs: 70, rawHz: 440 }), threshold), true);

  // Also verify ~20 ms and 35 ms (3-frame) hops
  const check20 = new GuitarCheck();
  assert.equal(check20.push(makeFrame({ timeMs: 0, rawHz: 329.63 }), threshold), false);
  assert.equal(check20.push(makeFrame({ timeMs: 20, rawHz: 329.63 }), threshold), false);
  assert.equal(check20.push(makeFrame({ timeMs: 40, rawHz: 329.63 }), threshold), false);
  assert.equal(check20.push(makeFrame({ timeMs: 60, rawHz: 329.63 }), threshold), false);
  assert.equal(check20.push(makeFrame({ timeMs: 80, rawHz: 329.63 }), threshold), true);

  const check35 = new GuitarCheck();
  assert.equal(check35.push(makeFrame({ timeMs: 0, rawHz: 246.94 }), threshold), false);
  assert.equal(check35.push(makeFrame({ timeMs: 35, rawHz: 246.94 }), threshold), false);
  assert.equal(check35.push(makeFrame({ timeMs: 70, rawHz: 246.94 }), threshold), true);
});

test('accepts low guitar strings through E6 including realistic slight tuning slack', () => {
  const frequencies = [
    80.5, // slightly flat E2
    82.41, // E2 (6th string)
    110.0, // A2 (5th string)
    146.83, // D3 (4th string)
    196.0, // G3 (3rd string)
    329.63, // E4 (1st string)
    1318.51, // E6 (24th fret high E)
  ];

  for (const hz of frequencies) {
    const check = new GuitarCheck();
    let passed = false;
    for (let t = 0; t <= 80; t += 10) {
      passed = check.push(makeFrame({ timeMs: t, rawHz: hz, confidence: 0.8 }), 0.04);
    }
    assert.equal(passed, true, `expected frequency ${hz} Hz to latch`);
  }
});

test('tolerates realistic low-string jitter and pluck pitch settle, rejects excessive wobble', () => {
  // Low E2 with ±20 cents jitter frame-to-frame (40c peak-to-peak)
  const jitterCheck = new GuitarCheck();
  const offsets = [20, -20, 15, -18, 12, -10, 5, -5];
  let passed = false;
  for (let i = 0; i < offsets.length; i += 1) {
    passed = jitterCheck.push(
      makeFrame({ timeMs: i * 10, rawHz: centsToHz(82.41, offsets[i]), confidence: 0.72 }),
      0.04,
    );
  }
  assert.equal(passed, true, 'expected low E2 with ±20c jitter to latch');

  // Plucked A2 starting +25 cents sharp and settling smoothly to 0 cents
  const settleCheck = new GuitarCheck();
  const settleOffsets = [25, 20, 15, 10, 6, 3, 1, 0];
  passed = false;
  for (let i = 0; i < settleOffsets.length; i += 1) {
    passed = settleCheck.push(
      makeFrame({ timeMs: i * 10, rawHz: centsToHz(110, settleOffsets[i]) }),
      0.04,
    );
  }
  assert.equal(passed, true, 'expected plucked A2 settling from +25c to latch');

  // Excessive wobble (±35 cents = 70c peak-to-peak) should not latch
  const wobbleCheck = new GuitarCheck();
  for (let i = 0; i < 12; i += 1) {
    const cents = i % 2 === 0 ? 35 : -35;
    assert.equal(
      wobbleCheck.push(makeFrame({ timeMs: i * 10, rawHz: centsToHz(82.41, cents) }), 0.04),
      false,
    );
  }
});

test('rejects silence, holdover smoothedHz frames, and below-threshold rms', () => {
  const check = new GuitarCheck();

  // Silence with rms = 0 even when threshold is 0
  for (let t = 0; t <= 120; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rms: 0, rawHz: 440 }), 0), false);
  }

  // Tracker holdover: rawHz is null while smoothedHz still holds a pitch
  for (let t = 130; t <= 250; t += 10) {
    assert.equal(
      check.push(makeFrame({ timeMs: t, rms: 0.2, rawHz: null, smoothedHz: 440 }), 0.05),
      false,
    );
  }

  // Below rmsThreshold
  for (let t = 260; t <= 380; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rms: 0.049, rawHz: 110 }), 0.05), false);
  }

  // A below-threshold frame mid-streak clears progress
  for (let t = 400; t <= 450; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rms: 0.2, rawHz: 110 }), 0.05), false);
  }
  assert.equal(check.push(makeFrame({ timeMs: 460, rms: 0.02, rawHz: 110 }), 0.05), false);
  // 60ms after reset is not yet enough
  for (let t = 470; t <= 530; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rms: 0.2, rawHz: 110 }), 0.05), false);
  }
  assert.equal(check.push(makeFrame({ timeMs: 540, rms: 0.2, rawHz: 110 }), 0.05), true);

  // Invalid thresholds and non-finite inputs
  const invalidCheck = new GuitarCheck();
  for (let t = 0; t <= 100; t += 10) {
    assert.equal(invalidCheck.push(makeFrame({ timeMs: t, rawHz: 220 }), Number.NaN), false);
    assert.equal(invalidCheck.push(makeFrame({ timeMs: t, rawHz: 220 }), -0.1), false);
    assert.equal(
      invalidCheck.push(makeFrame({ timeMs: t, rms: Number.POSITIVE_INFINITY, rawHz: 220 }), 0.05),
      false,
    );
    assert.equal(
      invalidCheck.push(makeFrame({ timeMs: t, rawHz: Number.NaN }), 0.05),
      false,
    );
  }
});

test('rejects out-of-range frequencies and low confidence frames', () => {
  const outOfRange = [50, 60, 73.42, 77.78, 1396.91, 2000];
  for (const hz of outOfRange) {
    const check = new GuitarCheck();
    for (let t = 0; t <= 120; t += 10) {
      assert.equal(
        check.push(makeFrame({ timeMs: t, rawHz: hz }), 0.05),
        false,
        `expected ${hz} Hz to be rejected`,
      );
    }
  }

  for (const confidence of [0, 0.3, 0.6, 0.64, Number.NaN, 1.2]) {
    const check = new GuitarCheck();
    for (let t = 0; t <= 120; t += 10) {
      assert.equal(
        check.push(makeFrame({ timeMs: t, rawHz: 220, confidence }), 0.05),
        false,
        `expected confidence ${confidence} to be rejected`,
      );
    }
  }
});

test('rejects wild pitch changes, sweeps, and pitch or volume spikes', () => {
  // Alternating semitone jump (E2 <-> F2)
  const altCheck = new GuitarCheck();
  for (let i = 0; i < 12; i += 1) {
    const hz = i % 2 === 0 ? 82.41 : 87.31;
    assert.equal(altCheck.push(makeFrame({ timeMs: i * 10, rawHz: hz }), 0.05), false);
  }

  // Slow continuous pitch sweep (+15c per 10ms frame = +150c over 100ms)
  const sweepCheck = new GuitarCheck();
  for (let i = 0; i <= 10; i += 1) {
    assert.equal(
      sweepCheck.push(makeFrame({ timeMs: i * 10, rawHz: centsToHz(220, i * 15) }), 0.05),
      false,
    );
  }

  // Single-frame octave spike resets streak and requires a fresh 70ms afterwards
  const spikeCheck = new GuitarCheck();
  for (let t = 0; t <= 50; t += 10) {
    assert.equal(spikeCheck.push(makeFrame({ timeMs: t, rawHz: 110 }), 0.05), false);
  }
  assert.equal(spikeCheck.push(makeFrame({ timeMs: 60, rawHz: 220 }), 0.05), false);
  for (let t = 70; t <= 130; t += 10) {
    assert.equal(
      spikeCheck.push(makeFrame({ timeMs: t, rawHz: 110 }), 0.05),
      false,
      `expected false at ${t}ms (only ${t - 70}ms after spike)`,
    );
  }
  assert.equal(spikeCheck.push(makeFrame({ timeMs: 140, rawHz: 110 }), 0.05), true);

  // Isolated loud click / transient spike cannot latch
  const clickCheck = new GuitarCheck();
  assert.equal(clickCheck.push(makeFrame({ timeMs: 0, rms: 0.9, rawHz: 440 }), 0.05), false);
  assert.equal(clickCheck.push(makeFrame({ timeMs: 10, rms: 0.01, rawHz: null }), 0.05), false);
  assert.equal(clickCheck.push(makeFrame({ timeMs: 20, rms: 0.85, rawHz: 220 }), 0.05), false);
});

test('rejects time gaps and non-monotonic timestamps', () => {
  const gapCheck = new GuitarCheck();
  // Build 50 ms of valid frames
  for (let t = 0; t <= 50; t += 10) {
    assert.equal(gapCheck.push(makeFrame({ timeMs: t, rawHz: 196 }), 0.05), false);
  }
  // 50 ms gap resets the streak to t=100
  for (let t = 100; t <= 160; t += 10) {
    assert.equal(gapCheck.push(makeFrame({ timeMs: t, rawHz: 196 }), 0.05), false);
  }
  assert.equal(gapCheck.push(makeFrame({ timeMs: 170, rawHz: 196 }), 0.05), true);

  // Repeated 50 ms gaps never latch
  const sparseCheck = new GuitarCheck();
  for (let t = 0; t <= 300; t += 50) {
    assert.equal(sparseCheck.push(makeFrame({ timeMs: t, rawHz: 196 }), 0.05), false);
  }

  // Duplicate timestamp resets the streak instead of inflating frame count
  const dupCheck = new GuitarCheck();
  assert.equal(dupCheck.push(makeFrame({ timeMs: 0, rawHz: 196 }), 0.05), false);
  assert.equal(dupCheck.push(makeFrame({ timeMs: 35, rawHz: 196 }), 0.05), false);
  assert.equal(dupCheck.push(makeFrame({ timeMs: 35, rawHz: 196 }), 0.05), false);
  assert.equal(dupCheck.push(makeFrame({ timeMs: 70, rawHz: 196 }), 0.05), false);
  assert.equal(dupCheck.push(makeFrame({ timeMs: 105, rawHz: 196 }), 0.05), true);

  // Backwards timestamp resets streak
  const backCheck = new GuitarCheck();
  for (let t = 100; t <= 150; t += 10) {
    assert.equal(backCheck.push(makeFrame({ timeMs: t, rawHz: 196 }), 0.05), false);
  }
  assert.equal(backCheck.push(makeFrame({ timeMs: 50, rawHz: 196 }), 0.05), false);
  assert.equal(backCheck.push(makeFrame({ timeMs: 60, rawHz: 196 }), 0.05), false);
  assert.equal(backCheck.push(makeFrame({ timeMs: 110, rawHz: 196 }), 0.05), false);
});

test('starts a fresh streak when switching from one steady note to another', () => {
  const check = new GuitarCheck();

  // 40 ms of E2, then switch cleanly to steady A2
  for (let t = 0; t <= 30; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rawHz: 82.41 }), 0.05), false);
  }
  for (let t = 40; t <= 100; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rawHz: 110 }), 0.05), false);
  }
  assert.equal(check.push(makeFrame({ timeMs: 110, rawHz: 110 }), 0.05), true);
});

test('latches true until reset and then requires a fresh steady streak', () => {
  const check = new GuitarCheck();

  for (let t = 0; t <= 60; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rawHz: 146.83 }), 0.05), false);
  }
  assert.equal(check.push(makeFrame({ timeMs: 70, rawHz: 146.83 }), 0.05), true);

  // Remains true across silence, noise, out-of-range, and gaps
  assert.equal(check.push(makeFrame({ timeMs: 80, rms: 0, rawHz: null, confidence: 0 }), 0.05), true);
  assert.equal(check.push(makeFrame({ timeMs: 500, rms: 0.01, rawHz: 5000, confidence: 0.1 }), 0.05), true);

  check.reset();

  // Must return false again until a new ~70 ms steady streak arrives
  for (let t = 600; t <= 660; t += 10) {
    assert.equal(check.push(makeFrame({ timeMs: t, rawHz: 146.83 }), 0.05), false);
  }
  assert.equal(check.push(makeFrame({ timeMs: 670, rawHz: 146.83 }), 0.05), true);
});
