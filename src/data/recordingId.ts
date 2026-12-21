// Only bundled scores may use these IDs. The song keeps its existing URLs.
export function recordingId(bookId: string, islandId: string, part?: number) {
  const prefix = bookId === 'gou-niao-guan' ? '' : bookId + '-';
  const suffix = part === undefined ? '' : '-' + part;
  return prefix + islandId + suffix;
}
