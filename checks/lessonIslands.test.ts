import assert from 'node:assert/strict';
import test from 'node:test';
import { lessonIslands } from '../src/data/lessonIslands.ts';

function phrase(...parts: string[]) {
  const exercises = parts.length > 1 ? [...parts, 'Together'] : parts;
  return Object.freeze([
    ...exercises.map((id) => ({ id, lesson: 'notes' as const })),
    { id: 'Play in time', lesson: 'groove' as const },
    { id: 'From memory', lesson: 'finale' as const },
  ]);
}

test('empty lessons have no islands', () => {
  assert.deepEqual(
    lessonIslands([], () => false),
    [],
  );
});

test('six phrases give eighteen islands even when the number of parts varies', () => {
  const phrases = [
    phrase('High run', 'Lower answer'),
    phrase('Riff'),
    phrase('Lead A', 'Lead B', 'Lead C'),
    phrase('Pickup'),
    phrase('Turnaround'),
    phrase('Climb'),
  ];
  const path = phrases.flatMap((stages) => {
    const groups = lessonIslands(stages, () => false);
    assert.deepEqual(
      groups.map((group) => group.lesson),
      ['notes', 'groove', 'finale'],
    );
    const flattened = groups.flatMap((group) => group.steps);
    assert.equal(flattened.length, stages.length);
    flattened.forEach((step, i) => assert.equal(step, stages[i]));
    return groups;
  });
  assert.equal(path.length, 18);
  assert.deepEqual(
    path[0].steps.map((step) => step.id),
    ['High run', 'Lower answer', 'Together'],
  );
});

test('Notes resumes on the first unfinished exercise, including Together', () => {
  const stages = phrase('High run', 'Lower answer');
  const [notes] = lessonIslands(stages, (s) => s.id === 'High run' || s.id === 'Together');
  assert.equal(notes.entry, stages[1]);
  assert.equal(notes.completedSteps, 2);
  assert.equal(notes.complete, false);
  const [join] = lessonIslands(stages, (s) => s.lesson === 'notes' && s.id !== 'Together');
  assert.equal(join.entry, stages[2]);
});

test('completed islands reopen at their first exercise for review', () => {
  for (const group of lessonIslands(phrase('A', 'B', 'C'), () => true)) {
    assert.equal(group.complete, true);
    assert.equal(group.completedSteps, group.steps.length);
    assert.equal(group.entry, group.steps[0]);
  }
});
