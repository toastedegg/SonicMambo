import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { PitchDetector } from 'pitchy';
import { noteLabelToMidi } from '../src/utils/noteFromFrequency.ts';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { recordingId } from '../src/data/recordingId.ts';
import { openGuitarScore } from '../src/importers/guitarScore.ts';
import { parseSongBook } from '../src/importers/songBook.ts';

const folder = 'public/band/take-7/';

function* exercises() {
  Object.assign(globalThis, { DOMParser });
  for (const name of ['song', 'bluesScale', 'bluesPhrasing']) {
    const sheet = name === 'song' ? 'lead' : name;
    const xml = readFileSync('src/data/' + sheet + '.musicxml', 'utf8');
    const book = parseSongBook(
      JSON.stringify({ ...JSON.parse(readFileSync('src/data/' + name + '.json', 'utf8')), xml }),
    );
    const score = openGuitarScore(xml);
    for (const island of book.islands) {
      const parts = island.parts.map((index) => score.read(index));
      yield { name: recordingId(book.id, island.id), parts };
      if (parts.length > 1)
        for (const [i, part] of parts.entries())
          yield { name: recordingId(book.id, island.id, island.parts[i]), parts: [part] };
    }
  }
}

test('every built-in phrase and multi-part Notes exercise has a complete, beat-aligned stereo pack', () => {
  const files = new Set(readdirSync(folder));
  for (const { name, parts } of exercises()) {
    const phrase = parts.reduce((n, p) => n + (p.totalBars * p.beatsPerBar * 60) / p.tempoBpm, 0);
    for (const channel of ['drums', 'bass', 'rhythm', 'lead-drive', 'lead-clean']) {
      const file = name + '-' + channel + '.flac';
      assert(files.delete(file), file);
      // FLAC STREAMINFO packs the sample rate, channel count and frame count together.
      const data = readFileSync(folder + file);
      assert.equal(data.toString('ascii', 0, 4), 'fLaC');
      assert.equal(data[4] & 127, 0);
      const rate = data.readUIntBE(18, 3) >>> 4;
      assert.equal(rate, 44100);
      assert.equal((data[20] >> 1) & 7, 1);
      const duration = (data.readUIntBE(21, 5) % 2 ** 36) / rate;
      assert(duration >= phrase && duration < phrase + 3.4, file + ' duration ' + duration);
    }
  }
  assert.equal(files.size, 0);
});

// Measure the settled part of each note. A single reading can catch a bend,
// a pick transient, or a harmonic, so use the median of confident frames.
function settledPitch(audio: Float32Array, start: number, length: number) {
  const rate = 44100;
  const size = length < 0.16 ? 1024 : 2048;
  const detector = PitchDetector.forFloat32Array(size);
  const pitches = [];
  for (let t = Math.min(0.055, length * 0.38); t < Math.min(0.43, length * 0.85); t += 0.008) {
    const offset = Math.round((start + t) * rate) - size / 2;
    const [hz, confidence] = detector.findPitch(audio.subarray(offset, offset + size), rate);
    if (confidence > 0.65) pitches.push(69 + 12 * Math.log2(hz / 440));
  }
  pitches.sort((a, b) => a - b);
  return pitches[Math.floor(pitches.length / 2)];
}

test(
  'both Listen tones play the written melody in every exercise',
  { skip: !ffmpeg || !existsSync(ffmpeg) },
  () => {
    for (const { name, parts } of exercises())
      for (const tone of ['drive', 'clean']) {
        const file = folder + name + '-lead-' + tone + '.flac';
        const pcm = execFileSync(ffmpeg!, ['-v', 'error', '-i', file, '-ac', '1', '-f', 'f32le', 'pipe:1'], {
          windowsHide: true,
          maxBuffer: 4e6,
        });
        const audio = new Float32Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength));
        let offset = 0;
        for (const part of parts) {
          const beat = 60 / part.tempoBpm;
          for (const note of part.notes) {
            const pitch = settledPitch(audio, offset + note.startBeat * beat, note.durationBeats * beat);
            const error = Math.abs(pitch - noteLabelToMidi(note.label)!);
            assert(
              error < 0.25,
              file + ' expected ' + note.label + ' at beat ' + note.startBeat + ', got MIDI ' + pitch,
            );
          }
          offset += beat * part.totalBars * part.beatsPerBar;
        }
      }
  },
);
