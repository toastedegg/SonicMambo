import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planStages } from '../src/utils/planStages.ts';

function notesFromCounts(counts: readonly number[], startBar = 1): { bar: number }[] {
  const notes: { bar: number }[] = [];
  for (let i = 0; i < counts.length; i += 1) {
    for (let n = 0; n < counts[i]; n += 1) {
      notes.push({ bar: startBar + i });
    }
  }
  return notes;
}

test('two 7-note bars produce echo cue echo cue join recall across stages 1,1,2,2,3,3', () => {
  const notes = notesFromCounts([7, 7]);
  assert.deepEqual(planStages(notes, 1, 2), [
    { first: 1, last: 1, step: 'echo', stage: 1, stages: 3 },
    { first: 1, last: 1, step: 'cue', stage: 1, stages: 3 },
    { first: 2, last: 2, step: 'echo', stage: 2, stages: 3 },
    { first: 2, last: 2, step: 'cue', stage: 2, stages: 3 },
    { first: 1, last: 2, step: 'join', stage: 3, stages: 3 },
    { first: 1, last: 2, step: 'recall', stage: 3, stages: 3 },
  ]);
});

test('empty notes, inverted selection, invalid range, and out-of-range notes return []', () => {
  assert.deepEqual(planStages([], 1, 4), []);
  assert.deepEqual(planStages(notesFromCounts([5, 5]), 3, 2), []);
  assert.deepEqual(planStages(notesFromCounts([5, 5]), 0, 2), []);
  assert.deepEqual(planStages(notesFromCounts([5, 5]), 1.5, 2), []);
  assert.deepEqual(planStages(notesFromCounts([5, 5], 1), 3, 5), []);
});

test('single phrase emits only echo, cue, recall sharing stage 1 of 1', () => {
  assert.deepEqual(planStages(notesFromCounts([4]), 1, 1), [
    { first: 1, last: 1, step: 'echo', stage: 1, stages: 1 },
    { first: 1, last: 1, step: 'cue', stage: 1, stages: 1 },
    { first: 1, last: 1, step: 'recall', stage: 1, stages: 1 },
  ]);

  // Total notes < 4 cannot avoid being under 4, still collapses to one phrase
  assert.deepEqual(planStages(notesFromCounts([1, 2]), 1, 2), [
    { first: 1, last: 2, step: 'echo', stage: 1, stages: 1 },
    { first: 1, last: 2, step: 'cue', stage: 1, stages: 1 },
    { first: 1, last: 2, step: 'recall', stage: 1, stages: 1 },
  ]);
});

test('sparse leading, middle, and trailing edges merge with neighbors', () => {
  // Sparse leading and trailing bars
  assert.deepEqual(planStages(notesFromCounts([2, 5, 5, 1]), 1, 4), [
    { first: 1, last: 2, step: 'echo', stage: 1, stages: 3 },
    { first: 1, last: 2, step: 'cue', stage: 1, stages: 3 },
    { first: 3, last: 4, step: 'echo', stage: 2, stages: 3 },
    { first: 3, last: 4, step: 'cue', stage: 2, stages: 3 },
    { first: 1, last: 4, step: 'join', stage: 3, stages: 3 },
    { first: 1, last: 4, step: 'recall', stage: 3, stages: 3 },
  ]);

  // Adjacent sparse bars pair with each other rather than swallowing dense neighbors
  assert.deepEqual(planStages(notesFromCounts([5, 2, 2, 5]), 1, 4), [
    { first: 1, last: 1, step: 'echo', stage: 1, stages: 4 },
    { first: 1, last: 1, step: 'cue', stage: 1, stages: 4 },
    { first: 2, last: 3, step: 'echo', stage: 2, stages: 4 },
    { first: 2, last: 3, step: 'cue', stage: 2, stages: 4 },
    { first: 4, last: 4, step: 'echo', stage: 3, stages: 4 },
    { first: 4, last: 4, step: 'cue', stage: 3, stages: 4 },
    { first: 1, last: 4, step: 'join', stage: 4, stages: 4 },
    { first: 1, last: 4, step: 'recall', stage: 4, stages: 4 },
  ]);

  // Trailing fragment after dense bar
  assert.deepEqual(planStages(notesFromCounts([4, 4, 2]), 1, 3), [
    { first: 1, last: 1, step: 'echo', stage: 1, stages: 3 },
    { first: 1, last: 1, step: 'cue', stage: 1, stages: 3 },
    { first: 2, last: 3, step: 'echo', stage: 2, stages: 3 },
    { first: 2, last: 3, step: 'cue', stage: 2, stages: 3 },
    { first: 1, last: 3, step: 'join', stage: 3, stages: 3 },
    { first: 1, last: 3, step: 'recall', stage: 3, stages: 3 },
  ]);
});

