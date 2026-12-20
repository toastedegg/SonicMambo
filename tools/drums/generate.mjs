import { readFileSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { parseArgs } from 'node:util';
import { DOMParser } from '@xmldom/xmldom';
import { drumBeat, drumPhrase } from '../../src/audio/drummer.ts';
import { linkPhrases } from '../../src/data/linkPhrases.ts';
import { openGuitarScore } from '../../src/importers/guitarScore.ts';
import { parseSongBook, validateDrums } from '../../src/importers/songBook.ts';
import { midi } from './midi.mjs';
import { analyze, measureAudio } from './analyze.mjs';
import { render } from './render.mjs';
import { rockBand, studioParts } from './rockBand.mjs';
import { phraseBass } from './bass.mjs';
import { renderStudio } from './studio.mjs';
import { playDrums } from './liveKit.mjs';

const string = { type: 'string' };
const flag = { type: 'boolean' };
const { values } = parseArgs({
  options: {
    plan: string,
    book: string,
    island: string,
    out: string,
    'midi-only': flag,
    backing: flag,
    'live-kit': flag,
    guitars: string,
    bass: string,
    help: flag,
    feel: string,
    fill: string,
    energy: string,
    kick: string,
    snare: string,
    hats: string,
  },
});
const read = (path) => readFileSync(path, 'utf8');

function fromCourse() {
  globalThis.DOMParser = DOMParser;
  const book = values.book
    ? parseSongBook(read(values.book))
    : parseSongBook(
        JSON.stringify({
          ...JSON.parse(read(new URL('../../src/data/song.json', import.meta.url))),
          xml: read(new URL('../../src/data/lead.musicxml', import.meta.url)),
        }),
      );
  const island = book.islands.find((item) => item.id === values.island);
  if (!island) throw Error('Choose --island ' + book.islands.map((item) => item.id).join(' | '));
  const source = openGuitarScore(book.xml);
  const part = linkPhrases(
    island.parts.map((i) => source.read(i)),
    island.id,
    island.name,
  );
  return { part, island };
}

function drumPlan({ part, island }) {
  return {
    bpm: part.tempoBpm,
    sections: [
      {
        name: island.name,
        bars: part.totalBars,
        attacks: part.notes.map((n) => n.startBeat),
        drums: island.drums ?? { feel: island.scale === 'E blues' ? 'shuffle' : 'driving' },
      },
    ],
  };
}

function generate() {
  if (values.bass && !values.backing) throw Error('Use --bass with --backing.');
  if (values.guitars && !values.backing) throw Error('Use --guitars with --backing.');
  if (values.plan && (values.island || values.book)) throw Error('Choose a plan or an island.');
  if (values.plan && values.backing)
    throw Error('Use --backing with --island so the arrangement has chords.');
  const course = values.plan ? null : fromCourse();
  const plan = course ? drumPlan(course) : JSON.parse(read(values.plan));
  for (const key of Object.keys(plan)) {
    if (!['bpm', 'sections'].includes(key)) throw Error('Unexpected plan property: ' + key);
  }
  const { bpm, sections } = plan;
  if (!Number.isFinite(bpm) || bpm < 40 || bpm > 240) throw Error('Expected BPM from 40 to 240.');
  if (!Array.isArray(sections) || !sections.length) throw Error('Expected sections.');
  const overrides = {};
  for (const key of ['feel', 'energy', 'fill', 'kick', 'snare', 'hats']) {
    if (values[key] !== undefined) overrides[key] = key === 'energy' ? Number(values[key]) : values[key];
  }
  const arranged = { bpm, sections: [] };
  const hits = [];
  let beats = 0;
  for (const [i, section] of sections.entries()) {
    for (const key of Object.keys(section)) {
      if (!['name', 'bars', 'attacks', 'drums'].includes(key))
        throw Error('Unexpected section property: ' + key);
    }
    const { bars, attacks = [], name = 'Part ' + (i + 1), drums = {} } = section;
    const span = bars * 4;
    if (!Number.isInteger(bars) || bars < 1 || beats + span > 256) throw Error('Use 1 to 64 bars total.');
    if (!Array.isArray(attacks) || attacks.some((a) => !Number.isFinite(a) || a < 0 || a >= span))
      throw Error('Expected zero-based guitar attacks inside each section, in beats.');
    const direction = validateDrums({ ...validateDrums(drums), ...overrides });
    arranged.sections.push({ name, bars, attacks, drums: direction });
    const phrase = drumPhrase(
      attacks.map((startBeat) => ({ startBeat })),
      0,
      span,
      direction,
    );
    const strokes = [];
    for (let b = 0; b < span; b++) {
      strokes.push(...drumBeat('hard-rock', b, false, phrase));
    }
    strokes.sort((a, b) => a.at - b.at);
    const played = values['live-kit'] ? playDrums(strokes, span, beats / 4, direction) : strokes;
    for (const hit of played) hits.push({ ...hit, at: beats + hit.at });
    beats += span;
  }
  hits.sort((a, b) => a.at - b.at);
  const out = resolve(values.out ?? 'reports/drums/' + (values.island ?? 'preview'));
  const track = { bpm, beats, hits, liveKit: values['live-kit'] };
  const json = (obj) => JSON.stringify(obj, null, 2) + '\n';
  const files = { 'plan.json': json(arranged), 'hits.json': json(track), 'drums.mid': midi(track) };
  const samples = new Map();
  if (!values['midi-only']) files['drums.wav'] = render(track, samples);
  if (values.backing) {
    const chords = course.part.barChords;
    const parts = rockBand(track, chords);
    const prepared = values.guitars ? studioParts(parts, track) : parts;
    const { rhythm } = prepared;
    const bass = values.bass ? phraseBass(prepared.bass, beats) : prepared.bass;
    const band = { ...track, hits: [...hits, ...bass, ...rhythm].sort((a, b) => a.at - b.at) };
    files['band.json'] = json({ ...band, chords });
    files['bass.mid'] = midi({ bpm, beats, hits: bass }, 'bass');
    files['rhythm.mid'] = midi({ bpm, beats, hits: rhythm }, 'rhythm');
    if (!values['midi-only']) {
      if (values.bass) files['bass.wav'] = render({ bpm, beats, hits: bass }, samples, values.bass);
      files['band.wav'] = values.guitars
        ? renderStudio(band, values.guitars, samples, values.bass)
        : render(band, samples, values.bass);
    }
  }
  const analysis = analyze(track, files['drums.wav']);
  if (files['band.wav']) analysis.bandAudio = measureAudio(files['band.wav']);
  files['analysis.json'] = json(analysis);
  if (Object.keys(files).some((name) => existsSync(join(out, name))))
    throw Error('Output already exists. Use a new --out folder for this take.');
  mkdirSync(out, { recursive: true });
  for (const [name, data] of Object.entries(files)) writeFileSync(join(out, name), data, { flag: 'wx' });
  console.log(
    JSON.stringify({
      out,
      bpm,
      beats,
      hits: hits.length,
      files: Object.keys(files),
      warnings: analysis.warnings,
    }),
  );
}

if (values.help) {
  console.log(
    'npm run drums -- (--island ID [--book FILE] | --plan FILE) [--out DIR] [--midi-only]\n' +
      'Use --backing with a rock island to add bass and rhythm guitar from the score and kick pattern.\n' +
      'Add --guitars DIR for a local Black And Green Guitars library containing Samples/.\n' +
      'Add --bass DIR for a local Black And Blue Basses library containing Samples/.\n' +
      'Use --live-kit for drummer timing, ghost notes and a stereo room mix.\n' +
      'Overrides: --feel driving|straight|half-time|shuffle --energy 1..100 --fill none|snare|toms\n' +
      'Lanes: --kick GRID --snare GRID --hats GRID. Each uses 16 steps with X, x, g or .',
  );
} else {
  try {
    generate();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
