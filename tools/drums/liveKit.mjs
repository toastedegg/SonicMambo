import profiles from './rockTouch.json' with { type: 'json' };

// Each occupied cell holds [MIDI velocity, offset in thousandths of a beat].
// A drummer can lean across the bar without moving the kick or lesson clock.
export function playDrums(hits, beats, startBar = 0, direction = {}) {
  // A straight-sixteenth profile would flatten the authored triplet grid.
  if (direction.feel === 'shuffle') return hits;
  const output = [];
  for (let start = 0; start < beats; start += 4) {
    const bar = hits.filter((h) => h.at >= start && h.at < start + 4);
    const profile = profiles[(startBar + start / 4) % profiles.length];
    const slot = (h) => Math.round((h.at - start) * 4);
    const position = (index, offset) =>
      start + index / 4 + (index ? Math.max(-0.026, Math.min(0.03, offset * 0.0007)) : 0);
    const cymbals = [42, 46, 49, 51];
    const hands = new Set(bar.filter((h) => h.key !== 36).map(slot));
    const busy = new Set(bar.filter((h) => !cymbals.includes(h.key) && h.key !== 36).map(slot));
    const fill = bar.some((h) => h.key === 41 || h.key === 45 || (slot(h) === 15 && h.key === 38));
    const ride = bar.some((h) => h.key === 51);
    const lift = Math.max(...bar.filter((h) => h.key === 38 || h.key === 40).map((h) => h.level), 0.72);

    for (const h of bar) {
      const i = slot(h);
      const snare = h.key === 38 || h.key === 40;
      const [velocity, offset] = (snare ? profile.snare[i] : profile.hat[i]) ?? [90, 0];
      if (snare && !direction.snare && (i === 4 || i === 12 || i === 8) && h.level > 0.5) {
        const level = Math.min(1, h.level * (0.75 + (0.27 * velocity) / 127));
        output.push({ ...h, level, at: position(i, offset + 12) });
      } else if (!direction.hats && (h.key === 42 || h.key === 46 || h.key === 51)) {
        const strong = i % 4 === 0;
        const ratio = strong ? 0.86 + velocity / 520 : 0.58 + Math.min(velocity, 70) / 130;
        output.push({ ...h, level: Math.min(1, h.level * ratio), at: position(i, offset) });
      } else output.push(h);
    }

    // Very soft closed tips and snare ghosts fill the gaps between accents.
    for (let i = 1; i < 16; i++) {
      if (fill && i >= 12) continue;
      const ghost = profile.snare[i];
      if (
        !direction.snare &&
        ghost &&
        ghost[0] <= 34 &&
        !busy.has(i) &&
        !busy.has(i - 1) &&
        !busy.has(i + 1)
      ) {
        output.push({
          channel: 'drums',
          instrument: 'kit',
          key: 38,
          level: (0.09 + ghost[0] * 0.006) * lift,
          at: position(i, ghost[1]),
          length: 0.26,
          take: 'soft',
        });
        continue;
      }
      if (
        direction.hats ||
        ride ||
        i % 2 === 0 ||
        hands.has(i) ||
        bar.some((h) => h.key === 46 && slot(h) === i - 1)
      )
        continue;
      const tip = profile.hat[i];
      if (!tip || tip[0] < 13) continue;
      output.push({
        channel: 'drums',
        instrument: 'kit',
        key: 42,
        level: Math.min(0.32, 0.062 + tip[0] * 0.006) * lift,
        at: position(i, tip[1]),
        length: 0.225,
        take: 'soft',
      });
    }
  }
  return output.sort((a, b) => a.at - b.at);
}

// A parallel drum room. The uncompressed path carries the transients.
// Keep bass out of the send and use different reflection lengths on each side.
export function drumRoom(dry, frames, rate) {
  const times = [0.0113, 0.0179, 0.0263, 0.0307, 0.0391, 0.0437, 0.0533, 0.0629];
  const taps = times.map((t) => new Float32Array(Math.round(t * rate)));
  const feedback = times.map((t) => Math.pow(0.001, t / 0.53));
  const damped = new Float32Array(8);
  let low = 0,
    peak = 0,
    soft = 0;
  const rise = 1 - Math.exp(-1 / (0.0032 * rate));
  const fall = 1 - Math.exp(-1 / (0.095 * rate));
  for (let i = 0; i < frames; i++) {
    const l = dry[i * 2],
      r = dry[i * 2 + 1],
      mid = (l + r) * 0.5;
    low += 0.02 * (mid - low);
    soft += 0.51 * (mid - soft);
    const detector = Math.max(Math.abs(l), Math.abs(r));
    peak += (detector > peak ? rise : fall) * (detector - peak);
    const compressed = 1 / Math.max(1, peak * 13) ** 0.73;
    const room = (soft - low) * compressed * 1.85;
    let sum = 0,
      left = 0,
      right = 0;
    for (let t = 0; t < taps.length; t++) {
      const tap = taps[t];
      damped[t] += 0.48 * (tap[i % tap.length] - damped[t]);
      sum += damped[t];
      if (t % 2) left += damped[t];
      else right += damped[t];
    }
    // Orthogonal feedback scatters the echoes and keeps the decay smooth.
    for (let t = 0; t < taps.length; t++) {
      const tap = taps[t];
      tap[i % tap.length] = (t < 4 ? room : -room) + feedback[t] * (damped[t] - 0.25 * sum);
    }
    const gain = 0.94 + compressed * 0.38;
    dry[i * 2] = l * gain + 0.135 * left;
    dry[i * 2 + 1] = r * gain + 0.135 * right;
  }
}
