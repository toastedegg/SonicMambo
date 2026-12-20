import assert from 'node:assert/strict';
import test from 'node:test';
import {
  nextPracticeRound,
  type PracticeReview,
  type PracticeRound,
} from '../src/utils/nextPracticeRound.ts';

const clear = (hits = 4, total = 4): PracticeReview => ({
  kind: 'clear',
  hits,
  total,
  missedBar: -1,
  extra: 0,
});

const pitch = (missedBar: number): PracticeReview => ({
  kind: 'pitch',
  hits: 3,
  total: 5,
  missedBar,
  extra: 0,
});

const quiet = (missedBar = 0): PracticeReview => ({
  kind: 'quiet',
  hits: 0,
  total: 5,
  missedBar,
  extra: 0,
});

const multiPhraseCourse: readonly PracticeRound[] = [
  { first: 0, last: 1, step: 'echo' },
  { first: 2, last: 3, step: 'echo' },
  { first: 0, last: 3, step: 'join' },
  { first: 0, last: 3, step: 'recall' },
];

const singlePhraseCourse: readonly PracticeRound[] = [
  { first: 0, last: 1, step: 'echo' },
  { first: 0, last: 1, step: 'cue' },
  { first: 0, last: 1, step: 'recall' },
];

test('pass criteria allow clear or one minor timing/missing error at >=80%, >=5 targets, extra===0', () => {
  const passCases: PracticeReview[] = [
    clear(3, 3),
    clear(5, 5),
    { kind: 'timing', hits: 5, total: 5, missedBar: 0, extra: 0 },
    { kind: 'timing', hits: 4, total: 5, missedBar: 0, extra: 0 },
    { kind: 'missing', hits: 4, total: 5, missedBar: 1, extra: 0 },
    { kind: 'missing', hits: 9, total: 10, missedBar: 1, extra: 0 },
  ];

  for (const review of passCases) {
    const result = nextPracticeRound(singlePhraseCourse, 0, false, undefined, review);
    assert.equal(result.pass, true, `expected pass for ${JSON.stringify(review)}`);
  }

  const failCases: PracticeReview[] = [
    { kind: 'clear', hits: 5, total: 5, missedBar: -1, extra: 1 },
    { kind: 'timing', hits: 4, total: 4, missedBar: 0, extra: 0 },
    { kind: 'missing', hits: 3, total: 4, missedBar: 0, extra: 0 },
    { kind: 'timing', hits: 3, total: 5, missedBar: 0, extra: 0 },
    { kind: 'missing', hits: 8, total: 10, missedBar: 0, extra: 0 },
    { kind: 'timing', hits: 4, total: 5, missedBar: 0, extra: 1 },
    { kind: 'pitch', hits: 4, total: 5, missedBar: 0, extra: 0 },
    { kind: 'extra', hits: 5, total: 5, missedBar: 0, extra: 1 },
    { kind: 'quiet', hits: 0, total: 5, missedBar: 0, extra: 0 },
    { kind: 'unknown', hits: 5, total: 5, missedBar: 0, extra: 0 },
  ];

  for (const review of failCases) {
    const result = nextPracticeRound(singlePhraseCourse, 0, false, undefined, review);
    assert.equal(result.pass, false, `expected fail for ${JSON.stringify(review)}`);
  }
});

test('advances on pass and completes only on unguided final recall', () => {
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 0, false, undefined, clear()),
    { pass: true, complete: false, next: 1, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 1, false, undefined, clear()),
    { pass: true, complete: false, next: 2, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 2, false, undefined, {
      kind: 'timing',
      hits: 4,
      total: 5,
      missedBar: 1,
      extra: 0,
    }),
    { pass: true, complete: true, next: 2, guided: false },
  );

  // Non-final recall advances without completing
  const twoRecall: readonly PracticeRound[] = [
    { first: 0, last: 0, step: 'recall' },
    { first: 1, last: 1, step: 'recall' },
  ];
  assert.deepEqual(
    nextPracticeRound(twoRecall, 0, false, undefined, clear()),
    { pass: true, complete: false, next: 1, guided: false },
  );

  // Final non-recall rounds never complete
  for (const step of ['echo', 'cue', 'join', undefined] as const) {
    assert.deepEqual(
      nextPracticeRound([{ first: 0, last: 1, step }], 0, false, undefined, clear()),
      { pass: true, complete: false, next: 0, guided: false },
    );
  }
});

