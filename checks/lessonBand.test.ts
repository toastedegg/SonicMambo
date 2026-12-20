import assert from 'node:assert/strict';
import test from 'node:test';
import { initialMix } from '../src/audio/arrangement.ts';
import { LessonBand } from '../src/audio/lessonBand.ts';
import type { GuitarCourse } from '../src/data/guitarCourses.ts';

const phrase = { backingId: 'entrance', totalBars: 2, beatsPerBar: 4, tempoBpm: 76 } as GuitarCourse;
const duration = (8 * 60) / 76;

function context() {
  const sources: Array<{ start: number; length: number; stopped: boolean }> = [];
  const gains: number[] = [];
  const ctx = {
    currentTime: 5,
    decodeAudioData: async () => ({ duration: duration + 2, numberOfChannels: 2 }),
    createBufferSource() {
      const log = { start: -1, length: -1, stopped: false };
      sources.push(log);
      return {
        start(when: number, offset: number, length: number) {
          assert.equal(offset, 0);
          log.start = when;
          log.length = length;
        },
        stop() {
          log.stopped = true;
        },
        connect: (node: GainNode) => node,
      };
    },
    createGain() {
      const index = gains.push(1) - 1;
      return {
        gain: {
          set value(n: number) {
            gains[index] = n;
          },
          setTargetAtTime(n: number) {
            gains[index] = n;
          },
          setValueAtTime() {},
          linearRampToValueAtTime() {},
        },
        connect: (node: GainNode) => node,
      };
    },
  } as unknown as AudioContext;
  return { ctx, sources, gains };
}

test('the current exercise loads once, mixes at unity and stops even a queued response', async (t) => {
  const fetches = t.mock.method(globalThis, 'fetch', async () => new Response('audio'));
  const player = new LessonBand();
  const { ctx, sources, gains } = context();
  assert.equal(await player.load(ctx, { ...phrase, backingId: undefined }), undefined);
  assert.equal(fetches.mock.calls.length, 0);
  const set = await player.load(ctx, phrase);
  assert(set);
  assert.equal(await player.load(ctx, phrase), set);
  assert.equal(fetches.mock.calls.length, 3);
  const mix = initialMix('hard-rock');
  const session = player.connect(ctx, {} as GainNode, set);
  session.play(10, mix);
  session.play(10 + duration, mix);
  assert.deepEqual(
    sources.map((s) => s.start),
    [10, 10, 10, 10 + duration, 10 + duration, 10 + duration],
  );
  assert(sources.every((s) => s.length > duration && s.length < duration + 60 / 76));
  assert(gains.every((g) => g === 1));
  session.update({ ...mix, bass: 0 });
  assert.equal(gains.filter((g) => g === 0).length, 2);
  player.stop();
  assert(sources.every((s) => s.stopped));
});

test('a partial pack never plays, and a fixed recording can be retried', async (t) => {
  const { ctx } = context();
  const player = new LessonBand();
  let missing = true;
  t.mock.method(
    globalThis,
    'fetch',
    async (path: string) => new Response('test', { status: missing && path.includes('-bass.') ? 404 : 200 }),
  );
  assert.equal(await player.load(ctx, phrase), undefined);
  missing = false;
  assert.equal((await player.load(ctx, phrase))?.tracks.length, 3);
});

test('a cancelled request cannot replace the next course or retain stale buffers', async (t) => {
  const { ctx } = context();
  const player = new LessonBand();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const requests = t.mock.method(globalThis, 'fetch', async (path: string) => {
    if (path.includes('entrance')) await pending;
    return new Response('audio');
  });
  const first = player.load(ctx, phrase);
  const next = { ...phrase, backingId: 'exchange' };
  const second = await player.load(ctx, next);
  finish();
  assert.equal(await first, undefined);
  assert.equal(await player.load(ctx, next), second);
  assert.equal(requests.mock.calls.length, 6);
});
