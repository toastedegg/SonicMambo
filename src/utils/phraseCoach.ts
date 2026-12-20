import { planStages } from './planStages.ts';
import type { CourseTabNote, GuitarCourse } from '../data/guitarCourses.ts';
import type { PitchFrame } from '../dsp/types.ts';
import type { NoteAttemptResult } from '../types/lesson.ts';
import { frequencyToMidi, noteLabelToMidi } from './noteFromFrequency.ts';
import { AUDIO } from '../config/staff.ts';

export interface Phrase {
  first: number;
  last: number;
  offset: number;
  beats: number;
  notes: readonly CourseTabNote[];
  memory: boolean;
  step?: 'echo' | 'cue' | 'join' | 'recall';
  stage?: number;
  stages?: number;
}

export function passage(course: GuitarCourse, first: number, last: number, memory = false): Phrase {
  return {
    first,
    last,
    offset: (first - 1) * 4,
    beats: (last - first + 1) * 4,
    memory,
    notes: course.notes.filter((n) => n.bar >= first && n.bar <= last),
  };
}

// Every call and response keeps its original rhythm, including pickup rests and held endings.
export function sequence(course: GuitarCourse, first: number, last: number): Phrase[] {
  return planStages(course.notes, first, last, course.sections).map((round) => ({
    ...passage(course, round.first, round.last, round.step === 'recall'),
    ...round,
  }));
}

export interface Attack {
  ms: number;
  end: number;
  midi: number;
  count: number;
  rms: number;
}
export interface Review {
  kind: 'quiet' | 'pitch' | 'timing' | 'missing' | 'extra' | 'clear';
  text: string;
  notes: NoteAttemptResult[];
  focus: number;
  heard: number | null;
  hits: number;
  extra: number;
}

// Use the same frame stream for mic, interface and native ASIO. Reject fleeting
// pitch estimates and require a release, pitch change or re-attack for repeated notes.
export class Answer {
  private attacks: Attack[] = [];
  push(ms: number, frame: PitchFrame, tuningCents: number) {
    if (ms < -190 || !frame.smoothedHz || frame.confidence < AUDIO.minConfidence) return;
    const midi = frequencyToMidi(frame.smoothedHz) - tuningCents / 100;
    if (!Number.isFinite(midi) || midi < 38 || midi > 90) return;
    const prev = this.attacks[this.attacks.length - 1];
    if (
      prev &&
      ms - prev.end < 76 &&
      Math.round(prev.midi) === Math.round(midi) &&
      !(ms - prev.ms > 110 && frame.rms > prev.rms * 1.95)
    ) {
      prev.midi += (midi - prev.midi) / ++prev.count;
      prev.end = ms;
      prev.rms = frame.rms;
    } else this.attacks.push({ ms, end: ms, midi, rms: frame.rms, count: 1 });
  }
  review(phrase: Phrase, beatMs: number): Review {
    const attacks = this.attacks.filter((a) => a.count >= 2 && a.end - a.ms >= Math.min(47, beatMs * 0.095));
    return compareAnswer(phrase, beatMs, attacks);
  }
}

