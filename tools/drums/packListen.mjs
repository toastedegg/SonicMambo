import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { DOMParser } from '@xmldom/xmldom';
import ffmpeg from 'ffmpeg-static';
import { openGuitarScore } from '../../src/importers/guitarScore.ts';
import { recordingId } from '../../src/data/recordingId.ts';
import { performance, renderLead } from './lead.mjs';
import { renderStudio } from './studio.mjs';
import { bluesBand } from './bluesBand.mjs';

globalThis.DOMParser = DOMParser;
const path = { type: 'string' };
const { values } = parseArgs({ options: { guitars: path, bass: path, out: path } });
if (!values.guitars || !values.bass || !values.out)
  throw Error('Supply --guitars DIR --bass DIR --out NEW_DIR.');
mkdirSync(values.out);
const samples = new Map();

function save(name, audio) {
  execFileSync(
    ffmpeg,
    [
      '-v',
      'error',
      '-nostdin',
      '-n',
      '-i',
      'pipe:0',
      '-compression_level',
      '8',
      join(values.out, name + '.flac'),
    ],
    { input: audio, windowsHide: true },
  );
}

function exportPhrase(id, sections, blues) {
  const bpm = sections[0].part.tempoBpm;
  const events = [];
  let beats = 0;
  for (const section of sections) {
    const offset = (beats * 60) / bpm;
    const { part, partId } = section;
    if (part.tempoBpm !== bpm || part.beatsPerBar !== 4) throw Error('Check meter and tempo for ' + id);
    for (const hit of performance(partId, part)) {
      events.push({
        ...hit,
        at: hit.at + offset,
        end: hit.end + offset,
        release: hit.release === undefined ? undefined : hit.release + offset,
      });
    }
    beats += part.totalBars * 4;
  }
  for (const tone of ['drive', 'clean'])
    save(id + '-lead-' + tone, renderLead(events, (beats * 60) / bpm, values.guitars, samples, tone, blues));
  if (blues) {
    const strokes = bluesBand(sections);
    for (const channel of ['bass', 'rhythm', 'drums']) {
      const hits = strokes.filter((h) => h.channel === channel);
      save(
        id + '-' + channel,
        renderStudio({ bpm, beats, hits, liveKit: true }, values.guitars, samples, values.bass),
      );
    }
  }
  console.log(id, beats, 'beats', events.length, 'attacks');
}

for (const name of ['song', 'bluesScale', 'bluesPhrasing']) {
  const book = JSON.parse(readFileSync('src/data/' + name + '.json', 'utf8'));
  const score = openGuitarScore(
    readFileSync('src/data/' + (name === 'song' ? 'lead' : name) + '.musicxml', 'utf8'),
  );
  for (const island of book.islands) {
    const separate = island.parts.length > 1;
    const sections = island.parts.map((index) => ({
      part: score.read(index),
      partId: recordingId(book.id, island.id, separate ? index : undefined),
    }));
    if (separate) for (const section of sections) exportPhrase(section.partId, [section], name !== 'song');
    exportPhrase(recordingId(book.id, island.id), sections, name !== 'song');
  }
}
