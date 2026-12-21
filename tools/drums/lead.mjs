import { PitchDetector } from 'pitchy';
import { join } from 'node:path';
import { noteLabelToMidi } from '../../src/utils/noteFromFrequency.ts';
import { rate, decodeSample, encodeStereo } from './render.mjs';
import { leadAmp } from './leadAmp.mjs';

// The score owns pitch and time. Each performance direction is one touch per
// written note. A release from a bend continues the same vibrating string.
const phrasing = {
  'exchange-0': 'bend release slur pick slur soft hold',
  'exchange-2': 'pick slur slur pick soft slur hold',
  figure: 'pick slur soft slur alternate slur pick slur soft slur',
  entrance: 'pick slur soft slur hold alternate hold',
  pickup: 'pick slur soft pick hold',
  turn: 'pick soft slur pick slur soft hold',
  climb: 'pick soft alternate soft pick soft alternate hold',
  'e-blues-climb': 'pick soft slur slur pick slur hold',
  'call-answer-exchange-0': 'pick soft slur pick slur hold',
  'call-answer-exchange-1': 'soft pick slur soft hold',
};
const names = ['c', 'db', 'd', 'eb', 'e', 'f', 'gb', 'g', 'ab', 'a', 'bb', 'b'];
const clamp = (x) => Math.min(1, Math.max(0, x));
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x));

// Recordings of actual finger attacks and damped strings, in addition to
// two dynamics and alternate picks. The instrument names MIDI 48 "c4".
function takeName(key, touch) {
  const pitch = names[key % 12] + Math.floor(key / 12);
  if (touch === 'mute') return 'rel/release_' + pitch + '_rr1.wav';
  if (touch === 'slur') return 'hammer/hammer_' + pitch + '_rr1.wav';
  const velocity = touch === 'soft' ? '_mf_rr2' : touch === 'alternate' ? '_f_rr2' : '_f_rr1';
  return 'ord/twang_' + pitch + velocity + '.wav';
}

export function performance(id, part) {
  const touches = phrasing[id].split(' ');
  if (touches.length !== part.notes.length) throw Error('Review articulation for ' + id);
  const seconds = 60 / part.tempoBpm;
  const events = [];
  for (const [index, note] of part.notes.entries()) {
    const touch = touches[index];
    const key = noteLabelToMidi(note.label);
    const previous = events.at(-1);
    if (touch === 'release') {
      if (previous?.touch !== 'bend' || previous.key !== key || previous.string !== note.stringNum)
        throw Error('Expected the original string and fret after the bend');
      previous.release = note.startBeat * seconds;
      previous.end = (note.startBeat + note.durationBeats) * seconds;
      continue;
    }
    if (touch === 'slur' && previous?.string !== note.stringNum) throw Error('String change needs a pick');
    const delay = note.beatInBar === 0 ? 0 : [0.002, 0.005, -0.003, 0.006, -0.002][index % 5];
    events.push({
      key: touch === 'bend' ? key - 1 : key,
      string: note.stringNum,
      touch,
      at: note.startBeat * seconds + delay,
      end: (note.startBeat + note.durationBeats) * seconds,
      vibrato: note.tech === 'vibrato',
    });
  }
  return events;
}

function pitchCents(event, t) {
  if (event.touch === 'bend') {
    const release = event.release - event.at;
    return 103 * smooth(t / 0.084) - 103 * smooth((t - release + 0.044) / 0.07);
  }
  // A pick pulls a low string sharp for a moment. Fretted approaches
  // settle into the target well before its first subdivision.
  const pull = event.key < 55 ? 11 : 5;
  const transient =
    pull * Math.exp(-t / 0.042) + (event.touch === 'alternate' ? -41 * (1 - smooth(t / 0.055)) : 0);
  if (event.touch !== 'hold') return transient;
  const depth = event.vibrato ? 28 : event.key < 48 ? 6 : 15;
  const phase = 2 * Math.PI * (4.6 * t + 0.2 * t * t + 0.032 * Math.sin(8.3 * t));
  return transient + depth * smooth((t - 0.24) / 0.45) * (0.16 + 0.84 * Math.sin(phase));
}

// The individual DI takes vary in intonation. Tune the settled pitch once
// per take, preserving its attack, vibrato and natural pitch drift.
function tune(source, key) {
  const size = 2048;
  const detector = PitchDetector.forFloat32Array(size);
  const offsets = [];
  for (let start = Math.round(rate * 0.08); start < rate * 0.3; start += 512) {
    if (start + size > source.length) break;
    const [hz, clarity] = detector.findPitch(source.subarray(start, start + size), rate);
    const cents = (key - 69) * 100 - 1200 * Math.log2(hz / 440);
    if (clarity > 0.72 && Math.abs(cents) < 45) offsets.push(cents);
  }
  if (!offsets.length) throw Error('Check tuning for MIDI ' + key);
  return offsets.sort((a, b) => a - b)[Math.floor(offsets.length / 2)];
}

export function renderLead(events, seconds, library, samples, tone, blues) {
  const signal = new Float32Array(Math.ceil(rate * (seconds + 0.42)));
  function recording(key, touch) {
    const file = join(library, 'Samples', 'green', takeName(key, touch));
    if (!samples.has(file)) samples.set(file, decodeSample(file));
    return samples.get(file);
  }

  for (const [i, event] of events.entries()) {
    const { key, touch, at, end } = event;
    const source = recording(key, touch);
    const correction = tune(source, key);
    const next = events[i + 1];
    const linked = next?.touch === 'slur';
    const last = !next || next.at - end > 0.08;
    const stop = last ? end - 0.028 : Math.min(end + 0.018, next.at + (linked ? 0.012 : 0.005));
    const length = Math.round(rate * (stop - at));
    const fade = rate * (last ? 0.14 : linked ? 0.021 : 0.032);
    const start = Math.round(rate * at);
    // Match string response at the attack while preserving pick dynamics.
    const window = Math.min(length, Math.round(0.125 * rate));
    let power = 0;
    for (let j = 0; j < window; j++) power += source[j] ** 2;
    const touchGain = touch === 'slur' ? 0.66 : touch === 'soft' ? 0.68 : touch === 'alternate' ? 0.93 : 1;
    const gain = touchGain * Math.min(1.8, 0.165 / Math.sqrt(power / window));
    let position = 0;
    for (let j = 0; j < length; j++) {
      const t = j / rate;
      const index = Math.floor(position);
      if (index + 1 >= source.length) throw Error('Sample too short for MIDI ' + key);
      const x = source[index] + (position - index) * (source[index + 1] - source[index]);
      const sustain = touch === 'hold' ? 1 + 0.93 * smooth(t / 1.15) : 1 - 0.19 * smooth(t / 0.4);
      signal[start + j] += x * gain * sustain * smooth(j / 31) * smooth((length - j) / fade);
      position += 2 ** ((correction + pitchCents(event, t)) / 1200);
    }
    if (!linked) {
      const mute = recording(key, 'mute');
      const onset = start + length - Math.round(0.016 * rate);
      const noise = last ? 0.0018 : 0.004;
      for (let j = 0; j < Math.min(mute.length, signal.length - onset); j++)
        signal[onset + j] += mute[j] * noise * smooth(j / 32);
    }
  }
  const stereo = leadAmp(signal, tone, blues);
  return encodeStereo(stereo, signal.length);
}
