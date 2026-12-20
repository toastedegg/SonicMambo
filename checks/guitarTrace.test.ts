import assert from 'node:assert/strict';
import test from 'node:test';
import { GuitarTrace } from '../src/audio/guitarTrace.ts';

function makeSine(length: number, freq: number, sampleRate: number, amplitude = 1, phase = 0): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    out[i] = amplitude * Math.sin(phase + (2 * Math.PI * freq * i) / sampleRate);
  }
  return out;
}

function makeAsymmetricPluck(
  length: number,
  freq: number,
  sampleRate: number,
  amplitude = 0.8,
): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / sampleRate;
    const fundamental = Math.sin(2 * Math.PI * freq * t);
    const second = 0.45 * Math.sin(4 * Math.PI * freq * t + 0.4);
    const third = 0.2 * Math.sin(6 * Math.PI * freq * t - 0.3);
    out[i] = (fundamental + second + third) * (amplitude / 1.45);
  }
  return out;
}

function countRisingZeroCrossings(samples: Float32Array): number {
  let count = 0;
  for (let i = 1; i < samples.length; i += 1) {
    if (samples[i - 1] < 0 && samples[i] >= 0) {
      count += 1;
    }
  }
  return count;
}

function peakAmplitude(samples: Float32Array): number {
  let peak = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) {
      peak = abs;
    }
  }
  return peak;
}

function maxAbsDiff(a: Float32Array, b: Float32Array): number {
  assert.equal(a.length, b.length);
  let max = 0;
  for (let i = 0; i < a.length; i += 1) {
    const diff = Math.abs(a[i] - b[i]);
    if (diff > max) {
      max = diff;
    }
  }
  return max;
}

test('returns silence initially and for silent input across arbitrary buffer lengths', () => {
  const trace = new GuitarTrace();

  for (const len of [0, 1, 64, 512, 1024]) {
    const out = new Float32Array(len);
    out.fill(0.5);
    trace.read(out);
    for (let i = 0; i < len; i += 1) {
      assert.equal(out[i], 0, `expected initial silence at index ${i} for length ${len}`);
    }
  }

  trace.push(new Float32Array(2048), 48000);
  const out = new Float32Array(512);
  out.fill(-0.25);
  trace.read(out);
  for (let i = 0; i < out.length; i += 1) {
    assert.equal(out[i], 0, `expected pushed silence at index ${i}`);
  }
});

test('captures a 16ms window at 44.1 kHz and 48 kHz with a bounded ~40ms history', () => {
  for (const sampleRate of [44100, 48000]) {
    const trace = new GuitarTrace();
    const expectedDisplay = Math.round(sampleRate * 0.016);
    const freq = 250; // 4.0 cycles in 16 ms
    const totalSamples = Math.round(sampleRate * 0.06); // > 40 ms
    const signal = makeSine(totalSamples, freq, sampleRate, 0.7);
    trace.push(signal, sampleRate);

    const outExact = new Float32Array(expectedDisplay);
    trace.read(outExact);

    // Rising zero-crossing trigger aligns start near 0 and rising
    assert.ok(outExact[0] >= 0 && outExact[0] < 0.08, `sampleRate ${sampleRate}: start=${outExact[0]}`);
    assert.ok(outExact[1] > outExact[0], `sampleRate ${sampleRate}: waveform should rise after trigger`);

    // 250 Hz over 16 ms = 4 full cycles (3 or 4 internal rising crossings after index 0)
    const crossings = countRisingZeroCrossings(outExact);
    assert.ok(
      crossings >= 3 && crossings <= 4,
      `sampleRate ${sampleRate}: expected ~4 cycles, got ${crossings} crossings`,
    );

    // Arbitrary output lengths represent the same 16 ms duration
    const outResampled = new Float32Array(1024);
    trace.read(outResampled);
    assert.equal(countRisingZeroCrossings(outResampled), crossings);
    assert.ok(Math.abs(peakAmplitude(outResampled) - 0.7) < 0.02);
  }

  // Verify rolling window drops data older than ~40 ms
  const trace = new GuitarTrace();
  const sampleRate = 48000;
  trace.push(makeSine(2000, 440, sampleRate, 0.9), sampleRate);
  trace.push(new Float32Array(Math.round(sampleRate * 0.045)), sampleRate); // 45 ms of silence
  const out = new Float32Array(768);
  trace.read(out);
  assert.equal(peakAmplitude(out), 0, 'old signal beyond ~40 ms must be dropped');
});

