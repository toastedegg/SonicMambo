import { openGuitarScore, MAX_SCORE_BYTES } from '../importers/guitarScore';
import { type SongBook, parseSongBook, serializeSongBook } from '../importers/songBook';
import { linkPhrases } from './linkPhrases';
import { readCourseProgress } from '../utils/courseProgress';
import score from './lead.musicxml?raw';
import data from './song.json';
import artworkFiles from '../../art/islands.json';

const artworkById = new Map(Object.entries(artworkFiles));
export const standardBook = parseSongBook(JSON.stringify({ ...data, xml: score }));
const slot = 'sonicmambo:active-book:v1';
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
        defaultGroove: 'hard-rock' as const,
      };
    });
    const combined = linkPhrases(parts, book.id + '-' + island.id, island.name);
    const stages = (['notes', 'groove', 'finale'] as const).flatMap((lesson) =>
      (lesson === 'finale' ? [combined] : parts).map((course, i) => ({
        id: ['island', book.id, island.id, lesson, i].join(':'),
        course,
        lesson,
        index,
        name: parts.length > 1 && lesson !== 'finale' ? course.title.split(' · ').pop()! : island.name,
      })),
    );
    const artwork = artworkById.get(island.id) ?? artworkFiles.pickup;
    return { ...island, stages, artwork };
  });
}
export type Island = ReturnType<typeof buildPath>[number];
export type Step = Island['stages'][number];
export function progress(islands: Island[]) {
  const { courses } = readCourseProgress();
  const flat = islands.flatMap((i) => i.stages);
  const done = (s: Step) => !!courses[s.id]?.completed;
  const next = flat.find((s) => !done(s));
  return {
    done,
    next,
    finished: !next,
    count: flat.filter(done).length,
    total: flat.length,
    gold: (s: Step) => s.lesson !== 'notes' && courses[s.id]?.bestAccuracy === 1,
  };
}
export function loadBook() {
  try {
    const raw = localStorage.getItem(slot);
    if (raw) {
      const book = parseSongBook(raw);
      buildPath(book);
      return book;
    }
  } catch {
    /* Invalid or unavailable local store. */
  }
  return standardBook;
}
export function storeBook(book: SongBook) {
  buildPath(book);
  if (book === standardBook) localStorage.removeItem(slot);
  else localStorage.setItem(slot, serializeSongBook(book));
}
