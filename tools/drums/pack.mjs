// Render the built-in score as independently mixable parts, with a common
// beat zero and sample rate. No files from a listener's library are used.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DOMParser } from '@xmldom/xmldom';
import ffmpeg from 'ffmpeg-static';
import { openGuitarScore } from '../../src/importers/guitarScore.ts';
import { renderStudio } from './studio.mjs';

const pathOption = { type: 'string' };
const { values } = parseArgs({ options: { guitars: pathOption, bass: pathOption, out: pathOption } });
if (!values.guitars || !values.bass || !values.out)
  throw Error('Supply --guitars DIR --bass DIR --out NEW_DIR from the project root.');
const out = resolve(values.out);
mkdirSync(out);
mkdirSync('reports', { recursive: true });
const work = mkdtempSync('reports/take-seven-');
const book = JSON.parse(readFileSync('src/data/song.json', 'utf8'));
globalThis.DOMParser = DOMParser;
const score = openGuitarScore(readFileSync('src/data/lead.musicxml', 'utf8'));
const samples = new Map();
const render = (part) => renderStudio(part, values.guitars, samples, values.bass);

function exportParts(name, band) {
  // The kit compressor and guitar amps run before the shared, linear room.
  // Solo renders must reconstruct the stereo reference, including that room.
  const full = render(band);
  const sum = new Int32Array((full.length - 44) / 2);
  for (const channel of ['drums', 'bass', 'rhythm']) {
    const hits = band.hits.filter((h) => h.channel === channel);
    const solo = render({ ...band, hits });
    for (let i = 44; i < solo.length; i += 2) sum[(i - 44) / 2] += solo.readInt16LE(i);
    // Lossless FLAC avoids codec priming or trimming the first transient.
    const file = join(out, name + '-' + channel + '.flac');
    execFileSync(ffmpeg, ['-v', 'error', '-nostdin', '-n', '-i', 'pipe:0', '-compression_level', '8', file], {
      input: solo,
      windowsHide: true,
    });
  }
  for (let i = 0; i < sum.length; i++) {
    if (Math.abs(sum[i] - full.readInt16LE(44 + 2 * i)) > 2)
      throw Error('Independent stem gain changed for ' + name);
  }
  console.log(name, band.bpm, band.beats, 'beats, verified stereo sum');
}

for (const island of book.islands) {
  const folder = join(work, island.id);
  execFileSync(
    process.execPath,
    [
      'tools/drums/generate.mjs',
      '--island',
      island.id,
      '--backing',
      '--live-kit',
      '--guitars',
      values.guitars,
      '--bass',
      values.bass,
      '--midi-only',
      '--out',
      folder,
    ],
    { windowsHide: true },
  );
  const band = JSON.parse(readFileSync(join(folder, 'band.json'), 'utf8'));
  exportParts(island.id, band);
  if (island.parts.length === 1) continue;
  // Give each call and response its own clean start and natural decay.
  let start = 0;
  for (const part of island.parts) {
    const beats = score.read(part).totalBars * 4;
    const hits = band.hits
      .filter((h) => h.at >= start && h.at < start + beats)
      .map((h) => ({ ...h, at: h.at - start }));
    exportParts(island.id + '-' + part, { ...band, beats, hits });
    start += beats;
  }
}
