import { rate } from './render.mjs';

// Process the entire guitar through one continuous preamp, speaker and room.
// Keep the dry sound centered. Only the short room returns are stereo.
function equalize(signal, hz, q, db) {
  const w = (2 * Math.PI * hz) / rate;
  const alpha = Math.sin(w) / (2 * q);
  const gain = 10 ** (db / 40);
  const a0 = 1 + alpha / gain;
  const a1 = (-2 * Math.cos(w)) / a0;
  const a2 = (1 - alpha / gain) / a0;
  const b0 = (1 + alpha * gain) / a0;
  const b2 = (1 - alpha * gain) / a0;
  let z1 = 0,
    z2 = 0;
  for (let i = 0; i < signal.length; i++) {
    const x = signal[i];
    const y = x * b0 + z1;
    z1 = a1 * (x - y) + z2;
    z2 = x * b2 - a2 * y;
    signal[i] = y;
  }
}

function preamp(signal, clean, blues) {
  equalize(signal, 310, 0.7, -3.5);
  equalize(signal, 1560, 0.9, blues ? -0.5 : clean ? 1.3 : 3.2);
  const gain = clean ? 1.65 : blues ? 4.7 : 7.3;
  let bass = 0,
    previous = 0,
    envelope = 0,
    dc = 0;
  // Four points per input frame through the asymmetric drive stage.
  const bias = 0.126;
  const silence = Math.tanh(bias);
  for (let i = 0; i < signal.length; i++) {
    bass += 0.019 * (signal[i] - bass);
    const x = signal[i] - 0.88 * bass;
    const energy = x * x;
    envelope += (energy > envelope ? 0.005 : 0.0002) * (energy - envelope);
    const drive = gain / (0.8 + 1.35 * Math.sqrt(envelope));
    let stage = 0;
    for (let j = 1; j <= 4; j++)
      stage += Math.tanh((previous + ((x - previous) * j) / 4) * drive + bias) - silence;
    previous = x;
    const y = (clean ? 0.59 : 0.17) * x + 0.25 * stage;
    dc += 0.008 * (y - dc);
    signal[i] = y - dc;
  }
  if (!clean) {
    // Filter between gain stages so low strings stay defined while the
    // quieter part of a held note keeps the power stage working.
    equalize(signal, 180, 0.8, -4.5);
    equalize(signal, 2770, 0.82, blues ? 2.1 : 4.3);
    let sag = 0,
      coupling = 0;
    for (let i = 0; i < signal.length; i++) {
      const x = signal[i];
      coupling += 0.017 * (x - coupling);
      sag += 0.00046 * (Math.abs(x) - sag);
      signal[i] = 0.17 * x + Math.tanh((x - coupling) * (1.84 - 0.84 * sag));
    }
  }
  equalize(signal, 123, 1.4, 3.5);
  equalize(signal, 515, 1.1, blues ? -3.1 : -1.7);
  equalize(signal, 950, 1.1, -3.6);
  equalize(signal, 1360, 3.1, -1.7);
  equalize(signal, 2140, 1.8, 1.9);
  equalize(signal, 3220, 2.1, -2.3);
  equalize(signal, 4060, 2.6, 1.3);
  const cutoff = 1 - Math.exp((-2 * Math.PI * (clean ? 8000 : 6850)) / rate);
  for (let pole = 0; pole < 4; pole++) {
    let state = 0;
    for (let i = 0; i < signal.length; i++) signal[i] = state += cutoff * (signal[i] - state);
  }
}

export function leadAmp(signal, tone, blues) {
  const clean = tone === 'clean';
  preamp(signal, clean, blues);
  const stereo = new Float32Array(signal.length * 2);
  const room = [1193, 1427, 1619, 1907, 2153, 2473, 3001, 3527].map((n) => new Float32Array(n));
  let body = 0,
    top = 0,
    power = 0;
  for (let i = 0; i < signal.length; i++) {
    const dry = signal[i];
    body += 0.03 * (dry - body);
    top += 0.39 * (dry - body - top);
    let left = 0,
      right = 0;
    for (let k = 0; k < room.length; k++) {
      const line = room[k];
      const pos = i % line.length;
      const wet = line[pos];
      const damped = 0.6 * wet + 0.4 * line[(pos + 1) % line.length];
      line[pos] = top + damped * (0.745 - k * 0.019);
      if (k % 2) left += wet;
      else right += wet;
    }
    const fade = Math.min(1, (signal.length - i) / (0.15 * rate));
    const slap = i >= 5137 ? signal[i - 5137] * 0.076 : 0;
    stereo[2 * i] = fade * (dry + 0.079 * left + 0.48 * slap);
    stereo[2 * i + 1] = fade * (dry + 0.079 * right + slap);
    power += dry * dry;
  }
  // Allow space for the kick and bass when the player has all faders up
  // at their reference positions. Tame only the largest pick transients.
  const level = (clean ? 0.068 : 0.073) / Math.sqrt(power / signal.length);
  return stereo.map((sample) => {
    const x = sample * level;
    const peak = Math.abs(x);
    if (peak < 0.28) return x;
    return Math.sign(x) * (0.28 + 0.13 * Math.tanh((peak - 0.28) / 0.13));
  });
}
