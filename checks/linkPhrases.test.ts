import assert from 'node:assert/strict';
import test from 'node:test';
import type { CourseTabNote, GuitarCourse } from '../src/data/guitarCourses.ts';
import { linkPhrases } from '../src/data/linkPhrases.ts';

function makeNote(
  id: string,
  bar: number,
  beatInBar: number,
  overrides: Partial<CourseTabNote> = {},
): CourseTabNote {
  return {
    id,
    label: 'E3',
    bar,
    beatInBar,
    startBeat: (bar - 1) * 4 + beatInBar,
    durationBeats: 1,
    stringNum: 4,
    fret: 2,
    isAnchor: beatInBar === 0,
    ...overrides,
  };
}

function makeCourse(overrides: Partial<GuitarCourse> = {}): GuitarCourse {
  return {
    id: 'phrase-a',
    order: 2,
    chapterId: 'midnight-blues',
    title: 'Opening Phrase',
    subtitle: 'First phrase subtitle',
    styleLabel: 'Electric Blues',
    keySignature: 'E Minor',
    tempoBpm: 90,
    beatsPerBar: 4,
    totalBars: 1,
    defaultGroove: 'blues-shuffle',
    barChords: ['Em7'],
    notes: [makeNote('n1', 1, 0, { tech: 'slide' })],
    ...overrides,
  };
}

test('links two parts, preserving first part metadata, techniques, and unique ids without mutation', () => {
  const partA = makeCourse({
    id: 'a',
    order: 3,
    chapterId: 'marshall-rock',
    title: 'Verse Riff',
    subtitle: 'Keep me',
    styleLabel: 'Hard Rock',
    keySignature: 'A Minor',
    tempoBpm: 96,
    beatsPerBar: 4,
    totalBars: 1,
    defaultGroove: 'hard-rock',
    barChords: ['Am'],
    notes: [makeNote('n1', 1, 0.5, { label: 'A3', fret: 7, tech: 'hammer' })],
  });

  const partB = makeCourse({
    id: 'b',
    order: 9,
    chapterId: 'sunburst-mastery',
    title: 'Answer Lick',
    subtitle: 'Ignore me',
    styleLabel: 'Country Lead',
    keySignature: 'D Major',
    tempoBpm: 96,
    beatsPerBar: 4,
    totalBars: 2,
    defaultGroove: 'country-train',
    barChords: ['G', 'Am'],
    notes: [
      makeNote('n1', 1, 1.5, { label: 'C4', stringNum: 2, fret: 1, tech: 'vibrato' }),
      makeNote('n2', 2, 3, { label: 'E4', stringNum: 1, fret: 0 }),
    ],
  });

  const partASnapshot = structuredClone(partA);
  const partBSnapshot = structuredClone(partB);

  const linked = linkPhrases([partA, partB], 'combined-1', 'Full Riff');

  assert.equal(linked.id, 'combined-1');
  assert.equal(linked.title, 'Full Riff');
  assert.equal(linked.order, 3);
  assert.equal(linked.chapterId, 'marshall-rock');
  assert.equal(linked.subtitle, 'Keep me');
  assert.equal(linked.styleLabel, 'Hard Rock');
  assert.equal(linked.keySignature, 'A Minor');
  assert.equal(linked.tempoBpm, 96);
  assert.equal(linked.beatsPerBar, 4);
  assert.equal(linked.defaultGroove, 'hard-rock');
  assert.equal(linked.totalBars, 3);
  assert.deepEqual(linked.barChords, ['Am', 'G', 'Am']);
  assert.deepEqual(linked.sections, [
    { name: 'Verse Riff', first: 1, last: 1 },
    { name: 'Answer Lick', first: 2, last: 3 },
  ]);

  assert.equal(linked.notes.length, 3);
  assert.deepEqual(
    linked.notes.map((n) => ({
      bar: n.bar,
      beatInBar: n.beatInBar,
      startBeat: n.startBeat,
      label: n.label,
      tech: n.tech,
    })),
    [
      { bar: 1, beatInBar: 0.5, startBeat: 0.5, label: 'A3', tech: 'hammer' },
      { bar: 2, beatInBar: 1.5, startBeat: 5.5, label: 'C4', tech: 'vibrato' },
      { bar: 3, beatInBar: 3, startBeat: 11, label: 'E4', tech: undefined },
    ],
  );

  const ids = linked.notes.map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const noteId of ids) {
    assert.notEqual(noteId, 'n1');
    assert.notEqual(noteId, 'n2');
  }

  assert.deepEqual(partA, partASnapshot);
  assert.deepEqual(partB, partBSnapshot);
});

