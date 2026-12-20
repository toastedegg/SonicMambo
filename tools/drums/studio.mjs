import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { decodeSample, rate, renderSamples, encodeStereo } from './render.mjs';

// Black And Green Guitars uses C4 for MIDI 48 in its filenames.
// Each side is a different physical guitar. Sample IDs are local to this library.
export function recordingPath(guitar, key, touch) {
  const names = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
  const note = names[key % 12] + Math.floor(key / 12);
  const voice =
    touch === 'short'
      ? 'stac/staccato_' + note + '_rr1'
      : 'ord/twang_' + note + (touch === 'soft' ? '_mf_rr2' : '_f_rr1');
  return join('Samples', guitar, voice + '.wav');
}

function playGuitar(guitar, events, frames, framesPerBeat, library, samples) {
  const input = new Float32Array(frames);
  for (const [index, hit] of events.entries()) {
    const file = join(library, recordingPath(guitar, hit.key, hit.touch));
    if (!samples.has(file)) {
      if (!existsSync(file)) throw Error('Missing guitar take: ' + file);
      samples.set(file, decodeSample(file));
    }
    const data = samples.get(file);
    const secondPlayer = guitar === 'black' ? 0.009 + (index % 3) * 0.002 : 0;
    const delay = secondPlayer + (hit.at % 4 < 0.1 ? 0 : 0.005);
    const start = Math.round(hit.at * framesPerBeat + delay * rate);
    const short = hit.touch === 'short';
    const duration = Math.round(hit.length * framesPerBeat + (short ? 0.09 : 0.04) * rate);
    const count = Math.min(data.length, duration, frames - start);
    const strength = hit.level * (short ? 1.4 : hit.touch === 'soft' ? 0.91 : 1);
    const fade = short ? 1300 : 4000;
    for (let i = 0; i < count; i++) {
      input[start + i] += data[i] * strength * Math.min(1, i / 30, (count - i) / fade);
    }
  }
  if (guitar === 'green') amplify(input, 5.54, 5890);
  else amplify(input, 4.99, 5060);
  return input;
}

// Sum the strings before nonlinear gain so a chord drives one amp.
// Cut rumble, retain pick definition, then smooth the top with two low-pass stages.
function amplify(signal, drive, cutoff) {
  const coefficient = 1 - Math.exp((-2 * Math.PI * cutoff) / rate);
  const bias = 0.085;
  const silence = Math.tanh(bias);
  let bottom = 0,
    presence = 0,
    dc = 0,
    cabinet = 0,
    speaker = 0;
  for (let i = 0; i < signal.length; i++) {
    const x = signal[i];
    bottom += 0.042 * (x - bottom);
    presence += 0.25 * (x - presence);
    const edge = x - presence;
    const clean = x - 1.03 * bottom + 0.78 * edge;
    const driven = Math.tanh(clean * drive + bias) - silence;
    const mix = 0.49 * clean + 0.59 * driven;
    dc += 0.011 * (mix - dc);
    cabinet += coefficient * (mix - dc - 0.12 * speaker - cabinet);
    speaker += coefficient * (cabinet - speaker);
    signal[i] = speaker + 0.14 * edge;
  }
}

// Short, filtered reflections share a single room across the rhythm section.
// Keep dry transients centered and alternate early reflections between sides.
export function studioMix(audio, frames, rhythm, framesPerBeat, library, samples) {
  const left = playGuitar('green', rhythm, frames, framesPerBeat, library, samples);
  const right = playGuitar('black', rhythm, frames, framesPerBeat, library, samples);
  const taps = [13, 21, 31, 47, 51, 63, 79].map((ms) => new Float32Array(Math.round((rate * ms) / 1000)));
  let filtered = 0,
    low = 0;
  for (let i = 0; i < frames; i++) {
    const l = audio[2 * i] + 0.138 * (left[i] + right[i] * 0.21);
    const r = audio[2 * i + 1] + 0.138 * (right[i] + left[i] * 0.21);
    filtered += 0.4 * ((l + r) * 0.5 - filtered);
    low += 0.035 * (filtered - low);
    let earlyLeft = 0,
      earlyRight = 0;
    for (let k = 0; k < taps.length; k++) {
      const buffer = taps[k];
      const index = i % buffer.length;
      const previous = buffer[index];
      buffer[index] = filtered - low + previous * (0.41 - k * 0.031);
      if (k % 2) earlyLeft += previous;
      else earlyRight += previous;
    }
    audio[2 * i] = l + 0.065 * earlyLeft;
    audio[2 * i + 1] = r + 0.065 * earlyRight;
  }
}

export function renderStudio(band, library, samples, bassLibrary) {
  const rhythm = band.hits.filter((hit) => hit.channel === 'rhythm');
  const accompaniment = band.hits.filter((hit) => hit.channel !== 'rhythm');
  const { audio, length } = renderSamples({ ...band, hits: accompaniment }, samples, bassLibrary);
  const framesPerBeat = (rate * 60) / band.bpm;
  const frames = Math.max(length, Math.ceil(band.beats * framesPerBeat + 0.45 * rate));
  studioMix(audio, frames, rhythm, framesPerBeat, library, samples);
  return encodeStereo(audio, frames);
}
