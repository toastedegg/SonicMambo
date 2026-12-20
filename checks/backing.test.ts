import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ffmpeg from 'ffmpeg-static';
import { rockBand } from '../tools/drums/rockBand.mjs';
import { midi } from '../tools/drums/midi.mjs';
import type { Hit } from '../src/audio/arrangement.ts';

test('bass follows kick and chord changes while strums ring across subdivisions', () => {
  const kicks = [0, 0.5, 1.5, 2.5, 3.5].map((at) => ({ key: 36, at, level: 0.9 }));
  const track = { bpm: 76, beats: 4, hits: [...kicks, { key: 40, at: 1, level: 1 }] };
  const band = rockBand(track, ['A / Em']);
  assert.deepEqual(band, rockBand(track, ['A / Em']));
  const { bass, rhythm } = band;
  assert.deepEqual(
    bass.map((h: Hit) => h.at),
    [0, 0.5, 1.5, 2, 2.5, 3.5],
  );
  assert.equal(bass[0].key, 33);
  assert.equal(bass[3].key, 28);
  assert.equal(rhythm[0].at, 0);
  assert(rhythm[0].length > 1);
  assert.deepEqual(
    rhythm.map((h: Hit) => h.key),
    [45, 52, 57, 52, 45, 40, 47, 52],
  );
  for (const hit of [...bass, ...rhythm]) {
    assert(hit.at + hit.length <= 4 && hit.length > 0);
    assert(hit.level > 0 && hit.level <= 1);
  }
  assert.throws(() => rockBand(track, []), /chord entry/);
});

test('guitar low E stays MIDI 40, with a pitched note-off after the written beat', () => {
  const file = midi({ bpm: 76, beats: 4, hits: [{ key: 40, at: 0, length: 1, level: 1 }] }, 'rhythm');
  // One beat at 960 PPQ is the variable-length delta 0x87 0x40.
  assert(file.includes(Buffer.from([0x91, 40, 127, 0x87, 0x40, 0x81, 40, 0])));
});

test('backing export keeps the score and drum part aligned, with separate playable MIDI files', () => {
  const out = mkdtempSync(join(tmpdir(), 'mambo-band-'));
  const wave = ffmpeg && existsSync(ffmpeg);
  const command = ['tools/drums/generate.mjs', '--island', 'entrance', '--backing', '--out', out];
  const result = spawnSync(process.execPath, wave ? command : [...command, '--midi-only'], {
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const read = (name: string) => readFileSync(join(out, name));
  const band = JSON.parse(read('band.json').toString());
  const drums = JSON.parse(read('hits.json').toString());
  assert.deepEqual(band.chords, ['G', 'Em']);
  assert.equal(band.beats, 8);
  assert.equal(band.bpm, drums.bpm);
  assert.deepEqual(
    band.hits.filter((hit: Hit) => hit.channel === 'drums'),
    drums.hits,
  );
  for (const part of ['drums', 'bass', 'rhythm']) {
    const file = read(part + '.mid');
    assert.equal(file.toString('ascii', 0, 4), 'MThd');
    assert.equal(file.readUInt32BE(18), file.length - 22);
    assert(band.hits.some((hit: Hit) => hit.channel === part && hit.at === 0));
  }
  if (wave) {
    const report = JSON.parse(read('analysis.json').toString());
    assert.equal(report.bandAudio.clippedSamples, 0);
    assert(report.bandAudio.peakDbFS < 0 && report.bandAudio.peakDbFS > -25);
    assert.equal(read('band.wav').toString('ascii', 0, 4), 'RIFF');
    assert(!read('band.wav').equals(read('drums.wav')));
  }
});
