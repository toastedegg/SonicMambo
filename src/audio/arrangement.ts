import { drumBeat, type DrumPhrase } from './drummer.ts';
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
export function grooveBeat(
  style: GrooveStyleId,
  chord: string,
  beat: number,
  space: boolean,
  phrase?: DrumPhrase,
): Hit[] {
  const hits = drumBeat(style, beat, space, phrase);
  if (style === 'off' || style === 'metronome') return hits;
  const b = beat % 4;
  const phraseBar = Math.floor(beat / 4) % 4;
  const shuffle = style === 'blues-shuffle';
  const train = style === 'country-train';
  const rock = style === 'hard-rock';
  const off = shuffle ? 2 / 3 : 0.5;
  const [first, second] = chord.split(' / ');
  const name = b >= 2 && second ? second : first;
  const match = /^([A-G]#?)(.*)$/.exec(name);
  if (!match) return hits;
  const tonic = noteLabelToMidi(match[1] + '1')!;
  const root = tonic < 28 ? tonic + 12 : tonic;
  const quality = match[2];
  const isMinor = /^m(?!aj)/.test(quality);
  const third = isMinor ? 3 : 4;
  const seventh = quality === 'maj7' ? 11 : quality.endsWith('7') ? 10 : 12;
  let walk = 0;
  if (b === 2 && !second && !(rock && phraseBar === 1)) walk = 7;
  if (b === 1 && shuffle) walk = third;
  if (b === 3 && shuffle) walk = (isMinor ? [10, 7] : [9, 10])[phraseBar % 2];
  if (b === 3 && rock && phraseBar % 2 === 1) walk = 7;
  if (b % 2 === 0 || shuffle || rock) {
    const bassLevel = [
      [0.96, 0.91, 0.95, 0.9],
      [0.71, 0.68, 0.72, 0.69],
      [0.89, 0.85, 0.9, 0.86],
      [0.75, 0.72, 0.76, 0.73],
    ][b][phraseBar];
    let bassLength = train ? 0.84 : 1.35;
    if (rock) bassLength = [0.8, 0.66, 0.78, 0.66][b];
    if (shuffle) bassLength = [0.8, 0.71, 0.77, 0.71][b];
    hits.push({
      channel: 'bass',
      instrument: 'bass',
      take: rock ? 'picked' : undefined,
      key: root + walk,
      at: beat,
      length: bassLength,
      level: bassLevel * (space ? 0.79 : 1),
    });
  }
  if (!space && (b === 3 || (rock && (b === 0 || (b === 1 && phraseBar % 2 === 1))))) {
    hits.push({
      channel: 'bass',
      instrument: 'bass',
      take: rock ? 'picked' : undefined,
      key: root + (rock && b === 1 ? 0 : 7),
      at: beat + off,
      length: rock ? 0.28 : 0.26,
      level:
        b === 3 ? [0.6, 0.56, 0.62, 0.64][phraseBar] : b === 1 ? 0.52 : [0.56, 0.54, 0.6, 0.55][phraseBar],
    });
  }
  if (b % 2 && (!space || b === 1)) {
    const voicing = quality === '5' ? [19, 24] : [12 + third, 12 + seventh, 19].sort((a, b) => a - b);
    const chopContour = [1, 0.92, 1.03, 0.94][phraseBar] * (b === 3 ? 1.04 : 1);
    const strum = train ? 0.014 : shuffle ? 0.016 : rock ? 0.012 : 0.014;
    voicing.forEach((interval, i) =>
      hits.push({
        channel: 'rhythm',
        instrument: 'chop',
        key: root + interval,
        at: beat + (train ? 0 : off) + i * strum,
        length: train ? 0.36 : shuffle ? 0.23 : 0.21,
        level: Math.min(1, (i === 0 ? 0.58 : 0.44) * chopContour) * (space ? 0.56 : 1),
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
  const count = notes.length;
  return notes.map((note, i) => {
    const key = noteLabelToMidi(note.label)!;
    const prev = i > 0 ? notes[i - 1] : undefined;
    const next = i < count - 1 ? notes[i + 1] : undefined;
    const prevKey = prev ? noteLabelToMidi(prev.label)! : undefined;
    const nextKey = next ? noteLabelToMidi(next.label)! : undefined;
    const frac = ((note.beatInBar % 1) + 1) % 1;
    const isOnBeat = frac < 0.01 || frac > 0.99;
    const isEighthOff = Math.abs(frac - 0.5) < 0.05;
    const isLast = i === count - 1;
    const remaining = Math.max(0, beats + start - note.startBeat);
    const rawDuration = Math.min(remaining, note.durationBeats);
    const gapAfter = next
      ? Math.max(0, next.startBeat - (note.startBeat + note.durationBeats))
      : remaining - note.durationBeats;
    const nextLegato = Boolean(
      next && gapAfter < 0.05 && (next.tech === 'hammer' || next.tech === 'pull' || next.tech === 'slide'),
    );
    const expressive = Boolean(note.tech?.includes('vibrato') || note.tech?.includes('bend'));
    const samePitchNext = nextKey !== undefined && nextKey === key;

    // Natural phrasing holds: sustain phrase endings, rests, legato links, and expressive bends/vibrato.
    let hold = isOnBeat ? 0.93 : 0.9;
    if (note.durationBeats <= 0.3) hold = isOnBeat || note.isAnchor ? 0.91 : 0.88;
    if (note.durationBeats >= 0.75 || expressive) hold = 0.95;
    if (gapAfter >= 0.25) hold = note.durationBeats >= 1 ? 0.97 : 0.95;
    if (samePitchNext) hold = 0.85;
    if (nextLegato) hold = 0.97;
    if (isLast) hold = note.durationBeats >= 0.75 || expressive ? 0.99 : 0.97;

    // Deterministic dynamic arc across the phrase with subtle contour, pick alternation, and articulation.
    const baseLevel = note.isAnchor ? 1 : isOnBeat ? 0.9 : isEighthOff ? 0.79 : 0.73;
    const pos = count > 1 ? i / (count - 1) : 0.5;
    const phraseArc = 0.96 + 0.05 * Math.sin(Math.PI * pos);
    const leap =
      prevKey !== undefined && key > prevKey + 2
        ? 0.02
        : prevKey !== undefined && key === prevKey
          ? i % 2
            ? -0.02
            : 0.015
          : 0;
    const pickFeel = note.durationBeats <= 0.35 && !note.isAnchor ? (i % 2 === 0 ? 1.015 : 0.975) : 1;
    const techScale =
      note.tech === 'pull'
        ? 0.78
        : note.tech === 'hammer'
          ? 0.86
          : note.tech === 'slide'
            ? 0.91
            : expressive
              ? 1.03
              : 1;
    const tailScale = isLast && !note.isAnchor && note.durationBeats < 1 ? 0.95 : 1;
    const level = Math.min(
      1,
      Math.max(0.55, (baseLevel * phraseArc + leap) * pickFeel * techScale * tailScale),
    );

    return {
      channel: 'lead',
      instrument: tone,
      key,
      at: note.startBeat - start,
      length: Math.min(remaining, rawDuration * hold),
      level,
      tech: note.tech,
      take:
        tone === 'clean' &&
        key <= 64 &&
        (!isOnBeat || note.tech === 'pull' || note.tech === 'hammer' || level < 0.78)
          ? 'soft'
          : undefined,
      approach: i && note.tech === 'slide' ? prevKey! - key : undefined,
    };
  });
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
