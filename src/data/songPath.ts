import { openGuitarScore, MAX_SCORE_BYTES } from '../importers/guitarScore';
import { type SongBook, parseSongBook, serializeSongBook } from '../importers/songBook';
import type { GuitarCourse } from './guitarCourses';
import { lessonIslands } from './lessonIslands';
import { linkPhrases } from './linkPhrases';
import { readCourseProgress } from '../utils/courseProgress';
import scaleData from './bluesScale.json';
import scaleXml from './bluesScale.musicxml?raw';
import phrasingData from './bluesPhrasing.json';
import phrasingXml from './bluesPhrasing.musicxml?raw';
import { recordingId } from './recordingId';
import score from './lead.musicxml?raw';
import data from './song.json';
import artworkFiles from '../../art/islands.json';

const artworkById = new Map(Object.entries(artworkFiles));
export const standardBook = parseSongBook(JSON.stringify({ ...data, xml: score }));
export const builtins = [
  standardBook,
  parseSongBook(JSON.stringify({ ...scaleData, xml: scaleXml })),
  parseSongBook(JSON.stringify({ ...phrasingData, xml: phrasingXml })),
];
const slot = 'sonicmambo:active-book:v1';
// Clip indexes in recordingDeck, in the order of the source MusicXML parts.
const references = [3, 2, 4, 0, 1, 10, 9];
export const labels = { notes: 'Notes', groove: 'Groove', finale: 'Performance' } as const;
export function buildPath(book: SongBook) {
  if (new TextEncoder().encode(book.xml).length > MAX_SCORE_BYTES) throw Error('Choose MusicXML under 2 MB.');
  const source = openGuitarScore(book.xml);
  const sections = new Map<number, ReturnType<typeof source.read>>();
  return book.islands.map((island, index) => {
    const parts = island.parts.map((part) => {
      if (!sections.has(part)) sections.set(part, source.read(part));
      const section = sections.get(part)!;
      if (section.notes[0].startBeat !== 0)
        throw Error('Start each course part on beat one. Use the score importer for pickups.');
      return {
        ...section,
        id: book.id + '-' + island.id + '-' + part,
        title: source.names[part],
        keySignature: island.scale,
        drums: island.drums,
        defaultGroove: island.scale === 'E blues' ? ('blues-shuffle' as const) : ('hard-rock' as const),
      };
    });
    const combined = linkPhrases(parts, book.id + '-' + island.id, island.name);
    function stage(
      lesson: keyof typeof labels,
      course: GuitarCourse,
      position: number | string,
      name: string,
    ) {
      const reference =
        book !== standardBook
          ? undefined
          : typeof position === 'number' && !(lesson === 'finale' && parts.length > 1)
            ? references[island.parts[position]]
            : island.id === 'exchange'
              ? 5
              : undefined;
      // Only the bundled score can opt into prepared backing. A user can
      // import a different score with identical names or island IDs.
      const separate = lesson === 'notes' && parts.length > 1 && typeof position === 'number';
      const backingId = recordingId(book.id, island.id, separate ? island.parts[position] : undefined);
      return {
        reference,
        id: ['island', book.id, island.id, lesson, position].join(':'),
        course: builtins.includes(book) ? { ...course, backingId } : course,
        lesson,
        index,
        name,
      };
    }
    const stages = parts.map((part, i) =>
      stage('notes', part, i, parts.length > 1 ? part.title : island.name),
    );
    if (parts.length > 1) stages.push(stage('notes', combined, 'combined', 'Together'));
    stages.push(stage('groove', combined, parts.length > 1 ? 'combined' : 0, island.name));
    stages.push(stage('finale', combined, 0, island.name));
    const artwork = artworkById.get(island.id) ?? artworkFiles.pickup;
    return { ...island, stages, artwork };
  });
}
export type Island = ReturnType<typeof buildPath>[number];
export type Step = Island['stages'][number];
// The exported book calls each phrase an island. Keep that file format and
// its saved step IDs stable while presenting three playable islands per phrase.
export function progress(phrases: Island[]) {
  const { courses } = readCourseProgress();
  const done = (s: Step) => !!courses[s.id]?.completed;
  const chapters = phrases.map((phrase) => ({
    phrase,
    lessons: lessonIslands(phrase.stages, done).map((group) => ({
      ...group,
      key: phrase.id + '.' + group.lesson,
      diamond: group.lesson !== 'notes' && courses[group.entry.id]?.bestAccuracy === 1,
    })),
  }));
  const path = chapters.flatMap((chapter) => chapter.lessons);
  return {
    chapters,
    next: path.find((lesson) => !lesson.complete),
    count: path.filter((lesson) => lesson.complete).length,
    total: path.length,
  };
}

export function restoredLesson(phrases: Island[], key: string | null) {
  const { chapters, next } = progress(phrases);
  if (!key) return next?.entry;
  const requested = chapters.flatMap((chapter) => chapter.lessons).find((item) => item.key === key);
  if (requested && (requested.complete || requested === next)) return requested.entry;
  return undefined;
}

// Keep the old single-import slot readable for existing players.
const importPrefix = 'sonicmambo:import:v1:';
export function loadImports(): SongBook[] {
  const books = new Map<string, SongBook>();
  try {
    const keys = [slot, ...Object.keys(localStorage).filter((key) => key.startsWith(importPrefix))];
    for (const key of keys) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      try {
        const book = parseSongBook(raw);
        buildPath(book);
        books.set(book.id, book);
      } catch {
        /* One broken import should not hide the rest of the catalog. */
      }
    }
  } catch {
    /* Built-in courses still work if storage is unavailable. */
  }
  return Array.from(books.values());
}
export function storeBook(book: SongBook, replaced?: SongBook) {
  buildPath(book);
  if (book === standardBook && replaced) {
    localStorage.removeItem(importPrefix + replaced.id);
    const previous = localStorage.getItem(slot);
    if (previous && parseSongBook(previous).id === replaced.id) localStorage.removeItem(slot);
  } else localStorage.setItem(importPrefix + book.id, serializeSongBook(book));
}