test('subranges only inspect notes inside the inclusive selection and preserve bar numbers', () => {
  const notes = notesFromCounts([1, 5, 2, 4, 1], 1);
  assert.deepEqual(planStages(notes, 2, 4), [
    { first: 2, last: 2, step: 'echo', stage: 1, stages: 3 },
    { first: 2, last: 2, step: 'cue', stage: 1, stages: 3 },
    { first: 3, last: 4, step: 'echo', stage: 2, stages: 3 },
    { first: 3, last: 4, step: 'cue', stage: 2, stages: 3 },
    { first: 2, last: 4, step: 'join', stage: 3, stages: 3 },
    { first: 2, last: 4, step: 'recall', stage: 3, stages: 3 },
  ]);
});

test('respects section boundaries when practical and still merges wholly sparse sections', () => {
  // Without sections [5, 2, 2, 5] pairs bars 2-3; with sections at 1..2 and 3..4, boundary holds
  const notes = notesFromCounts([5, 2, 2, 5]);
  assert.deepEqual(
    planStages(notes, 1, 4, [
      { first: 1, last: 2 },
      { first: 3, last: 4 },
    ]),
    [
      { first: 1, last: 2, step: 'echo', stage: 1, stages: 3 },
      { first: 1, last: 2, step: 'cue', stage: 1, stages: 3 },
      { first: 3, last: 4, step: 'echo', stage: 2, stages: 3 },
      { first: 3, last: 4, step: 'cue', stage: 2, stages: 3 },
      { first: 1, last: 4, step: 'join', stage: 3, stages: 3 },
      { first: 1, last: 4, step: 'recall', stage: 3, stages: 3 },
    ],
  );

  // Wholly sparse section [1,2] (3 notes) merges across boundary to avoid standalone 3-note phrase
  const sparseSectionNotes = notesFromCounts([2, 1, 5, 5]);
  assert.deepEqual(
    planStages(sparseSectionNotes, 1, 4, [
      { first: 1, last: 2 },
      { first: 3, last: 4 },
    ]),
    [
      { first: 1, last: 3, step: 'echo', stage: 1, stages: 3 },
      { first: 1, last: 3, step: 'cue', stage: 1, stages: 3 },
      { first: 4, last: 4, step: 'echo', stage: 2, stages: 3 },
      { first: 4, last: 4, step: 'cue', stage: 2, stages: 3 },
      { first: 1, last: 4, step: 'join', stage: 3, stages: 3 },
      { first: 1, last: 4, step: 'recall', stage: 3, stages: 3 },
    ],
  );
});

test('learning pass covers every bar exactly once with rest bars merged', () => {
  const notes = notesFromCounts([4, 0, 0, 4, 2]);
  const plan = planStages(notes, 1, 5);
  const learnedBars: number[] = [];
  for (const item of plan) {
    if (item.step === 'echo') {
      for (let b = item.first; b <= item.last; b += 1) learnedBars.push(b);
    }
  }
  assert.deepEqual(learnedBars, [1, 2, 3, 4, 5]);
  assert.deepEqual(plan.slice(-2), [
    { first: 1, last: 5, step: 'join', stage: 3, stages: 3 },
    { first: 1, last: 5, step: 'recall', stage: 3, stages: 3 },
  ]);
});
