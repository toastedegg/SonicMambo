import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ffmpeg from 'ffmpeg-static';
import { analyzeSample } from '../../src/audio/sampleBand.ts';
import { layerIndex, layers, kitGain, placement } from '../../src/audio/kit.ts';

const rate = 44100;
function decode(name) {
  const file = fileURLToPath(new URL('../../public/band/' + name + '.mp3', import.meta.url));
  const bytes = execFileSync(
    ffmpeg,
    ['-v', 'error', '-nostdin', '-i', file, '-ar', String(rate), '-ac', '1', '-f', 'f32le', 'pipe:1'],
    { windowsHide: true },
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

// Stereo audition of the same strokes as the web sampler, without the
// browser's final full-band compressor. Preserve cymbal tails after the bar.
export function render({ bpm, beats, hits }) {
  if (!ffmpeg || !existsSync(ffmpeg)) throw Error('Install ffmpeg-static or use --midi-only.');
  const framesPerBeat = (rate * 60) / bpm;
  const last = new Map();
  const bank = new Map();
  const audio = new Float32Array(Math.ceil(beats * framesPerBeat + 3.3 * rate) * 2);
  let length = Math.ceil(beats * framesPerBeat);
  for (const [i, hit] of hits.entries()) {
    const { key, level, at } = hit;
    const layer = layerIndex(level, last.get(key));
    last.set(key, layer);
    const name = 'kit' + key + layers[layer];
    if (!bank.has(name)) bank.set(name, decode(name));
    const data = bank.get(name);
    const first = Math.round(at * framesPerBeat);
    const pan = ((1 + (placement[key] ?? 0)) * Math.PI) / 4;
    const gain = level * kitGain[key] * 0.8;
    const left = Math.cos(pan) * gain;
    const right = Math.sin(pan) * gain;
    let frames = data.length;
    if (key === 46) {
      const stop = hits.slice(i + 1).find((h) => h.key === 42 || h.key === 46);
      frames = Math.min(frames, Math.round(framesPerBeat * Math.min(hit.length, stop ? stop.at - at : 1)));
    }
    length = Math.max(length, first + frames);
    for (let j = 0; j < frames; j++) {
      const v = data[j] * Math.min(1, j / 44, (frames - j) / 800);
      audio[(first + j) * 2] += v * left;
      audio[(first + j) * 2 + 1] += v * right;
    }
  }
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