export function compareAnswer(phrase: Phrase, beatMs: number, attacks: readonly Attack[]): Review {
  const clean = Math.min(128, Math.max(65, beatMs * 0.17));
  const windowMs = Math.min(290, beatMs * 0.46);
  const used = new Set<Attack>();
  let focus = -1,
    hits = 0,
    heard: number | null = null,
    text = 'In time. Keep that feel.';
  let kind: Review['kind'] = 'clear';
  const notes: NoteAttemptResult[] = [];
  const targets = phrase.notes;
  let previous: Attack | undefined;
  for (const [i, n] of targets.entries()) {
    const at = (n.startBeat - phrase.offset) * beatMs;
    const key = noteLabelToMidi(n.label)!;
    const next = targets[i + 1];
    const nextAt = next ? (next.startBeat - phrase.offset) * beatMs : Infinity;
    const nextKey = next ? noteLabelToMidi(next.label)! : Infinity;
    let best: Attack | undefined;
    let cost = Infinity;
    for (const a of attacks) {
      if ((previous && a.ms <= previous.ms) || Math.abs(a.ms - at) > windowMs) continue;
      // Sixteenth-note windows overlap. If one attack is missing, leave the next
      // attack for its own target when both its pitch and timing fit that better.
      if (
        Math.abs(a.ms - nextAt) < Math.abs(a.ms - at) &&
        Math.abs(a.midi - nextKey) <= 0.5 &&
        (Math.abs(a.midi - key) > 0.5 || Math.abs(a.ms - nextAt) < clean / 2)
      )
        continue;
      const d = Math.abs(a.ms - at) + (Math.abs(a.midi - key) > 0.5 ? clean : 0);
      if (d < cost) {
        cost = d;
        best = a;
      }
    }
    // An unchanged pitch sustained well into the next onset is useful pitch
    // evidence even if the detector didn't report a distinct new attack.
    const held =
      !best && previous && previous.end > at + clean / 2 && Math.abs(previous.midi - key) > 0.5
        ? previous
        : undefined;
    if (best) {
      previous = best;
      used.add(best);
    }
    // A half-step bend starts below the target. Time the pick attack at
    // the lower fret and judge the pitch only after it reaches the target.
    let onset = best?.ms;
    if (n.tech === 'half-bend' && best && Math.abs(best.midi - key) <= 0.5) {
      const approach = attacks[attacks.indexOf(best) - 1];
      if (
        approach &&
        !used.has(approach) &&
        Math.abs(approach.midi - (key - 1)) <= 0.5 &&
        Math.abs(approach.ms - at) <= clean &&
        best.ms - approach.ms <= Math.min(160, beatMs * 0.23)
      ) {
        onset = approach.ms;
        used.add(approach);
      }
    }
    const offset = onset == null ? null : Math.round(onset - at);
    const sounding = best ?? held;
    const cents = sounding ? Math.round(100 * (sounding.midi - key)) : null;
    const pitch = cents != null && Math.abs(cents) <= 50;
    const hit = pitch && offset != null && Math.abs(offset) <= clean;
    notes.push({
      noteId: n.id,
      targetLabel: n.label,
      status: hit ? 'hit' : 'miss',
      timingOffsetMs: offset,
      meanCents: cents,
      holdDurationMs: best ? Math.round(best.end - best.ms) : 0,
    });
    if (hit) {
      hits++;
      continue;
    }
    if (focus >= 0) continue;
    focus = i;
    const pos = targets.length < 2 ? 'The note' : 'Note ' + (i + 1);
    if (!sounding) {
      kind = 'missing';
      text = pos + ' was unclear. Listen for its attack.';
    } else if (!pitch) {
      kind = 'pitch';
      heard = Math.round(sounding.midi);
      const steps = Math.abs(key - heard);
      text =
        pos +
        ' · try ' +
        (steps === 12 ? 'an octave ' : steps === 1 ? 'one fret ' : '') +
        (key > heard ? 'higher.' : 'lower.');
    } else {
      kind = 'timing';
      text = pos + ' · ' + (offset! < 0 ? 'a little early. Lay back.' : 'a little late. Come in sooner.');
    }
  }
  if (!attacks.length)
    return {
      kind: 'quiet',
      text: 'No clear guitar signal. Try one note at a time.',
      notes,
      focus: 0,
      heard: null,
      hits: 0,
      extra: 0,
    };
  const extra = attacks.filter(
    (a) =>
      !used.has(a) &&
      !targets.some(
        (n) =>
          (n.tech === 'slide' || n.tech === 'bend-release' || n.tech === 'hammer' || n.tech === 'vibrato') &&
          a.ms >= (n.startBeat - phrase.offset - 0.12) * beatMs &&
          a.ms < (n.startBeat - phrase.offset + n.durationBeats) * beatMs,
      ),
  );
  if (focus < 0 && extra.length > Math.floor(targets.length / 4)) {
    kind = 'extra';
    text = 'Extra attacks. Leave space between notes.';
  }
  return { kind, text, notes, focus: Math.max(0, focus), heard, hits, extra: extra.length };
}
