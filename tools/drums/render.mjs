import { execFileSync } from 'node:child_process';
import { bassStem } from './bass.mjs';
import { drumRoom } from './liveKit.mjs';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';
import { analyzeSample, anchors } from '../../src/audio/sampleBand.ts';
import { layerIndex, layers, kitGain, placement } from '../../src/audio/kit.ts';

export const rate = 44100;
function decode(name, transpose) {
  const file = fileURLToPath(new URL('../../public/band/' + name + '.mp3', import.meta.url));
  return decodeSample(file, transpose);
}

export function decodeSample(file, transpose = 0) {
  const changePitch = transpose
    ? ['-af', 'aresample=' + rate + ',asetrate=' + Math.round(rate * 2 ** (transpose / 12))]
    : [];
  const bytes = execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-nostdin',
      '-i',
      file,
      ...changePitch,
      '-ar',
      String(rate),
      '-ac',
      '1',
      '-f',
      'f32le',
      'pipe:1',
    ],
    { windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
  );
  const pcm = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const { offset, peak } = analyzeSample({
    length: pcm.length,
    sampleRate: rate,
    numberOfChannels: 1,
    getChannelData: () => pcm,
  });
  return pcm.subarray(Math.round(offset * rate)).map((v) => v / peak);
}

function voice(hit, last) {
  const { key, level, instrument } = hit;
  if (instrument === 'kit') {
    const layer = layerIndex(level, last.get(key));
    last.set(key, layer);
    return {
      name: 'kit' + key + layers[layer],
      transpose: 0,
      gain: kitGain[key] * 0.8,
      pan: placement[key] ?? 0,
    };
  }
  const root = anchors[instrument].reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a));
  const id = instrument + root;
  const alternate = instrument === 'drive' && !last.get(id);
  last.set(id, alternate);
  const suffix = hit.take === 'picked' ? 'p' : alternate ? 'b' : '';
  const gain = instrument === 'bass' ? 0.32 * 0.72 : (instrument === 'drive' ? 0.33 : 0.24) * 0.48;
  const double = instrument === 'drive' ? id + (alternate ? '' : 'b') : undefined;
  return { name: id + suffix, double, transpose: key - root, gain, pan: instrument === 'bass' ? 0 : -0.65 };
}

// Stereo audition of the same strokes as the web sampler, without the
// browser's final full-band compressor. Preserve cymbal tails after the bar.
export function render(track, bank = new Map(), bassLibrary) {
  const { audio, length } = renderSamples(track, bank, bassLibrary);
  return encodeStereo(audio, length);
}

export function renderSamples(track, bank, bassLibrary) {
  if (!bassLibrary) return renderEnsemble(track, bank);
  const bass = track.hits.filter((hit) => hit.channel === 'bass');
  const other = track.hits.filter((hit) => hit.channel !== 'bass');
  const { audio, length } = renderEnsemble({ ...track, hits: other }, bank);
  const framesPerBeat = (rate * 60) / track.bpm;
  const stem = bassStem(bass, bassLibrary, length, framesPerBeat, bank, decodeSample);
  for (let i = 0; i < length; i++) {
    audio[i * 2] += stem[i];
    audio[i * 2 + 1] += stem[i];
  }
  return { audio, length };
}

function renderEnsemble(track, bank) {
  if (!track.liveKit) return renderDry(track, bank);
  const kit = track.hits.filter((hit) => hit.channel === 'drums');
  const instruments = track.hits.filter((hit) => hit.channel !== 'drums');
  const { audio, length } = renderDry({ ...track, hits: kit }, bank);
  const tail = Math.ceil(((track.beats * 60) / track.bpm + 0.45) * rate);
  const frames = Math.max(length, tail);
  drumRoom(audio, frames, rate);
  if (!instruments.length) return { audio, length: frames };
  const dry = renderDry({ ...track, hits: instruments }, bank);
  for (let i = 0; i < dry.length * 2; i++) audio[i] += dry.audio[i];
  return { audio, length: Math.max(frames, dry.length) };
}

function renderDry({ bpm, beats, hits }, bank) {
  if (!ffmpeg || !existsSync(ffmpeg)) throw Error('Install ffmpeg-static or use --midi-only.');
  const framesPerBeat = (rate * 60) / bpm;
  const last = new Map();
  function recording(name, transpose) {
    const id = name + ':' + transpose;
    if (!bank.has(id)) bank.set(id, decode(name, transpose));
    return bank.get(id);
  }
  const audio = new Float32Array(Math.ceil(beats * framesPerBeat + 3.3 * rate) * 2);
  let length = Math.ceil(beats * framesPerBeat);
  for (const [i, hit] of hits.entries()) {
    const { key, level, at } = hit;
    const sample = voice(hit, last);
    const data = recording(sample.name, sample.transpose);
    const first = Math.round(at * framesPerBeat);
    const pan = ((1 + sample.pan) * Math.PI) / 4;
    const gain = level * sample.gain * (sample.double ? 0.77 : 1);
    const left = Math.cos(pan) * gain;
    const right = Math.sin(pan) * gain;
    let frames = data.length;
    if (hit.instrument !== 'kit') {
      frames = Math.min(frames, Math.round(hit.length * framesPerBeat));
    } else if (key === 46) {
      const stop = hits.slice(i + 1).find((h) => h.instrument === 'kit' && (h.key === 42 || h.key === 46));
      frames = Math.min(frames, Math.round(framesPerBeat * Math.min(hit.length, stop ? stop.at - at : 1)));
    }
    function mixTake(pcm, start, l, r) {
      const size = Math.min(frames, pcm.length);
      length = Math.max(length, start + size);
      const fade = hit.instrument === 'drive' ? 3800 : 800;
      for (let j = 0; j < size; j++) {
        const v = pcm[j] * Math.min(1, j / 44, (size - j) / fade);
        audio[(start + j) * 2] += v * l;
        audio[(start + j) * 2 + 1] += v * r;
      }
    }
    mixTake(data, first, left, right);
    // Use a separate take for the other side, never a delayed copy of the same recording.
    if (sample.double) {
      const other = recording(sample.double, sample.transpose);
      const offset = Math.round(rate * (0.009 + (key % 5) * 0.0015));
      mixTake(other, first + offset, right * 0.91, left * 0.91);
    }
  }
  return { audio, length };
}

export function encodeStereo(audio, length) {
  let peak = 0;
  for (const value of audio) peak = Math.max(peak, Math.abs(value));
  if (!peak) throw Error('Silent arrangement. Add at least one hit.');
  const trim = Math.min(1, 0.96 / peak);
  const wav = Buffer.alloc(44 + length * 4);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 4, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(length * 4, 40);
  for (let i = 0; i < length * 2; i++) wav.writeInt16LE(Math.round(audio[i] * 32767 * trim), 44 + i * 2);
  return wav;
}