test('reset drops stale data and allows clean subsequent capture', () => {
  const trace = new GuitarTrace();
  const sampleRate = 48000;

  trace.push(makeSine(2400, 330, sampleRate, 0.8), sampleRate);
  const before = new Float32Array(512);
  trace.read(before);
  assert.ok(peakAmplitude(before) > 0.7);

  trace.reset();
  const afterReset = new Float32Array(512);
  afterReset.fill(1);
  trace.read(afterReset);
  assert.equal(peakAmplitude(afterReset), 0, 'reset must clear all stale waveform data');

  // Fresh push after reset works normally
  trace.push(makeSine(2400, 220, sampleRate, 0.3), sampleRate);
  const afterNew = new Float32Array(768);
  trace.read(afterNew);
  assert.ok(Math.abs(peakAmplitude(afterNew) - 0.3) < 0.01);
});

test('preserves signed waveform shape including asymmetric harmonics', () => {
  const trace = new GuitarTrace();
  const sampleRate = 48000;
  const displayLen = Math.round(sampleRate * 0.016);
  const signal = makeAsymmetricPluck(sampleRate / 10, 220, sampleRate, 0.8);
  trace.push(signal, sampleRate);

  const out = new Float32Array(displayLen);
  trace.read(out);

  // Confirm exact un-distorted slice from the real input buffer
  let matchedOffset = -1;
  for (
    let offset = signal.length - Math.round(sampleRate * 0.04);
    offset <= signal.length - displayLen;
    offset += 1
  ) {
    if (out[0] === signal[offset] && out[1] === signal[offset + 1] && out[10] === signal[offset + 10]) {
      matchedOffset = offset;
      break;
    }
  }
  assert.ok(matchedOffset >= 0, 'output must match an exact contiguous slice of the input signal');
  const expectedSlice = signal.subarray(matchedOffset, matchedOffset + displayLen);
  assert.equal(maxAbsDiff(out, expectedSlice), 0, 'waveform samples must match input verbatim');

  // Check trigger is a genuine rising zero crossing
  assert.ok(signal[matchedOffset - 1] < 0 && signal[matchedOffset] >= 0);

  // Ensure both positive and negative lobes exist (signed waveform preserved)
  let minVal = 0;
  let maxVal = 0;
  for (let i = 0; i < out.length; i += 1) {
    if (out[i] < minVal) minVal = out[i];
    if (out[i] > maxVal) maxVal = out[i];
  }
  assert.ok(minVal < -0.3 && maxVal > 0.3);
});

test('shows pitch-dependent cycle counts inside the 16ms window', () => {
  const sampleRate = 44100;
  const frequencies = [110, 220, 440, 660];
  const counts: number[] = [];

  for (const freq of frequencies) {
    const trace = new GuitarTrace();
    trace.push(makeSine(Math.round(sampleRate * 0.05), freq, sampleRate, 0.6), sampleRate);
    const out = new Float32Array(512);
    trace.read(out);
    counts.push(countRisingZeroCrossings(out));
  }

  for (let i = 1; i < counts.length; i += 1) {
    assert.ok(
      counts[i] > counts[i - 1],
      `higher pitch ${frequencies[i]} Hz (${counts[i]}) should show more cycles than ${frequencies[i - 1]} Hz (${counts[i - 1]})`,
    );
  }

  // Approximate expected rising crossings inside 16ms (minus the trigger crossing at index 0)
  for (let i = 0; i < frequencies.length; i += 1) {
    const expected = frequencies[i] * 0.016 - 1;
    assert.ok(
      Math.abs(counts[i] - expected) <= 1,
      `freq ${frequencies[i]} Hz: expected ~${expected.toFixed(2)} internal crossings, got ${counts[i]}`,
    );
  }
});

