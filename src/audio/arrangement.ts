import type { GrooveStyleId } from './backingTrackEngine.ts';
import type { CourseTabNote } from '../data/guitarCourses.ts';
import { noteLabelToMidi } from '../utils/noteFromFrequency.ts';

export type Channel = 'lead' | 'drums' | 'bass' | 'rhythm' | 'cue';
export interface BandMix extends Record<Channel, number> {
  tone: 'drive' | 'clean';
  groove: GrooveStyleId;
}
export function initialMix(groove: GrooveStyleId): BandMix {
  return {
    lead: 0.89,
    bass: 0.72,
    rhythm: 0.48,
    drums: 0.8,
    cue: 0.85,
    groove,
    tone: groove === 'country-train' || groove === 'soul-rock' ? 'clean' : 'drive',
  };
}

export type Instrument = 'kit' | 'bass' | 'chop' | 'clean' | 'drive';
export interface Hit {
  channel: Channel;
  instrument: Instrument;
  key: number;
  at: number;
  length: number;
  level: number;
  tech?: string;
  approach?: number;
  take?: 'picked' | 'soft';
}

// All times are quarter-note beats. The backing breathes around the melody;
// only the off-beat players swing, so imported note positions remain exact.
export function grooveBeat(style: GrooveStyleId, chord: string, beat: number, space: boolean): Hit[] {
  const hits: Hit[] = [];
  if (style === 'off') return hits;
  const b = beat % 4;
  const shuffle = style === 'blues-shuffle',
    train = style === 'country-train';
  const rock = style === 'hard-rock';
  const off = shuffle ? 2 / 3 : 0.5;
  function drum(key: number, level: number, offset = 0, length = 1) {
    hits.push({
      channel: 'drums',
      instrument: 'kit',
      key,
      take:
        (key === 42 && offset > 0) ||
        (key === 36 && offset > 0) ||
        ((key === 38 || key === 40) && level < 0.5)
          ? 'soft'
          : undefined,
      level: level * (space ? 0.82 : 1),
      at: beat + offset,
      length,
    });
  }
  if (style === 'metronome') {
    drum(b === 0 ? 37 : 42, b === 0 ? 0.58 : 0.52);
    return hits;
  }
  const accent = b === 0 && beat % 8 === 4;
  drum(accent && !space ? 49 : shuffle && b === 0 ? 51 : 42, b === 0 ? 0.58 : 0.42, 0, accent ? 1.5 : 0.41);
  drum(b === 3 ? 46 : 42, b === 3 ? 0.39 : 0.27, off, 1 - off);
  if (b % 2) {
    drum(rock ? 40 : 38, b === 3 ? 0.82 : 0.73, train ? 0 : 0.01);
    if (train || (b === 3 && !space && beat % 8 === 7)) drum(38, 0.31, off);
  } else drum(36, b === 0 ? 0.98 : 0.84);
  if ((shuffle && b === 2) || (rock && b === 1) || (style === 'soul-rock' && b === 0)) {
    drum(36, 0.64, shuffle || rock ? off : 0.75);
  }
  if (style === 'soul-rock' && b === 2) drum(38, 0.19, 0.72);

  const [first, second] = chord.split(' / ');
  const name = b >= 2 && second ? second : first;
  const match = /^([A-G]#?)(.*)$/.exec(name);
  if (!match) return hits;
  const tonic = noteLabelToMidi(match[1] + '1')!;
  const root = tonic < 28 ? tonic + 12 : tonic;
  const quality = match[2];
  const third = /^m(?!aj)/.test(quality) ? 3 : 4;
  const seventh = quality === 'maj7' ? 11 : quality.endsWith('7') ? 10 : 12;
  const walk = b === 2 && !second ? 7 : b === 3 && shuffle ? 9 : b === 1 && shuffle ? third : 0;
  if (b % 2 === 0 || shuffle || rock) {
    hits.push({
      channel: 'bass',
      instrument: 'bass',
      take: rock ? 'picked' : undefined,
      key: root + walk,
      at: beat,
      length: train ? 0.84 : shuffle || rock ? 0.77 : 1.35,
      level: (b % 2 ? 0.71 : 0.94) * (space ? 0.79 : 1),
    });
  }
  if ((b === 3 || (rock && b === 0)) && !space) {
    hits.push({
      channel: 'bass',
      instrument: 'bass',
      key: root + 7,
      at: beat + off,
      length: 0.25,
      level: 0.6,
    });
  }
  if (b % 2 && (!space || b === 1)) {
    const voicing = quality === '5' ? [19, 24] : [12 + third, 12 + seventh, 19].sort((a, b) => a - b);
    voicing.forEach((interval, i) =>
      hits.push({
        channel: 'rhythm',
        instrument: 'chop',
        key: root + interval,
        at: beat + (train ? 0 : off) + i * 0.014,
        length: train ? 0.36 : 0.22,
        level: (i === 0 ? 0.58 : 0.44) * (space ? 0.56 : 1),
      }),
    );
  }
  return hits;
}

export function leadLine(
  notes: readonly CourseTabNote[],
  start: number,
  beats: number,
  tone: BandMix['tone'],
): Hit[] {
  return notes.map((note, i) => ({
    channel: 'lead',
    instrument: tone,
    key: noteLabelToMidi(note.label)!,
    at: note.startBeat - start,
    length: Math.min(beats + start - note.startBeat, note.durationBeats) * 0.91,
    level: (note.isAnchor ? 1 : note.beatInBar % 1 ? 0.77 : 0.9) * (note.tech === 'pull' ? 0.8 : 1),
    tech: note.tech,
    take: tone === 'clean' && note.beatInBar % 1 ? 'soft' : undefined,
    approach:
      i && note.tech === 'slide'
        ? noteLabelToMidi(notes[i - 1].label)! - noteLabelToMidi(note.label)!
        : undefined,
  }));
}

export function handoff(at: number, memory = false): Hit[] {
  return (memory ? [0, 0.25, 0.5, 0.75] : [0, 0.5]).map((offset, i) => ({
    channel: 'cue',
    instrument: 'kit',
    key: 37,
    at: at + offset,
    level: i === 0 ? 0.92 : 0.78,
    length: 0.19,
  }));
}
