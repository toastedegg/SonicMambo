import assert from 'node:assert/strict';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import ffmpeg from 'ffmpeg-static';
import { DOMParser } from '@xmldom/xmldom';
import { DspPipeline } from '../src/dsp/pipeline.ts';
import { EarSession, type View } from '../src/audio/earSession.ts';
import { initialMix } from '../src/audio/arrangement.ts';
import { Answer, passage } from '../src/utils/phraseCoach.ts';
import { openGuitarScore } from '../src/importers/guitarScore.ts';
import { anchors, analyzeSample, dynamicKeys } from '../src/audio/sampleBand.ts';
import { midiToNoteLabel, noteLabelToMidi } from '../src/utils/noteFromFrequency.ts';

const rate = 44100;
const beat = 60 / 86;
const cache = new Map<string, Float32Array>();
function guitar(key: number, alternate = false) {
  const root = anchors.clean.reduce((a, b) => (Math.abs(key - b) < Math.abs(key - a) ? b : a));
  const name = 'clean' + root + (alternate ? 'b' : '');
  if (!cache.has(name)) {
    const buffer = execFileSync(
      ffmpeg!,
      [
        '-loglevel',
        'error',
        '-i',
        'public/band/' + name + '.mp3',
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
      name,
      data.slice(Math.round(rate * info.offset)).map((n) => (0.44 * n) / info.peak),
    );
  }
  return { wave: cache.get(name)!, speed: 2 ** ((key - root) / 12) };
}

test(
  'the alternate high G attack keeps its fundamental despite a dominant third harmonic',
  { skip: !ffmpeg || !existsSync(ffmpeg) },
  () => {
    const { wave, speed } = guitar(79, true);
    for (const sampleRate of [44100, 48000]) {
      const audio = Float32Array.from({ length: Math.round(sampleRate * 0.27) }, (_, i) => {
        const x = (i * speed * rate) / sampleRate;
        const j = Math.floor(x);
        return wave[j] + (x - j) * (wave[j + 1] - wave[j]);
      });
      const { frames } = new DspPipeline({ sampleRate }).pushSamples(audio);
      const stable = frames.filter((f) => f.rawHz && Math.abs(f.rawHz - 784) < 22);
      assert.ok(
        stable.length >= frames.length * 0.75 && stable.length >= 5,
        `${sampleRate} Hz: ${stable.length} of ${frames.length} frames recognized as G5`,
      );
    }
  },
);

test('all sampler anchors reference installed, nonempty local files', () => {
  for (const sample of dynamicKeys)
    assert(readFileSync('public/band/' + sample + '.mp3').length > 500, sample);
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
    const source = openGuitarScore(readFileSync('src/data/lead.musicxml', 'utf8'));
    const lead = source.read(0);
    assert.equal(lead.notes.at(-1)?.tech, 'vibrato');
    const line = passage(lead, 1, 1);
    const low = [50, 52, 45, 47, 50, 52, 45, 47].map((key, i) => ({
      ...line.notes[0],
      id: 'l' + i,
      label: midiToNoteLabel(key)!,
      startBeat: i / 4,
      beatInBar: i / 4,
      durationBeats: 0.25,
    }));
    let tick = () => {};
    Object.assign(globalThis, {
      window: {
        setInterval: (fn: () => void) => {
          tick = fn;
          return 1;
        },
        clearInterval: () => {},
      },
    });
    const studies = source.names.map((_s, i) => source.read(i));
    for (const notes of [line.notes, low, ...studies.map((course) => course.notes)]) {
      const audio = new Float32Array(Math.ceil(rate * beat * 4 * notes[notes.length - 1].bar));
      for (const n of notes) {
        const { wave, speed } = guitar(noteLabelToMidi(n.label)!);
        const start = Math.round(n.startBeat * beat * rate);
        const length = Math.round(n.durationBeats * beat * rate * 0.91);
        let x = 0;
        for (let i = 0; i < length; i++) {
          const bend = n.tech === 'half-bend' ? Math.min(0, i / (rate * 0.074) - 1) : 0;
          x += speed * 2 ** (bend / 12);
          const j = Math.floor(x);
          if (j + 1 < wave.length)
            audio[i + start] =
              (wave[j] + (wave[j + 1] - wave[j]) * (x - j)) * Math.min(1, (length - i) / 350);
        }
      }
      const answer = new Answer();
      const { frames } = new DspPipeline({ sampleRate: rate }).pushSamples(audio);
      for (const frame of frames) answer.push(frame.timeMs, frame, 0);
      const review = answer.review({ ...line, notes }, beat * 1000);
      assert.equal(review.notes[0].status, 'hit', JSON.stringify(review.notes[0]));
      assert.equal(review.hits, notes.length, JSON.stringify(review.notes.filter((n) => n.status !== 'hit')));
      // Run the actual no-clock handoff and note detector with the same recording.
      let clock = 0;
      const last = notes[notes.length - 1].bar;
      const views: View[] = [];
      const player = new EarSession(
        {
          get clock() {
            return clock;
          },
          get audibleTime() {
            return clock;
          },
          stop() {},
          play() {},
        } as never,
        {
          course: { ...lead, notes, totalBars: last },
          first: 1,
          last,
          mode: 'repeat',
          round: 0,
          find: false,
          lesson: 'notes',
          input: true,
          latency: 0,
          settings: () => ({ bpm: 86, mix: initialMix('hard-rock') }),
          show: (v) => views.push(v),
          result: () => assert.fail('Free matching must never evaluate timing'),
        },
      );
      player.startPlaying();
      for (const f of frames) {
        clock = 0.11 + beat * (last * 4 + 1) + f.timeMs / 1000;
        player.receive(f, 0);
        tick();
        if (views[views.length - 1]?.phase === 'matched') break;
      }
      player.stop();
      assert.equal(
        views[views.length - 1]?.marks,
        '✓'.repeat(notes.length),
        notes.map((n) => n.label).join(' '),
      );
    }
  },
);
