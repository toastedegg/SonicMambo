import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpeg from 'ffmpeg-static';
import { drumBeat, drumPhrase } from '../src/audio/drummer.ts';
import { layerIndex, layers, drumKeys } from '../src/audio/kit.ts';
import type { DrumDirection } from '../src/importers/songBook.ts';

function arrange(direction: DrumDirection, beats = 8) {
  const phrase = drumPhrase([{ startBeat: 4.5 }], 4, beats, direction);
  return Array.from({ length: beats }, (_, b) => drumBeat('hard-rock', b, false, phrase)).flat();
}

test('drums follow score attacks, preserve the opening kick and respect explicit lanes', () => {
  const hits = arrange({ feel: 'driving', fill: 'toms' });
  assert(hits.some((h) => h.key === 36 && h.at === 0));
  assert(hits.some((h) => h.key === 36 && Math.abs(h.at - 0.5) < 0.02));
  assert(!hits.some((h) => h.key === 36 && Math.abs(h.at - 4.5) < 0.02));
  const fill = hits.filter((h) => h.key === 45 || h.key === 41);
  assert.deepEqual(
    fill.map((h) => h.key),
    [45, 41],
  );
  assert(fill.every((h) => h.at >= 7 && h.at < 8));
  assert(!hits.some((h) => h.at > 7.1 && [42, 46, 51].includes(h.key)));
  const dry = arrange({ kick: 'X...............', snare: '....X.......X...', hats: '.'.repeat(16) });
  assert.deepEqual(
    dry.filter((h) => h.key === 36).map((h) => h.at),
    [0, 4],
  );
  assert(dry.every((h) => h.key === 36 || h.key === 40));
  assert.equal(dry.length, 6);
});

test('half-time moves the backbeat and shuffle delays the offbeat without tempo changes', () => {
  const half = arrange({ feel: 'half-time' }, 4);
  assert.deepEqual(
    half.filter((h) => h.key === 38).map((h) => Math.floor(h.at)),
    [2],
  );
  const shuffle = arrange({ feel: 'shuffle' }, 4);
  assert(shuffle.some((h) => h.key === 42 && Math.abs(h.at - 2 / 3) < 0.02));
  for (const feel of ['half-time', 'shuffle', 'straight', 'driving'] as const) {
    const hits = arrange({ feel, energy: 100 });
    assert(hits.every((h) => h.at >= 0 && h.at < 8 && h.level > 0 && h.level <= 1));
    assert.deepEqual(hits, arrange({ feel, energy: 100 }));
    assert(hits[0].level > arrange({ feel, energy: 20 })[0].level);
  }
});

test('five acoustic layers per voice, with neighbouring takes for repeated velocities', () => {
  for (const key of drumKeys) {
    const takes = layers.map((suffix) =>
      readFileSync('public/band/kit' + key + suffix + '.mp3').toString('base64'),
    );
    assert.equal(new Set(takes).size, 5);
  }
  for (let i = 0; i < 5; i++) {
    const level = (i + 0.5) / 5;
    assert.equal(layerIndex(level), i);
    assert.equal(Math.abs(layerIndex(level, i) - i), 1);
  }
});

test('agent command exports repeatable MIDI, JSON and a measured audio preview', () => {
  const temp = mkdtempSync(join(tmpdir(), 'sonic-drums-'));
  const run = (out: string, ...options: string[]) =>
    spawnSync(process.execPath, ['tools/drums/generate.mjs', '--out', join(temp, out), ...options], {
      encoding: 'utf8',
    });
  const wave = ffmpeg && existsSync(ffmpeg);
  const args = [
    '--island',
    'exchange',
    '--feel',
    'half-time',
    '--fill',
    'none',
    ...(wave ? [] : ['--midi-only']),
  ];
  const first = run('one', ...args);
  assert.equal(first.status, 0, first.stderr);
  const plan = join(temp, 'one', 'plan.json');
  assert.equal(run('two', '--plan', plan, '--midi-only').status, 0);
  const read = (folder: string, file: string) => readFileSync(join(temp, folder, file));
  for (const file of ['drums.mid', 'plan.json', 'hits.json'])
    assert(read('one', file).equals(read('two', file)));
  const file = read('one', 'drums.mid');
  assert.equal(file.toString('ascii', 0, 4), 'MThd');
  assert.equal(file.readUInt32BE(18), file.length - 22);
  const report = JSON.parse(read('one', 'analysis.json').toString());
  assert.equal(report.bars, 2);
  assert.deepEqual(report.warnings, []);
  if (wave) {
    assert.equal(read('one', 'drums.wav').toString('ascii', 0, 4), 'RIFF');
    assert.equal(report.audio.clippedSamples, 0);
    assert(report.audio.peakDbFS < 0 && report.audio.peakDbFS > -25);
  }
  assert.notEqual(run('one', '--plan', plan, '--midi-only').status, 0);
  assert.notEqual(run('bad', '--plan', plan, '--kick', 'x', '--midi-only').status, 0);
});
