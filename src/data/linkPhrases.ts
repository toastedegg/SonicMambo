import type { CourseTabNote, GuitarCourse } from './guitarCourses.ts';

export interface PhraseSection {
  readonly name: string;
  readonly first: number;
  readonly last: number;
}

export type LinkedGuitarCourse = GuitarCourse & {
  readonly sections: readonly PhraseSection[];
};

const REQUIRED_BEATS_PER_BAR = 4;

export function linkPhrases(
  parts: readonly GuitarCourse[],
  id: string,
  title: string,
): LinkedGuitarCourse {
  if (parts.length === 0) {
    throw new Error('Cannot link an empty list of phrases');
  }

  const first = parts[0];
  if (!Number.isFinite(first.tempoBpm) || first.tempoBpm <= 0) {
    throw new Error(`Invalid tempoBpm ${first.tempoBpm} for phrase "${first.id}"`);
  }

  const barChords: string[] = [];
  const notes: CourseTabNote[] = [];
  const sections: PhraseSection[] = [];
  let barOffset = 0;

  for (let partIndex = 0; partIndex < parts.length; partIndex++) {
    const part = parts[partIndex];

    if (part.tempoBpm !== first.tempoBpm) {
      throw new Error(
        `Incompatible tempoBpm for phrase "${part.id}": expected ${first.tempoBpm}, got ${part.tempoBpm}`,
      );
    }

    if (part.beatsPerBar !== REQUIRED_BEATS_PER_BAR) {
      throw new Error(
        `Unsupported meter for phrase "${part.id}": expected ${REQUIRED_BEATS_PER_BAR}/4, got ${part.beatsPerBar}/4`,
      );
    }

    if (!Number.isInteger(part.totalBars) || part.totalBars <= 0) {
      throw new Error(
        `Invalid totalBars ${part.totalBars} for phrase "${part.id}": expected a positive integer`,
      );
    }

    if (part.barChords.length !== part.totalBars) {
      throw new Error(
        `Expected ${part.totalBars} barChords for phrase "${part.id}", got ${part.barChords.length}`,
      );
    }

    const firstBar = barOffset + 1;
    const lastBar = barOffset + part.totalBars;
    const beatOffset = barOffset * REQUIRED_BEATS_PER_BAR;

    sections.push({
      name: part.title,
      first: firstBar,
      last: lastBar,
    });

    barChords.push(...part.barChords);

    for (let noteIndex = 0; noteIndex < part.notes.length; noteIndex++) {
      const note = part.notes[noteIndex];
      if (!Number.isInteger(note.bar) || note.bar < 1 || note.bar > part.totalBars) {
        throw new Error(
          `Note "${note.id}" in phrase "${part.id}" has bar ${note.bar} outside 1..${part.totalBars}`,
        );
      }

      notes.push({
        ...note,
        id: `${id}-p${partIndex + 1}-n${noteIndex + 1}-${note.id}`,
        bar: note.bar + barOffset,
        startBeat: note.startBeat + beatOffset,
      });
    }

    barOffset = lastBar;
  }

  return {
    ...first,
    id,
    title,
    totalBars: barOffset,
    barChords,
    notes,
    sections,
  };
}
