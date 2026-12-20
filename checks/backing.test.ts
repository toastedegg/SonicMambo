import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import ffmpeg from 'ffmpeg-static';
import { rockBand, studioParts } from '../tools/drums/rockBand.mjs';
import { renderStudio, recordingPath } from '../tools/drums/studio.mjs';
import { bassPath, phraseBass } from '../tools/drums/bass.mjs';
import { renderSamples } from '../tools/drums/render.mjs';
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

test('studio arrangement sustains through a kick double and adds a short reply in bar two', () => {
  const kicks = [0, 0.75, 1.5, 2, 2.5, 3.5, 4, 4.75, 5.5, 6, 6.5, 7.5];
  const track = { bpm: 76, beats: 8, hits: kicks.map((at) => ({ key: 36, at, level: 0.92 })) };
  const original = rockBand(track, ['G', 'Em']);
  const before = structuredClone(original);
  const { bass, rhythm } = studioParts(original, track);
  assert.deepEqual(original, before);
  assert.equal(bass[0].at, 0);
  assert(bass[0].length > 1);
  assert.equal(rhythm[0].at, 0);
  assert.equal(rhythm[0].touch, 'hard');
  assert(rhythm.some((h: Hit) => h.at > 4.75 && h.at < 5 && h.length < 0.3));
  assert.equal(rhythm.find((h: Hit) => h.at === 6).touch, 'soft');
  for (const hit of [...bass, ...rhythm]) {
    assert(hit.at >= 0 && hit.at + hit.length <= track.beats && hit.length > 0);
  }
  assert.equal(recordingPath('black', 40, 'short'), join('Samples', 'black', 'stac', 'staccato_e3_rr1.wav'));
  assert.equal(recordingPath('green', 54, 'soft'), join('Samples', 'green', 'ord', 'twang_gb4_mf_rr2.wav'));
});

test('room and amp paths stay finite, leave silence silent and preserve stereo differences', () => {
  const samples = new Map<string, Float32Array>();
  // Inject a short pluck into the same decoded sample cache used by the renderer.
  const pluck = Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i * 0.063) * Math.exp(-i / 800));
  for (const side of ['green', 'black']) {
    samples.set(join('fixture', recordingPath(side, 40, 'hard')), pluck);
  }
  const band = {
    bpm: 76,
    beats: 4,
    hits: [{ channel: 'rhythm', key: 40, at: 0, level: 0.8, length: 1, touch: 'hard' }],
  };
  const audio = renderStudio(band, 'fixture', samples);
  assert.equal(audio.readInt16LE(44), 0);
  assert.notEqual(audio.readInt16LE(244), 0);
  assert.notEqual(audio.readInt16LE(244), audio.readInt16LE(246));
  assert.equal(audio.readInt16LE(audio.length - 2), 0);
});

test('bass articulations vary on repeated roots and connect adjacent pickups in register', () => {
  const note = (at: number, key: number, length = 0.38) => ({ at, key, length, level: 0.88 });
  const source = [
    note(0, 38, 1.45),
    note(1.51, 38),
    note(2, 38),
    note(2.5, 38),
    note(3, 47, 0.325),
    note(3.509, 32, 0.325),
    note(4, 30),
    note(6, 28, 2),
  ];
  const before = structuredClone(source);
  const played = phraseBass(source, 8);
  assert.deepEqual(source, before);
  assert.deepEqual(phraseBass(source, 8), played);
  assert.deepEqual(
    played.map((hit: Hit) => hit.key),
    [38, 38, 45, 38, 33, 32, 30, 28],
  );
  assert.equal(played[0].at, 0);
  assert.equal(played[6].at, 4);
  assert.equal(played[0].touch, 'f_rr1');
  assert.equal(played[5].touch, 'stac_rr1');
  assert.notEqual(played[1].touch, played[2].touch);
  for (const [i, h] of played.entries()) {
    assert(h.at + h.length <= (played[i + 1]?.at ?? 8));
    assert(h.length > 0 && h.level > 0 && h.level <= 1);
  }
  assert.throws(() => phraseBass([note(0, 31), note(0, 31)], 4), /separated/);
});

test('the sampled bass works without studio guitars and keeps rests silent', () => {
  const samples = new Map<string, Float32Array>();
  assert.equal(bassPath(28, 'f_rr1'), join('Samples', 'darkblack', 'reg', 'darkblack_e2_f_rr1.wav'));
  assert.equal(bassPath(30, 'stac_rr1'), join('Samples', 'darkblack', 'stac', 'darkblack_gb2_stac_rr1.wav'));
  const hit = { channel: 'bass', key: 28, at: 1, length: 1, level: 0.79, touch: 'f_rr1' };
  const track = { bpm: 60, beats: 4, hits: [hit] };
  const pluck = Float32Array.from({ length: 4410 }, (_, i) => Math.sin(i * 0.006) * Math.exp(-i / 1400));
  samples.set(join('fixture', bassPath(28, 'f_rr1')), pluck);
  const { audio, length } = renderSamples(track, samples, 'fixture');
  assert.equal(length, 4 * 44100);
  assert(audio.every(Number.isFinite));
  assert(audio.subarray(0, 2 * 44100).every((v) => v === 0));
  assert(audio.subarray(2 * 44100, 4 * 44100).some((v) => Math.abs(v) > 0.01));
  assert(audio.every((v, i) => v === audio[i ^ 1]));
  assert(audio.subarray(-4410).every((v) => Math.abs(v) < 1e-6));
  assert.throws(() => renderSamples(track, new Map(), 'missing'), /Missing bass take/);
});
