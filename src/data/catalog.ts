import { parseSongBook, type SongBook } from '../importers/songBook';
import { standardBook } from './songPath';
import scaleData from './bluesScale.json';
import scaleXml from './bluesScale.musicxml?raw';
import phrasingData from './bluesPhrasing.json';
import phrasingXml from './bluesPhrasing.musicxml?raw';
import artwork from '../../art/islands.json';

const builtins = [
  standardBook,
  parseSongBook(JSON.stringify({ ...scaleData, xml: scaleXml })),
  parseSongBook(JSON.stringify({ ...phrasingData, xml: phrasingXml })),
];

const formats = {
  song: { kind: 'Song course', icon: artwork.figure },
  scale: { kind: 'Scale', icon: artwork.climb },
  technique: { kind: 'Technique', icon: artwork.exchange },
};
export function courseInfo(book: SongBook) {
  return { book, category: book.category ?? 'My courses', ...formats[book.kind ?? 'song'] };
}

export function catalog(imports: SongBook[]) {
  const byId = new Map([...builtins, ...imports].map((book) => [book.id, book]));
  return Array.from(byId.values(), courseInfo);
}

export function resolveBook(search: URLSearchParams, imports: SongBook[]) {
  return (
    catalog(imports).find((entry) => entry.book.id === search.get('book'))?.book ?? imports[0] ?? standardBook
  );
}
