import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { openGuitarScore } from '../src/importers/guitarScore.ts';
import { parseSongBook } from '../src/importers/songBook.ts';

test('every built-in phrase and multi-part Notes exercise has a complete, beat-aligned stereo pack', () => {
  Object.assign(globalThis, { DOMParser });
  const xml = readFileSync('src/data/lead.musicxml', 'utf8');
  const book = parseSongBook(
    JSON.stringify({ ...JSON.parse(readFileSync('src/data/song.json', 'utf8')), xml }),
  );
  const score = openGuitarScore(xml);
  const folder = 'public/band/take-7/';
  const files = new Set(readdirSync(folder));
  function check(name: string, bars: number, bpm: number) {
    for (const channel of ['drums', 'bass', 'rhythm']) {
      const file = name + '-' + channel + '.flac';
      assert(files.delete(file), file);
      // FLAC STREAMINFO packs the sample rate, channel count and frame count together.
      const data = readFileSync(folder + file);
      assert.equal(data.toString('ascii', 0, 4), 'fLaC');
      assert.equal(data[4] & 127, 0);
      const rate = data.readUIntBE(18, 3) >>> 4;
      assert.equal(rate, 44100);
      assert.equal((data[20] >> 1) & 7, 1);
      const duration = (data.readUIntBE(21, 5) % 2 ** 36) / rate;
      const phrase = (bars * 4 * 60) / bpm;
      assert(duration >= phrase && duration < phrase + 3.4, file + ' duration ' + duration);
    }
  }
  for (const island of book.islands) {
    const parts = island.parts.map((index) => score.read(index));
    check(
      island.id,
      parts.reduce((n, p) => n + p.totalBars, 0),
      parts[0].tempoBpm,
    );
    if (parts.length > 1)
      parts.forEach((p, i) => check(island.id + '-' + island.parts[i], p.totalBars, p.tempoBpm));
  }
  assert.equal(files.size, 0);
});
