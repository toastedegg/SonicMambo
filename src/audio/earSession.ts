import { drumPhrase } from './drummer.ts';
import { nextPracticeRound } from '../utils/nextPracticeRound.ts';
import { grooveBeat, handoff, leadLine, type BandMix, type Hit } from './arrangement.ts';
import type { SampleBand } from './sampleBand.ts';
import type { GuitarCourse } from '../data/guitarCourses.ts';
import type { PitchFrame } from '../dsp/types.ts';
import { Answer, passage, sequence, type Phrase, type Review } from '../utils/phraseCoach.ts';
import { evaluateHuntPitch } from '../utils/echoJamEngine.ts';
import { noteLabelToMidi } from '../utils/noteFromFrequency.ts';

// Free practice ignores rhythm. In timed lessons, beat one is required in addition to accuracy.
const NOTE_HOLD_SECONDS = 0.055;
const MAX_FRAME_GAP_SECONDS = 0.1;
export const PASS_PERCENT = 85;

export type Mode = 'learn' | 'find' | 'repeat' | 'practice' | 'backing' | 'demo';
export type Phase =
  | 'ready'
  | 'loading'
  | 'call'
  | 'find'
  | 'answer'
  | 'recall'
  | 'count'
  | 'review'
  | 'done'
  | 'paused'
  | 'matched'
  | 'handoff';
export interface View {
  attempt?: number;
  phase: Phase;
  bar: number;
  last: number;
  beat: number;
  message: string;
  round: number;
  stage?: number;
  stages?: number;
  step?: Phrase['step'];
  notes?: Phrase['notes'];
  marks?: string;
  score?: number;
  active?: number;
}
export interface SessionOptions {
  course: GuitarCourse;
  first: number;
  last: number;
  mode: Mode;
  round: number;
  find: boolean;
  replay?: boolean;
  lesson?: 'notes' | 'groove' | 'finale';
  matched?: () => void;
  input: boolean;
  latency: number;
  settings: () => { mix: BandMix; bpm: number };
  backing?: {
    hasBand?: boolean;
    play: (when: number, mix: BandMix) => void;
    playLead?: (when: number, mix: BandMix) => void;
    update: (mix: BandMix) => void;
  };
  show: (view: View) => void;
  result: (p: Phrase, r: Review, bpm: number, complete: boolean, clearedStage?: number) => void;
}

function sameMix(a: BandMix, b: BandMix) {
  return a.lead === b.lead && a.drums === b.drums && a.bass === b.bass && a.rhythm === b.rhythm;
}

function cue(at: number, key: number, length = 0.56, level = 0.7): Hit {
  return { channel: 'cue', instrument: 'clean', key, at, length, level };
}