test('offsets second part properly when first part spans multiple bars', () => {
  const partA = makeCourse({
    id: 'multi-bar-a',
    title: 'Intro (4 bars)',
    tempoBpm: 80,
    totalBars: 4,
    barChords: ['Em7', 'A7', 'Em7', 'B7'],
    notes: [
      makeNote('a1', 1, 0),
      makeNote('a2', 4, 2.5, { tech: 'vibrato' }),
    ],
  });

  const partB = makeCourse({
    id: 'multi-bar-b',
    title: 'Turnaround (2 bars)',
    tempoBpm: 80,
    totalBars: 2,
    barChords: ['C7', 'B7'],
    notes: [
      makeNote('b1', 1, 0.25, { tech: 'pull' }),
      makeNote('b2', 2, 3.75, { tech: 'slide' }),
    ],
  });

  const linked = linkPhrases([partA, partB], 'six-bar', 'Six-Bar Study');

  assert.equal(linked.totalBars, 6);
  assert.deepEqual(linked.barChords, ['Em7', 'A7', 'Em7', 'B7', 'C7', 'B7']);
  assert.deepEqual(linked.sections, [
    { name: 'Intro (4 bars)', first: 1, last: 4 },
    { name: 'Turnaround (2 bars)', first: 5, last: 6 },
  ]);

  assert.deepEqual(
    linked.notes.map((n) => ({ bar: n.bar, beatInBar: n.beatInBar, startBeat: n.startBeat, tech: n.tech })),
    [
      { bar: 1, beatInBar: 0, startBeat: 0, tech: undefined },
      { bar: 4, beatInBar: 2.5, startBeat: 14.5, tech: 'vibrato' },
      { bar: 5, beatInBar: 0.25, startBeat: 16.25, tech: 'pull' },
      { bar: 6, beatInBar: 3.75, startBeat: 23.75, tech: 'slide' },
    ],
  );
});

test('assigns unique new ids when linking the same phrase twice', () => {
  const part = makeCourse({ totalBars: 2, barChords: ['Em7', 'A7'] });
  const linked = linkPhrases([part, part], 'dup', 'Doubled');
  assert.equal(linked.notes.length, 2);
  assert.notEqual(linked.notes[0].id, linked.notes[1].id);
  assert.notEqual(linked.notes[0].id, part.notes[0].id);
  assert.notEqual(linked.notes[1].id, part.notes[0].id);
});

test('throws on invalid inputs', () => {
  const valid = makeCourse();

  assert.throws(() => linkPhrases([], 'empty', 'Empty'), /empty/i);

  assert.throws(
    () => linkPhrases([valid, makeCourse({ id: 'slow', tempoBpm: 72 })], 'bad-bpm', 'Bad BPM'),
    /tempo/i,
  );

  assert.throws(
    () => linkPhrases([makeCourse({ id: 'waltz', beatsPerBar: 3 })], 'bad-meter-1', 'Bad Meter'),
    /4\/4/,
  );

  assert.throws(
    () => linkPhrases([valid, makeCourse({ id: 'waltz-2', beatsPerBar: 3 })], 'bad-meter-2', 'Bad Meter'),
    /4\/4/,
  );

  assert.throws(
    () => linkPhrases([makeCourse({ id: 'zero-bpm', tempoBpm: 0 })], 'zero-bpm', 'Zero BPM'),
    /tempo/i,
  );

  assert.throws(
    () =>
      linkPhrases(
        [makeCourse({ id: 'bad-chords', totalBars: 2, barChords: ['Em7'] })],
        'bad-chords',
        'Bad Chords',
      ),
    /barChords/i,
  );

  assert.throws(
    () =>
      linkPhrases(
        [makeCourse({ id: 'zero-bars', totalBars: 0, barChords: [] })],
        'zero-bars',
        'Zero Bars',
      ),
    /totalBars/i,
  );

  assert.throws(
    () =>
      linkPhrases(
        [makeCourse({ id: 'oob-note', totalBars: 1, barChords: ['Em7'], notes: [makeNote('x', 2, 0)] })],
        'oob',
        'OOB',
      ),
    /bar 2/i,
  );
});
