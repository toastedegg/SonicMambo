import assert from 'node:assert/strict';
import test from 'node:test';
import {
  centsBetween,
  centsFromNearestMidi,
  frequencyToMidi,
  frequencyToNoteString,
  midiToFrequency,
  midiToNoteLabel,
  noteLabelToFrequency,
  noteLabelToMidi,
} from '../src/utils/noteFromFrequency.ts';

const FLOAT_TOLERANCE = 1e-9;

function assertClose(actual: number, expected: number, message: string, tolerance = FLOAT_TOLERANCE): void {
  assert.ok(
    Number.isFinite(actual) && Math.abs(actual - expected) <= tolerance,
    `${message}: expected ${expected} ± ${tolerance}, got ${actual}`,
  );
}

test('round-trips standard guitar MIDI 40 through 88 across labels and frequencies', () => {
  for (let midi = 40; midi <= 88; midi += 1) {
    const label = midiToNoteLabel(midi);
    assert.ok(label !== null, `MIDI ${midi} should produce a note label`);
    assert.equal(
      noteLabelToMidi(label),
      midi,
      `noteLabelToMidi("${label}") should round-trip to MIDI ${midi}`,
    );

    const freq = midiToFrequency(midi);
    assert.ok(Number.isFinite(freq) && freq > 0, `MIDI ${midi} frequency should be finite and positive, got ${freq}`);

    const labelFreq = noteLabelToFrequency(label);
    assert.ok(labelFreq !== null, `noteLabelToFrequency("${label}") should not be null`);
    assertClose(labelFreq, freq, `noteLabelToFrequency("${label}") should match midiToFrequency(${midi})`);

    assertClose(
      frequencyToMidi(freq),
      midi,
      `frequencyToMidi(${freq}) for ${label} should round-trip to MIDI ${midi}`,
    );
    assert.equal(
      frequencyToNoteString(freq),
      label,
      `frequencyToNoteString(${freq}) for MIDI ${midi} should match "${label}"`,
    );
  }
});

test('maps guitar range endpoints to exact E2 and E6 labels', () => {
  assert.equal(midiToNoteLabel(40), 'E2', 'MIDI 40 should map to E2');
  assert.equal(noteLabelToMidi('E2'), 40, 'E2 should map to MIDI 40');
  assert.equal(frequencyToNoteString(midiToFrequency(40)), 'E2', 'MIDI 40 frequency should format as E2');

  assert.equal(midiToNoteLabel(88), 'E6', 'MIDI 88 should map to E6');
  assert.equal(noteLabelToMidi('E6'), 88, 'E6 should map to MIDI 88');
  assert.equal(frequencyToNoteString(midiToFrequency(88)), 'E6', 'MIDI 88 frequency should format as E6');
});

test('reports signed cents errors at +35, -35, and octave offsets relative to a guitar note', () => {
  const refMidi = 57; // A3 (220 Hz)
  const refHz = noteLabelToFrequency('A3');
  assert.ok(refHz !== null, 'A3 should resolve to a target frequency');

  for (const offset of [35, -35]) {
    const detectedHz = refHz * 2 ** (offset / 1200);
    assertClose(
      centsBetween(detectedHz, refHz),
      offset,
      `centsBetween at ${offset > 0 ? `+${offset}` : offset} cents from A3`,
    );

    const nearest = centsFromNearestMidi(detectedHz);
    assert.ok(nearest !== null, `centsFromNearestMidi should resolve at ${offset} cents from A3`);
    assert.equal(nearest.midi, refMidi, `nearest MIDI at ${offset} cents from A3 should remain ${refMidi}`);
    assertClose(
      nearest.cents,
      offset,
      `centsFromNearestMidi cents at ${offset > 0 ? `+${offset}` : offset} cents from A3`,
    );
  }

  assertClose(centsBetween(refHz * 2, refHz), 1200, 'one octave above A3 should be +1200 cents');
  assertClose(centsBetween(refHz / 2, refHz), -1200, 'one octave below A3 should be -1200 cents');
});