test('preserves input amplitude across quiet and loud levels', () => {
  const sampleRate = 48000;
  for (const amp of [0.05, 0.25, 0.6, 0.95]) {
    const trace = new GuitarTrace();
    trace.push(makeSine(2400, 330, sampleRate, amp), sampleRate);
    const out = new Float32Array(768);
    trace.read(out);
    const measured = peakAmplitude(out);
    assert.ok(Math.abs(measured - amp) <= 0.005, `expected peak ${amp}, got ${measured}`);
  }
});

test('stabilizes repeating waveform across consecutive chunks of arbitrary size', () => {
  const trace = new GuitarTrace();
  const sampleRate = 48000;
  const freq = 250; // exact integer period of 192 samples at 48 kHz
  const chunkSize = 137; // deliberately non-multiple of period
  const totalSamples = 4000;
  const full = makeSine(totalSamples, freq, sampleRate, 0.75);
  const out = new Float32Array(768);
  let reference: Float32Array | null = null;

  for (let offset = 0; offset + chunkSize <= totalSamples; offset += chunkSize) {
    trace.push(full.subarray(offset, offset + chunkSize), sampleRate);
    if (offset + chunkSize >= Math.round(sampleRate * 0.04)) {
      trace.read(out);
      if (reference === null) {
        reference = new Float32Array(out);
      } else {
        // Trigger must keep repeating wave phase-locked across arbitrary chunk boundaries
        assert.ok(
          maxAbsDiff(out, reference) < 1e-5,
          `waveform jitter detected across chunk ending at ${offset + chunkSize}`,
        );
      }
    }
  }

  assert.ok(reference !== null, 'expected multiple stabilized reads');
});

test('handles short chunks without fabricating waveform data', () => {
  const trace = new GuitarTrace();
  const sampleRate = 48000;
  const displayLen = Math.round(sampleRate * 0.016); // 768
  const shortChunk = makeSine(200, 440, sampleRate, 0.5);
  trace.push(shortChunk, sampleRate);

  const out = new Float32Array(displayLen);
  trace.read(out);

  const leadingZeros = displayLen - shortChunk.length;
  for (let i = 0; i < leadingZeros; i += 1) {
    assert.equal(out[i], 0, `expected leading silence at index ${i}`);
  }
  assert.equal(maxAbsDiff(out.subarray(leadingZeros), shortChunk), 0);

  // Also test arbitrary output length for a short chunk
  const resampled = new Float32Array(256);
  trace.read(resampled);
  assert.equal(resampled[0], 0);
  assert.ok(Math.abs(peakAmplitude(resampled) - 0.5) < 0.02);
});

test('drops stale data and updates window timing when sample rate changes', () => {
  const trace = new GuitarTrace();
  trace.push(makeSine(2400, 440, 44100, 0.8), 44100);

  // Switch to 48 kHz with a short silence chunk: stale 44.1 kHz samples must disappear
  trace.push(new Float32Array(256), 48000);
  const afterSwitch = new Float32Array(512);
  trace.read(afterSwitch);
  assert.equal(peakAmplitude(afterSwitch), 0, 'sample rate change must discard stale samples');

  // Verify 16 ms window matches the new 48 kHz rate (768 samples, 250 Hz = 4 cycles)
  trace.push(makeSine(2400, 250, 48000, 0.6), 48000);
  const out = new Float32Array(768);
  trace.read(out);
  assert.ok(Math.abs(peakAmplitude(out) - 0.6) < 0.01);
  const crossings = countRisingZeroCrossings(out);
  assert.ok(crossings >= 3 && crossings <= 4, `expected ~4 cycles at 48 kHz, got ${crossings}`);
});