// The scheduler runs ahead of the speakers. Views and incoming guitar frames use
// the audible clock instead, so a slow render can't move the response window.
export class EarSession {
  private sound: SampleBand;
  private opts: SessionOptions;
  private phrases: Phrase[];
  private round: number;
  private pending: Hit[] = [];
  private cursor = 0;
  private start = 0;
  private sec = 0;
  private beats = 0;
  private answer = new Answer();
  private review?: Review;
  private timer = 0;
  private retry = false;
  private returnTo?: number;
  private hunting = false;
  private found = 0;
  private held = -Infinity;
  private ringing?: string;
  private hint = '';
  private direction = '';
  private grooveComplete = false;
  private attempt = 0;
  private get timed() {
    return this.opts.lesson === 'groove' || this.opts.lesson === 'finale';
  }
  private lastView?: View;
  private lastMix?: BandMix;
  private lastPreview = -Infinity;
  private preview?: Review;
  private lastFrame = -Infinity;
  private captureOrigin = Infinity;
  private lastStamp = -Infinity;
  private nextRound = 0;
  private question = 0;
  private finish = false;
  constructor(sound: SampleBand, opts: SessionOptions) {
    this.sound = sound;
    this.opts = opts;
    const { course, first, last, mode } = opts;
    this.phrases = mode === 'learn' ? sequence(course, first, last) : [passage(course, first, last)];
    this.round = Math.min(opts.round, this.phrases.length - 1);
    this.retry = !!opts.replay;
    this.hunting =
      opts.lesson === 'notes' ||
      (opts.input &&
        (mode === 'find' || (opts.find && mode === 'learn' && !opts.lesson && this.phrase?.step === 'echo')));
  }
  get tempo() {
    return Math.round(60 / this.sec);
  }
  private get phrase() {
    return this.phrases[this.round];
  }
  startPlaying() {
    if (!this.phrase?.notes.length) throw Error('Select bars containing a melody.');
    this.plan(this.sound.clock + 0.11);
    this.tick();
    this.timer = window.setInterval(() => this.tick(), 22);
  }
  stop() {
    window.clearInterval(this.timer);
    this.sound.stop();
  }
  private plan(time: number, continuing = false) {
    const { mode, course } = this.opts;
    const p = this.phrase;
    const { bpm, mix } = this.opts.settings();
    this.sec = 60 / bpm;
    this.start = time;
    this.answer = new Answer();
    this.preview = undefined;
    this.lastPreview = -Infinity;
    this.review = undefined;
    const count = this.timed || mode === 'backing' || ((p.memory || p.step === 'cue') && !this.retry);
    this.question = mode === 'backing' && continuing ? 0 : count ? 4 : p.beats;
    this.beats =
      mode === 'demo'
        ? p.beats
        : this.question + p.beats + (mode === 'backing' || mode === 'practice' ? 0 : 4);
    const fullPassage =
      !!this.opts.backing &&
      bpm === course.tempoBpm &&
      course.beatsPerBar === 4 &&
      p.first === 1 &&
      p.last === course.totalBars &&
      p.offset === 0 &&
      p.beats === course.totalBars * 4;
    const preparedGroove =
      (course.defaultGroove === 'hard-rock' || course.defaultGroove === 'blues-shuffle') &&
      mix.groove === course.defaultGroove;
    const wholePass = fullPassage && this.opts.backing?.hasBand !== false && preparedGroove;
    const playLead = fullPassage && !count ? this.opts.backing?.playLead : undefined;
    this.cursor = 0;
    this.pending = count || playLead ? [] : leadLine(p.notes, p.offset, p.beats, mix.tone);
    if (count && p.step === 'cue') {
      this.pending.push(cue(0, noteLabelToMidi(p.notes[0].label)!, 0.8));
    }
    if (this.timed) {
      this.attempt++;
      // Four stick hits, with a short hat pickup before the band's first kick.
      this.pending.push({ channel: 'drums', instrument: 'kit', key: 46, at: 3.5, length: 0.47, level: 0.52 });
      for (let i = 0; i < 4; i++)
        this.pending.push({
          channel: 'cue',
          instrument: 'kit',
          key: 37,
          at: i,
          length: 0.25,
          level: i === 0 ? 1 : 0.76,
        });
    } else if (this.hunting) {
      // Let the phrase ring out, then two exposed stick clicks. No backing
      // or automatic pitch cues can give the next answer away in free time.
      this.pending.push(...handoff(p.beats, false).map((hit) => ({ ...hit, level: 1 })));
      this.question = p.beats + 1;
    } else if (mode !== 'demo' && this.question) {
      this.pending.push(...handoff(this.question - 1, count));
    }
    const drums = drumPhrase(p.notes, p.offset, p.beats, course.drums);
    const backingCall = wholePass && !count;
    const backingAnswer = wholePass && !this.hunting && mode !== 'demo';
    if (this.opts.backing) this.lastMix = { ...mix };
    if (backingCall) this.opts.backing!.play(time, mix);
    if (backingAnswer) this.opts.backing!.play(time + this.question * this.sec, mix);
    playLead?.(time, mix);
    const total = this.hunting ? p.beats : this.beats;
    for (let i = 0; i < total; i++) {
      const local = i < this.question ? i : (i - this.question) % p.beats;
      const chord = course.barChords[p.first - 1 + Math.floor(local / 4)] || '';
      const rest = i >= this.question + p.beats;
      const style = rest && mix.groove !== 'off' ? 'metronome' : mix.groove;
      if (count && i < this.question) {
        if (!this.timed && i < 3)
          this.pending.push({ channel: 'cue', instrument: 'kit', key: 42, level: 0.8, at: i, length: 0.25 });
        continue;
      }
      if ((backingCall && i < p.beats) || (backingAnswer && i >= this.question && !rest)) continue;
      this.pending.push(
        ...grooveBeat(style, chord, local, i >= this.question, drums).map((h) => ({
          ...h,
          at: h.at + i - local,
        })),
      );
    }
    this.pending.sort((a, b) => a.at - b.at);
  }
  receive(frame: PitchFrame, tuning: number) {
    // The DSP and ASIO clocks have different origins. Align a stream once,
    // then keep its inter-frame spacing even when a worker sends a batch.
    const now = this.sound.audibleTime;
    const stamp = frame.timeMs / 1000;
    const diff = now - stamp;
    if (stamp < this.lastStamp || diff - this.captureOrigin > 0.65) this.captureOrigin = diff;
    this.captureOrigin = Math.min(diff, this.captureOrigin + 0.00002);
    this.lastStamp = stamp;
    const time = stamp + this.captureOrigin - this.opts.latency / 1000;
    const beat = (time - this.start) / this.sec;
    if (
      !this.opts.input ||
      this.opts.mode === 'demo' ||
      this.opts.mode === 'practice' ||
      this.opts.mode === 'backing'
    )
      return;
    if (this.hunting) {
      if (beat < this.question - 0.15 / this.sec || this.found >= this.phrase.notes.length) return;
      const note = this.phrase.notes[this.found];
      // A sustained correct note is not an attempt at the next pitch.
      if (time - this.lastFrame > MAX_FRAME_GAP_SECONDS || !frame.smoothedHz) this.ringing = undefined;
      if (this.ringing) {
        const tail = evaluateHuntPitch({
          targetLabel: this.ringing,
          detectedHz: frame.smoothedHz,
          confidence: frame.confidence,
          tuningOffsetCents: tuning,
        });
        if (tail.zone === 'locked') {
          this.lastFrame = time;
          return;
        }
        this.ringing = undefined;
      }
      const pitch = evaluateHuntPitch({
        targetLabel: note.label,
        detectedHz: frame.smoothedHz,
        confidence: frame.confidence,
        tuningOffsetCents: tuning,
      });
      if (pitch.zone !== 'locked' || time - this.lastFrame > MAX_FRAME_GAP_SECONDS) {
        this.held = -Infinity;
      }
      this.lastFrame = time;
      if (pitch.zone === 'silent') return;
      this.direction = pitch.zone === 'locked' ? '•' : pitch.direction === 'up' ? '↑' : '↓';
      this.hint =
        pitch.zone === 'locked'
          ? 'Hold it…'
          : pitch.isOctaveOff
            ? pitch.direction === 'up'
              ? 'An octave higher'
              : 'An octave lower'
            : pitch.direction === 'up'
              ? 'Try higher'
              : 'Try lower';
      if (pitch.zone !== 'locked') return;
      if (!Number.isFinite(this.held)) this.held = time;
      // Require sustained pitch evidence, while admitting a short picked note.
      if (time - this.held >= NOTE_HOLD_SECONDS) {
        if (this.opts.lesson === 'notes') {
          const key = noteLabelToMidi(note.label)!;
          this.sound.play(
            cue(0, key <= 73 ? key + 12 : key, 0.17, 0.22),
            this.sound.clock + 0.008,
            this.sec,
            this.opts.settings().mix,
          );
        }
        this.found++;
        this.direction = '';
        this.ringing = note.label;
        this.held = -Infinity;
        this.hint = this.found === this.phrase.notes.length ? 'All notes matched' : 'Next note';
      }
    } else {
      const ms = (beat - this.question) * this.sec * 1000;
      if (ms <= this.phrase.beats * this.sec * 1000 + 105) this.answer.push(ms, frame, tuning);
    }
  }
  hearTarget() {
    const note = this.phrase.notes[this.found];
    if (!this.hunting || !note || this.lastView?.phase !== 'find') return;
    this.playTarget();
  }
  private playTarget() {
    const { label, tech } = this.phrase.notes[this.found];
    const hit = cue(0, noteLabelToMidi(label)!, 0.64);
    if (tech === 'half-bend') hit.tech = tech;
    this.sound.play(hit, this.sound.clock + 0.02, this.sec, this.opts.settings().mix);
  }
  private assess() {
    const { input, result, mode, settings } = this.opts;
    const p = this.phrase;
    const r = this.answer.review(p, this.sec * 1000);
    this.review = r;
    // With input off, move through the playlist without awarding progress.
    const decision = nextPracticeRound(this.phrases, this.round, this.retry, this.returnTo, {
      kind: input ? r.kind : 'clear',
      hits: r.hits,
      total: p.notes.length,
      missedBar: p.notes[r.focus].bar,
      // The matcher already discounts sympathetic string noise on clean takes.
      extra: r.kind === 'clear' ? 0 : r.extra,
    });
    let pass = mode === 'learn' ? decision.pass : r.kind === 'clear';
    if (this.timed) {
      const downbeat = r.notes[0]?.status === 'hit';
      const accuracy = r.hits / p.notes.length;
      pass = input && downbeat && accuracy >= PASS_PERCENT / 100;
      this.grooveComplete = pass || !input;
      if (input)
        r.text = !downbeat
          ? 'Start on beat one with the kick.'
          : pass
            ? accuracy === 1
              ? 'Perfect take'
              : this.opts.lesson === 'finale'
                ? 'Performance complete'
                : 'Groove complete'
            : `Aim for ${PASS_PERCENT}%. Try again after four.`;
    }
    this.nextRound = this.timed ? 0 : decision.next;
    this.finish = !this.timed && decision.complete;
    this.retry = !this.timed && decision.guided;
    this.returnTo = decision.returnTo;
    const stageCleared =
      pass && (this.finish || (p.step === 'cue' && this.nextRound > this.round && p.stage !== p.stages));
    if (!this.timed && pass && r.kind !== 'clear') r.text = 'Keep going. ' + r.text;
    if (input && r.kind !== 'quiet')
      result(
        p,
        r,
        Math.round(60 / this.sec),
        this.finish || this.grooveComplete,
        stageCleared ? p.stage : undefined,
      );
    if (!input || r.kind === 'quiet') return;
    if (this.timed && !pass) return;
    const at = this.start + (this.question + p.beats) * this.sec;
    const play = (h: Hit) => this.sound.play(h, at + h.at * this.sec, this.sec, settings().mix);
    const key = noteLabelToMidi(p.notes[r.focus].label)!;
    if (pass) {
      play(cue(1, key + 7, 0.42, 0.48));
      play(cue(1.5, key + 12, 0.68, 0.5));
    } else if (r.kind === 'pitch' && r.heard != null) {
      // Contrast the player's pitch with the reference, then leave a beat of air.
      play(cue(1, r.heard));
      play(cue(2, key, 0.9));
    } else {
      // Repeat a short rhythmic cell in its original metrical position over the pulse.
      const n = p.notes[r.focus];
      const start = Math.floor(n.startBeat);
      for (const note of p.notes.filter((t) => t.startBeat >= start && t.startBeat < start + 2))
        play(
          cue(
            1 + note.startBeat - start,
            noteLabelToMidi(note.label)!,
            Math.min(note.durationBeats * 0.88, 0.7),
          ),
        );
    }
  }
  private display(phase: Phase, beat: number, message = '', bar = this.phrase.first) {
    // A slot only changes in response to an actual attack. There is no
    // scrolling cursor and nothing to follow during the call.
    let marks = '';
    if (phase === 'find' || ((phase === 'done' || phase === 'matched') && this.hunting)) {
      marks = '✓'.repeat(this.found) + this.direction;
    } else if (
      phase === 'answer' ||
      phase === 'recall' ||
      phase === 'review' ||
      phase === 'done' ||
      phase === 'matched'
    ) {
      // Cap previews on long imports. The final assessment always uses all attacks.
      if (
        !this.review &&
        this.opts.input &&
        this.opts.mode !== 'practice' &&
        this.opts.mode !== 'backing' &&
        this.opts.mode !== 'demo' &&
        this.sound.clock - this.lastPreview >= 0.045
      ) {
        this.preview = this.answer.review(this.phrase, this.sec * 1000);
        this.lastPreview = this.sound.clock;
      }
      const report = this.review ?? this.preview;
      if (report)
        marks = report.notes
          .map((n) => {
            if (n.status === 'hit') return '✓';
            if (n.meanCents === null) return this.review ? '–' : ' ';
            if (!this.review && n.timingOffsetMs === null) return ' ';
            if (Math.abs(n.meanCents) <= 50) return '◷';
            return n.meanCents < 0 ? '↑' : '↓';
          })
          .join('');
    }
    const view = {
      attempt: this.timed ? this.attempt : undefined,
      score:
        this.opts.input && this.timed && this.review
          ? Math.floor((this.review.hits * 100) / this.phrase.notes.length)
          : undefined,
      notes: this.phrase.notes,
      marks,
      active: phase === 'find' ? this.found : undefined,
      phase,
      beat: phase === 'find' || phase === 'matched' ? -1 : Math.floor(Math.max(0, beat)) % 4,
      bar,
      last: this.phrase.last,
      message,
      round: this.round,
      step: this.phrase.step,
      stage: this.phrase.stage,
      stages: this.phrase.stages,
    };
    if (
      !this.lastView ||
      Object.keys(view).some((k) => view[k as keyof View] !== this.lastView![k as keyof View])
    ) {
      this.lastView = view;
      this.opts.show(view);
    }
  }
  private tick() {
    const now = this.sound.clock;
    const horizon = now + 0.14;
    const beat = (this.sound.audibleTime - this.start) / this.sec;
    const { mode, settings, input } = this.opts;
    const { mix } = settings();
    const p = this.phrase;
    const previousStart = this.start;
    const end = this.start + this.beats * this.sec;
    const demo = mode === 'demo';
    if (
      !this.hunting &&
      beat >= this.question + p.beats + 0.16 / this.sec &&
      !this.review &&
      !demo &&
      mode !== 'practice' &&
      mode !== 'backing'
    ) {
      this.assess();
    }
    const exhausted = this.timed && !this.grooveComplete && this.attempt >= 3 && !!this.review;
    if (exhausted && beat >= this.beats) {
      this.stop();
      this.display('done', 0, 'Press play for three more takes of this stage.');
      return;
    }
    if (this.grooveComplete && beat >= this.beats) {
      this.stop();
      this.display(input ? 'matched' : 'done', 0, input ? this.review?.text : 'Input off · play along');
      return;
    }
    if (!this.hunting && (this.finish || demo) && beat >= this.beats) {
      this.stop();
      this.display('done', 0, demo ? '' : input ? 'Played from memory.' : 'End of practice · input off');
      return;
    }
    if (this.opts.backing && (!this.lastMix || !sameMix(this.lastMix, mix))) {
      this.lastMix = { ...mix };
      this.opts.backing.update(mix);
    }
    if (!this.hunting && !demo && !this.finish && !this.grooveComplete && !exhausted && horizon >= end) {
      const next = this.phrases[this.nextRound];
      if (
        this.opts.find &&
        input &&
        mode === 'learn' &&
        !this.retry &&
        this.nextRound > this.round &&
        next.step === 'echo'
      ) {
        this.hunting = true;
        this.found = 0;
        this.held = -Infinity;
        this.ringing = undefined;
        this.hint = '';
        this.direction = '';
      }
      this.round = this.nextRound;
      this.plan(Math.max(end, now + 0.008), true);
    }
    while (this.cursor < this.pending.length) {
      const hit = this.pending[this.cursor];
      const when = this.start + hit.at * this.sec;
      if (when > horizon) break;
      if (when > now - 0.045) this.sound.play(hit, when, this.sec, mix);
      this.cursor++;
    }
    if (previousStart !== this.start || beat < 0) return;
    if (this.hunting && beat >= p.beats && beat < this.question) {
      this.display('handoff', beat, beat - p.beats < 0.5 ? 'One more click' : 'Play when ready');
      return;
    }
    if (beat < this.question || demo) {
      const count = this.timed || mode === 'backing' || ((p.memory || p.step === 'cue') && !this.retry);
      this.display(
        count ? 'count' : 'call',
        beat,
        count
          ? this.timed
            ? 'Count four. Play on the next one.'
            : p.step === 'cue'
              ? 'Start on that note after the count.'
              : 'Play from memory after the count.'
          : this.returnTo != null
            ? 'Revisit this phrase, then put it back in.'
            : p.step === 'join'
              ? 'Hear the full passage.'
              : this.hunting
                ? 'Two clicks, then play at your pace.'
                : !demo
                  ? 'Come in after the two clicks.'
                  : '',
        count ? p.first : Math.min(p.last, p.first + Math.floor(Math.max(0, beat) / 4)),
      );
    } else if (this.hunting) {
      if (this.found >= p.notes.length) {
        this.stop();
        this.opts.matched?.();
        this.display(mode === 'find' ? 'done' : 'matched', 0, 'All notes matched');
        return;
      }
      this.display('find', beat, this.hint || (input ? 'No timer. Tap the lit box for a hint.' : ''));
    } else if (beat < this.question + p.beats) {
      this.display(
        (p.memory && !this.retry) || mode === 'backing' ? 'recall' : 'answer',
        beat,
        this.timed && input ? (beat - this.question < 1 ? 'Beat one · play now' : 'Stay with the drums') : '',
        p.first + Math.floor((beat - this.question) / 4),
      );
    } else {
      this.display('review', beat, input ? this.review?.text || '' : 'Input off · play along by ear');
    }
  }
}
