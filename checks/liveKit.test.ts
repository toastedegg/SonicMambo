import assert from 'node:assert/strict';
import test from 'node:test';
import { drumBeat, drumPhrase } from '../src/audio/drummer.ts';
import type { Hit } from '../src/audio/arrangement.ts';
import { drumRoom, playDrums } from '../tools/drums/liveKit.mjs';

const drumPart = drumPhrase([], 0, 32, { feel: 'driving', energy: 95, fill: 'toms' });
const dry = Array.from({ length: 32 }, (_, i) => drumBeat('hard-rock', i, false, drumPart)).flat();
const performed: Hit[] = playDrums(dry, 32);
const kicks = (hits: Hit[]) => hits.filter((h) => h.key === 36);

test('the live kit keeps every kick and the authored fill aligned across eight bars', () => {
  assert.deepEqual(kicks(performed), kicks(dry));
  assert.deepEqual(playDrums(dry, 32), performed);
  assert.deepEqual(
    performed.filter((h) => [41, 45].includes(h.key)),
    dry.filter((h) => [41, 45].includes(h.key)),
  );
  assert(performed.every((h) => h.at >= 0 && h.at < 32 && h.level > 0 && h.level <= 1));
  assert(performed.some((h) => h.key === 42 && h.level < 0.3));
  assert(performed.some((h) => h.key === 38 && h.level < 0.2));
  assert(performed.every((h, i) => !i || performed[i - 1].at <= h.at));
  const strikes = new Map<number, number>();
  for (const h of performed) {
    if (h.key === 36) continue;
    const tick = Math.round(h.at * 4);
    strikes.set(tick, (strikes.get(tick) ?? 0) + 1);
  }
  assert(Math.max(...strikes.values()) <= 2);
});

test('explicit hat and snare lanes keep their original events', () => {
  const override = { hats: '................', snare: '....x.......x...' };
  const phrase = drumPhrase([], 0, 4, override);
  const hits = Array.from({ length: 4 }, (_, i) => drumBeat('hard-rock', i, false, phrase))
    .flat()
    .sort((a, b) => a.at - b.at);
  assert.deepEqual(playDrums(hits, 4, 1, override), hits);
});

test('straight rock timing never shifts the subdivision of a shuffle', () => {
  const shuffle = { feel: 'shuffle' as const };
  const phrase = drumPhrase([], 0, 4, shuffle);
  const hits = Array.from({ length: 4 }, (_, i) => drumBeat('blues-shuffle', i, false, phrase)).flat();
  assert.deepEqual(playDrums(hits, 4, 0, shuffle), hits);
});

test('the room keeps silence silent and leaves a decaying stereo tail behind an on-time hit', () => {
  const rate = 44100;
  const samples = new Float32Array(rate * 2);
  drumRoom(samples, rate, rate);
  assert(samples.every((v) => v === 0));
  samples[0] = samples[1] = 0.5;
  drumRoom(samples, rate, rate);
  assert(samples[0] > 0.4);
  assert(samples.every(Number.isFinite));
  assert(samples.slice(200, rate / 2).some((v, i) => i % 2 === 0 && Math.abs(v - samples[201 + i]) > 0.001));
  assert(samples.slice(-1000).every((v) => Math.abs(v) < 0.0001));
});
