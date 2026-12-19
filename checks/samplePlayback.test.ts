import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ffmpeg from 'ffmpeg-static';
import { DOMParser } from '@xmldom/xmldom';
import { DspPipeline } from '../src/dsp/pipeline.ts';
import { Answer, passage } from '../src/utils/phraseCoach.ts';
import { openGuitarScore } from '../src/importers/guitarScore.ts';
import { anchors, analyzeSample } from '../src/audio/sampleBand.ts';
import { midiToNoteLabel, noteLabelToMidi } from '../src/utils/noteFromFrequency.ts';

const rate = 44100;
const beat = 60 / 86;
const cache = new Map<number, Float32Array>();
function guitar(key: number) {
  const root = anchors.clean.reduce((a, b) => (Math.abs(key - b) < Math.abs(key - a) ? b : a));
  if (!cache.has(root)) {
    const buffer = execFileSync(
      ffmpeg!,
      [
        '-loglevel',
        'error',
        '-i',
        'public/band/clean' + root + '.mp3',
        '-ac',
        '1',
        '-ar',
        String(rate),
        '-f',
        'f32le',
        'pipe:1',
      ],
      { maxBuffer: 5e6, windowsHide: true },
    );
    const data = new Float32Array(
      buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength),
    );
    const info = analyzeSample({
      length: data.length,
      sampleRate: rate,
      numberOfChannels: 1,
      getChannelData: () => data,
    } as AudioBuffer);
    cache.set(
      root,
      data.slice(Math.round(rate * info.offset)).map((n) => (0.44 * n) / info.peak),
    );
  }
  return { wave: cache.get(root)!, speed: 2 ** ((key - root) / 12) };
}

test('all sampler anchors reference installed, nonempty local files', () => {
  for (const [instrument, keys] of Object.entries(anchors)) {
    for (const key of keys) {
      const path = 'public/band/' + instrument + key;
      const main = readFileSync(path + '.mp3');
      assert(main.length > 500);
      if (['clean', 'drive', 'kit'].includes(instrument)) {
        const second = readFileSync(path + 'b.mp3');
        assert(second.length > 500 && !second.equals(main), path + ' needs a distinct alternate take');
      }
    }
  }
});

test(
  'real clean guitar attacks through the DSP and answer checker at 86 BPM',
  { skip: !ffmpeg || !existsSync(ffmpeg) },
  () => {
    Object.assign(globalThis, { DOMParser });
    const lead = openGuitarScore(readFileSync('src/data/lead.musicxml', 'utf8')).read(0);
    const line = passage(lead, 1, 1);
    const low = [50, 52, 45, 47, 50, 52, 45, 47].map((key, i) => ({
      ...line.notes[0],
      id: 'l' + i,
      label: midiToNoteLabel(key)!,
      startBeat: i / 4,
      beatInBar: i / 4,
      durationBeats: 0.25,
    }));
    for (const notes of [line.notes, low]) {
      const audio = new Float32Array(Math.ceil(rate * beat * 4));
      for (const n of notes) {
        const { wave, speed } = guitar(noteLabelToMidi(n.label)!);
        const start = Math.round(n.startBeat * beat * rate);
        const length = Math.round(n.durationBeats * beat * rate * 0.91);
        for (let i = 0; i < length; i++) {
          const x = i * speed,
            j = Math.floor(x);
          if (j + 1 < wave.length)
            audio[i + start] =
              (wave[j] + (wave[j + 1] - wave[j]) * (x - j)) * Math.min(1, (length - i) / 350);
        }
      }
      const answer = new Answer();
      const { frames } = new DspPipeline({ sampleRate: rate }).pushSamples(audio);
      for (const frame of frames) answer.push(frame.timeMs, frame, 0);
      const review = answer.review({ ...line, notes }, beat * 1000);
      assert.equal(review.hits, notes.length, JSON.stringify(review.notes));
    }
  },
);