test('guided override applies only to cue and recall and never completes guided replay', () => {
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 1, true, undefined, clear()),
    { pass: true, complete: false, next: 1, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 2, true, undefined, clear()),
    { pass: true, complete: false, next: 2, guided: false },
  );

  // Echo and join always play the guide; guided flag does not force a repeat
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 0, true, undefined, clear()),
    { pass: true, complete: false, next: 1, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 2, true, undefined, clear()),
    { pass: true, complete: false, next: 3, guided: false },
  );
});

test('misses on echo, cue, and single-phrase recall follow retry guidance rules', () => {
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 0, false, undefined, pitch(0)),
    { pass: false, complete: false, next: 0, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 1, false, undefined, pitch(0)),
    { pass: false, complete: false, next: 1, guided: true },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 1, false, undefined, quiet(0)),
    { pass: false, complete: false, next: 1, guided: true },
  );
  assert.deepEqual(
    nextPracticeRound(singlePhraseCourse, 2, false, undefined, pitch(0)),
    { pass: false, complete: false, next: 2, guided: true },
  );
});

test('multi-phrase join/recall repairs only the echo containing missedBar and returns directly', () => {
  // Non-quiet miss on join jumps to bar 2-3 echo (index 1)
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 2, false, undefined, pitch(2)),
    { pass: false, complete: false, next: 1, guided: false, returnTo: 2 },
  );

  // Non-quiet miss on recall jumps to bar 0-1 echo (index 0)
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 3, false, undefined, pitch(1)),
    { pass: false, complete: false, next: 0, guided: false, returnTo: 3 },
  );

  // Repair failure stays in repair and preserves returnTo (including quiet)
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 0, false, 3, pitch(0)),
    { pass: false, complete: false, next: 0, guided: false, returnTo: 3 },
  );
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 0, false, 3, quiet(0)),
    { pass: false, complete: false, next: 0, guided: false, returnTo: 3 },
  );

  // Repair pass returns directly to original failed round without repeating other stages
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 0, false, 3, {
      kind: 'missing',
      hits: 4,
      total: 5,
      missedBar: 0,
      extra: 0,
    }),
    { pass: true, complete: false, next: 3, guided: false },
  );
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 1, false, 2, clear()),
    { pass: true, complete: false, next: 2, guided: false },
  );

  // Quiet avoids repair on both recall (guided retry) and join (repeat un-overridden)
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 3, false, undefined, quiet(2)),
    { pass: false, complete: false, next: 3, guided: true },
  );
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 2, false, undefined, quiet(2)),
    { pass: false, complete: false, next: 2, guided: false },
  );

  // Out-of-range missedBar falls back without jumping to repair
  assert.deepEqual(
    nextPracticeRound(multiPhraseCourse, 3, false, undefined, pitch(9)),
    { pass: false, complete: false, next: 3, guided: true },
  );
});

test('nested echo rounds repair the shortest echo containing missedBar', () => {
  const treeCourse: readonly PracticeRound[] = [
    { first: 0, last: 0, step: 'echo' },
    { first: 1, last: 1, step: 'echo' },
    { first: 0, last: 1, step: 'echo' },
    { first: 2, last: 3, step: 'echo' },
    { first: 0, last: 3, step: 'recall' },
  ];

  assert.deepEqual(
    nextPracticeRound(treeCourse, 4, false, undefined, pitch(1)),
    { pass: false, complete: false, next: 1, guided: false, returnTo: 4 },
  );
  assert.deepEqual(
    nextPracticeRound(treeCourse, 4, false, undefined, pitch(3)),
    { pass: false, complete: false, next: 3, guided: false, returnTo: 4 },
  );
});
