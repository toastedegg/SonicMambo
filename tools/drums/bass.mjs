import { join } from 'node:path';
import { existsSync } from 'node:fs';

const notes = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
// Karoryfer sample names count octaves from MIDI 0, so low E (28) is e2.
export function bassPath(key, touch) {
  const pitch = notes[key % 12] + Math.floor(key / 12);
  const folder = touch === 'stac_rr1' ? 'stac' : 'reg';
  return join('Samples', 'darkblack', folder, 'darkblack_' + pitch + '_' + touch + '.wav');
}

function bassTouch(short, strong, level, repeats) {
  if (short) return 'stac_rr1';
  if (strong) return 'f_rr1';
  if (level < 0.735) return 'mp_rr1';
  return repeats % 2 ? 'mf_rr2' : 'mf_rr3';
}

// Preserve the first kick, answer repeated roots with a fifth, and
// leave the last pickup clear for the next change of harmony.
export function phraseBass(source, beats) {
  let repeats = 0;
  return source.map((hit, i) => {
    const pos = hit.at % 4;
    const next = source[i + 1];
    const previous = source[i - 1];
    const sameRoot = previous?.key === hit.key && next?.key === hit.key;
    const strong = pos < 0.05;
    const fifth = sameRoot && Math.abs(pos - 2) < 0.05 && hit.length < 0.85;
    // Two adjacent pickups can put the first approach an octave above
    // the second. Use the preceding harmony's nearest playable fifth.
    const paired =
      pos >= 3 &&
      next &&
      next.at - hit.at < 0.6 &&
      next.at % 4 > pos &&
      previous &&
      Math.abs(hit.key - next.key) > 7;
    let key = fifth ? hit.key + 7 : hit.key;
    if (paired) key = previous.key >= 33 ? previous.key - 5 : previous.key + 7;
    const short = hit.length < 0.34 && pos > 3;
    if (previous?.key === hit.key) repeats++;
    else repeats = 0;
    const touch = bassTouch(short, strong, hit.level, repeats);
    const delay = strong ? 0 : [0.005, 0.001, 0.01, 0.007][i % 4];
    const gap = (next?.at ?? beats) - hit.at - delay;
    const length = Math.min(gap - 0.012, hit.length * (strong ? 1.04 : fifth ? 0.92 : 1.08));
    if (!(length > 0)) throw Error('Bass events must be separated and inside the phrase.');
    return {
      ...hit,
      key,
      at: hit.at + delay,
      length,
      level: Math.min(0.99, hit.level * (strong ? 1 : fifth ? 0.91 : 0.96)),
      take: undefined,
      touch,
    };
  });
}

export function bassStem(events, library, frames, framesPerBeat, samples, decode) {
  const signal = new Float32Array(frames);
  for (const hit of events) {
    const file = join(library, bassPath(hit.key, hit.touch));
    if (!samples.has(file)) {
      if (!existsSync(file)) throw Error('Missing bass take: ' + file);
      samples.set(file, decode(file));
    }
    const data = samples.get(file);
    const start = Math.round(hit.at * framesPerBeat);
    const length = Math.min(data.length, frames - start, Math.round(hit.length * framesPerBeat));
    if (length < 2) continue;
    // Measure the attack (at most 267 ms at 44.1 kHz), leaving the
    // natural decay intact. Limit gain on soft recordings.
    const window = Math.min(Math.floor(length * 0.86), 11760);
    let energy = 0;
    for (let n = 0; n < window; n++) energy += data[n] * data[n];
    const level = hit.level * Math.min(1.25, 0.18 / Math.max(0.001, Math.sqrt(energy / window)));
    for (let n = 0; n < length; n++)
      signal[start + n] += data[n] * level * Math.min(1, n / 32, (length - n) / 1320);
  }
  // Roll off subsonics and blend in some grit so the bass can be heard
  // on speakers that cannot reproduce the low open E fundamental.
  const silence = Math.tanh(0.15);
  let sub = 0,
    treble = 0,
    body = 0;
  for (let i = 0; i < frames; i++) {
    sub += 0.0033 * (signal[i] - sub);
    treble += 0.4 * (signal[i] - sub - treble);
    body += 0.056 * (treble - body);
    const growl = Math.tanh(3.4 * treble + 0.15) - silence;
    signal[i] = 0.128 * treble + 0.047 * body + 0.076 * growl;
  }
  return signal;
}
