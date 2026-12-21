import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EarSession, type SessionOptions, type View } from '../src/audio/earSession.ts';
import { initialMix, type BandMix, type Hit } from '../src/audio/arrangement.ts';
import type { SampleBand } from '../src/audio/sampleBand.ts';
import type { GuitarCourse } from '../src/data/guitarCourses.ts';

function makeCourse(overrides: Partial<GuitarCourse> = {}): GuitarCourse {
  return {
    id: 'test-hard-rock',
    order: 1,
    chapterId: 'marshall-rock',
    title: 'Test Hard Rock Riff',
    subtitle: 'Constructed 2-bar course for band clock tests',
    styleLabel: 'Hard Rock',
    keySignature: 'E Minor',
    tempoBpm: 120,
    beatsPerBar: 4,
    totalBars: 2,
    defaultGroove: 'hard-rock',
    barChords: ['E5', 'A5'],
    notes: [
      {
        id: 'n1',
        label: 'E2',
        bar: 1,
        beatInBar: 0,
        startBeat: 0,
        durationBeats: 1,
        stringNum: 6,
        fret: 0,
        isAnchor: true,
      },
      {
        id: 'n2',
        label: 'G2',
        bar: 1,
        beatInBar: 2,
        startBeat: 2,
        durationBeats: 1,
        stringNum: 6,
        fret: 3,
        isAnchor: false,
      },
      {
        id: 'n3',
        label: 'A2',
        bar: 2,
        beatInBar: 0,
        startBeat: 4,
        durationBeats: 1,
        stringNum: 5,
        fret: 0,
        isAnchor: true,
      },
      {
        id: 'n4',
        label: 'E2',
        bar: 2,
        beatInBar: 2,
        startBeat: 6,
        durationBeats: 2,
        stringNum: 6,
        fret: 0,
        isAnchor: false,
      },
    ],
    ...overrides,
  };
}

function makeMix(overrides: Partial<BandMix> = {}) {
  return { ...initialMix('hard-rock'), ...overrides };
}

interface ScheduledHit {
  hit: Hit;
  when: number;
}

function createHarness(course: GuitarCourse, bpm = course.tempoBpm, mix = makeMix(), withPlayLead = false) {
  let clock = 10;
  let stops = 0;
  let tick: (() => void) | undefined;
  const played: ScheduledHit[] = [];
  const backingPlays: { when: number }[] = [];
  const leadPlays: { when: number; mix: BandMix }[] = [];
  const backingUpdates: BandMix[] = [];
  const views: View[] = [];
  const sound = {
    get clock() {
      return clock;
    },
    get audibleTime() {
      return clock;
    },
    play(hit: Hit, when: number) {
      played.push({ hit, when });
    },
    stop() {
      stops++;
    },
  } as unknown as SampleBand;
  return {
    played,
    backingPlays,
    leadPlays,
    backingUpdates,
    views,
    get stops() {
      return stops;
    },
    setMix(next: BandMix) {
      mix = next;
    },
    getMix() {
      return mix;
    },
    advanceTo(target: number) {
      while (clock + 0.05 < target) {
        clock += 0.05;
        tick?.();
      }
      clock = target;
      tick?.();
    },
    run(overrides: Partial<SessionOptions>) {
      const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: {
          setInterval(fn: () => void) {
            tick = fn;
            return 1;
          },
          clearInterval() {
            tick = undefined;
          },
        },
      });
      const session = new EarSession(sound, {
        course,
        first: 1,
        last: course.totalBars,
        mode: 'demo',
        round: 0,
        find: false,
        input: true,
        latency: 0,
        settings: () => ({ mix, bpm }),
        backing: {
          play(when) {
            backingPlays.push({ when });
          },
          ...(withPlayLead
            ? {
                playLead(when: number, current: BandMix) {
                  leadPlays.push({ when, mix: { ...current } });
                },
              }
            : {}),
          update(current) {
            backingUpdates.push({ ...current });
          },
        },
        show(view) {
          views.push(view);
        },
        result() {},
        ...overrides,
      });
      session.startPlaying();
      return {
        cleanup() {
          session.stop();
          if (previous) Object.defineProperty(globalThis, 'window', previous);
          else Reflect.deleteProperty(globalThis, 'window');
        },
      };
    },
  };
}

const isGrooveChannel = (h: ScheduledHit) =>
  h.hit.channel === 'drums' || h.hit.channel === 'bass' || h.hit.channel === 'rhythm';

const approx = (actual: number, expected: number, label?: string) => {
  assert.ok(
    Math.abs(actual - expected) < 1e-6,
    `${label ? label + ': ' : ''}expected ${actual} to be close to ${expected}`,
  );
};

test('demo plays prepared backing once at call start and preserves lead without generated groove', () => {
  const course = makeCourse();
  const h = createHarness(course);
  const { cleanup } = h.run({ mode: 'demo' });
  try {
    const start = 10.11;
    const sec = 60 / course.tempoBpm;
    assert.equal(h.backingPlays.length, 1);
    approx(h.backingPlays[0].when, start, 'demo backing start');

    h.advanceTo(start + course.totalBars * 4 * sec + 0.1);
    assert.equal(h.backingPlays.length, 1);
    assert.equal(h.played.filter(isGrooveChannel).length, 0, 'no generated drums/bass/rhythm');
    assert.equal(
      h.played.filter((p) => p.hit.channel === 'lead').length,
      course.notes.length,
      'lead preserved',
    );
    assert.equal(h.stops, 1);
  } finally {
    cleanup();
  }
});

test('untimed Notes plays backing during call only and never during handoff or indefinite wait', () => {
  const course = makeCourse();
  const h = createHarness(course);
  const { cleanup } = h.run({ mode: 'repeat', lesson: 'notes' });
  try {
    const start = 10.11;
    const sec = 60 / course.tempoBpm;
    const beats = course.totalBars * 4;
    assert.equal(h.backingPlays.length, 1);
    approx(h.backingPlays[0].when, start, 'notes call backing start');

    // Run through call, two stick clicks, and several seconds of indefinite find wait.
    h.advanceTo(start + (beats + 8) * sec);
    assert.equal(h.backingPlays.length, 1, 'no replay during find wait');
    assert.equal(h.played.filter(isGrooveChannel).length, 0, 'no generated drums/bass/rhythm');
    assert.equal(
      h.played.filter((p) => p.hit.channel === 'lead').length,
      course.notes.length,
      'lead preserved',
    );
    assert.equal(h.played.filter((p) => p.hit.channel === 'cue').length, 2, 'two handoff clicks preserved');
    assert.equal(h.views.at(-1)?.phase, 'find');
  } finally {
    cleanup();
  }
});

test('timed groove schedules backing only on response after four-beat count and keeps cues, pickup, and metronome review', () => {
  for (const lesson of ['groove', 'finale'] as const) {
    const course = makeCourse();
    const h = createHarness(course);
    const { cleanup } = h.run({ mode: 'repeat', lesson });
    try {
      const start = 10.11;
      const sec = 60 / course.tempoBpm;
      const beats = course.totalBars * 4;
      const responseStart = start + 4 * sec;
      const reviewStart = responseStart + beats * sec;
      const end = reviewStart + 4 * sec;

      assert.equal(h.backingPlays.length, 1, `${lesson}: one backing call on attempt 1`);
      approx(h.backingPlays[0].when, responseStart, `${lesson}: starts after 4-beat count`);

      // Advance into attempt 2 (no guitar input -> retry after review).
      h.advanceTo(end + 0.01);

      const attempt1Hits = h.played.filter((p) => p.when < end - 0.001);
      const countCues = attempt1Hits.filter((p) => p.hit.channel === 'cue' && p.when < responseStart - 1e-6);
      assert.equal(countCues.length, 4, `${lesson}: 4 stick count hits preserved`);

      const pickupHits = attempt1Hits.filter(
        (p) => p.hit.channel === 'drums' && p.hit.key === 46 && p.when < responseStart - 1e-6,
      );
      assert.equal(pickupHits.length, 1, `${lesson}: hat pickup preserved before beat one`);

      const responseGrooveHits = attempt1Hits.filter(
        (p) => isGrooveChannel(p) && p.when >= responseStart - 1e-6 && p.when < reviewStart - 1e-6,
      );
      assert.equal(responseGrooveHits.length, 0, `${lesson}: no generated groove during response`);

      const reviewHits = attempt1Hits.filter(
        (p) => p.hit.channel === 'drums' && p.when >= reviewStart - 1e-6 && p.when < end - 1e-6,
      );
      assert.equal(reviewHits.length, 4, `${lesson}: metronome review clicks preserved`);

      assert.equal(h.backingPlays.length, 2, `${lesson}: attempt 2 scheduled once`);
      approx(h.backingPlays[1].when, end + 4 * sec, `${lesson}: attempt 2 starts after its 4-beat count`);
    } finally {
      cleanup();
    }
  }
});

test('practice schedules backing for call and answer and repeats cleanly for subsequent loops', () => {
  const course = makeCourse();
  const h = createHarness(course);
  const { cleanup } = h.run({ mode: 'practice' });
  try {
    const start = 10.11;
    const sec = 60 / course.tempoBpm;
    const beats = course.totalBars * 4;
    const loopLen = 2 * beats * sec;

    assert.equal(h.backingPlays.length, 2, 'loop 1 schedules call + answer');
    approx(h.backingPlays[0].when, start, 'loop 1 call');
    approx(h.backingPlays[1].when, start + beats * sec, 'loop 1 answer');

    h.advanceTo(start + loopLen + beats * sec);

    assert.equal(h.backingPlays.length, 4, 'loop 2 schedules call + answer');
    approx(h.backingPlays[2].when, start + loopLen, 'loop 2 call');
    approx(h.backingPlays[3].when, start + loopLen + beats * sec, 'loop 2 answer');

    assert.equal(h.played.filter(isGrooveChannel).length, 0, 'no generated drums/bass/rhythm across loops');
    assert.equal(
      h.played.filter((p) => p.hit.channel === 'lead').length,
      course.notes.length * 2,
      'lead plays each loop',
    );
    assert.equal(h.played.filter((p) => p.hit.channel === 'cue').length, 4, 'handoff clicks play each loop');
  } finally {
    cleanup();
  }
});

test('live mixer changes forward to backing.update in tick without spamming unchanged mixes', () => {
  const course = makeCourse();
  const h = createHarness(course);
  const { cleanup } = h.run({ mode: 'practice' });
  try {
    assert.equal(h.backingUpdates.length, 0, 'no redundant update right after plan');

    h.advanceTo(10.5);
    assert.equal(h.backingUpdates.length, 0, 'unchanged mix does not call update');

    h.setMix(makeMix({ bass: 0.25, drums: 0.5 }));
    h.advanceTo(10.6);
    assert.equal(h.backingUpdates.length, 1);
    assert.equal(h.backingUpdates[0].bass, 0.25);
    assert.equal(h.backingUpdates[0].drums, 0.5);

    h.advanceTo(10.7);
    assert.equal(h.backingUpdates.length, 1, 'still unchanged after update');

    // In-place mutation must also be detected.
    h.getMix().rhythm = 0.1;
    h.advanceTo(10.8);
    assert.equal(h.backingUpdates.length, 2);
    assert.equal(h.backingUpdates[1].rhythm, 0.1);
  } finally {
    cleanup();
  }
});

test('falls back to generated groove when backing is missing or bpm/style/range is incompatible', () => {
  const cases: Array<{ name: string; opts: Partial<SessionOptions>; bpm?: number; mix?: BandMix }> = [
    { name: 'no backing', opts: { mode: 'demo', backing: undefined } },
    { name: 'changed bpm', opts: { mode: 'demo' }, bpm: 100 },
    { name: 'non-hard-rock groove', opts: { mode: 'demo' }, mix: makeMix({ groove: 'blues-shuffle' }) },
    { name: 'partial bar range', opts: { mode: 'demo', first: 1, last: 1 } },
  ];

  for (const tc of cases) {
    const course = makeCourse();
    const h = createHarness(course, tc.bpm ?? course.tempoBpm, tc.mix ?? makeMix());
    const { cleanup } = h.run(tc.opts);
    try {
      const sec = 60 / (tc.bpm ?? course.tempoBpm);
      h.advanceTo(10.11 + 4 * sec);
      assert.equal(h.backingPlays.length, 0, `${tc.name}: prepared backing must not play`);
      assert.ok(h.played.filter(isGrooveChannel).length > 0, `${tc.name}: generated groove must play`);
    } finally {
      cleanup();
    }
  }
});

test('one solo per Listen, with no retriggered notes or melody on the response', () => {
  const course = makeCourse();
  const start = 10.11;
  const sec = 60 / course.tempoBpm;
  const beats = course.totalBars * course.beatsPerBar;
  const cases: Array<{ run: Partial<SessionOptions>; parts: number; solo: boolean }> = [
    { run: { mode: 'demo' }, parts: 1, solo: true },
    { run: { mode: 'find' }, parts: 1, solo: true },
    { run: { mode: 'repeat', lesson: 'notes' }, parts: 1, solo: true },
    { run: { mode: 'repeat' }, parts: 2, solo: true },
    { run: { mode: 'practice' }, parts: 2, solo: true },
    { run: { mode: 'backing' }, parts: 1, solo: false },
    { run: { mode: 'repeat', lesson: 'groove' }, parts: 1, solo: false },
    { run: { mode: 'repeat', lesson: 'finale' }, parts: 1, solo: false },
  ];
  for (const { run, parts, solo } of cases) {
    const label = run.lesson ?? run.mode;
    const h = createHarness(course, course.tempoBpm, makeMix({ tone: 'clean' }), true);
    const { cleanup } = h.run(run);
    try {
      h.advanceTo(start + (beats + 2) * sec);
      assert.equal(h.leadPlays.length, solo ? 1 : 0, label);
      assert.equal(h.backingPlays.length, parts, label);
      assert.equal(h.played.filter((p) => p.hit.channel === 'lead').length, 0, label);
      if (solo) {
        approx(h.leadPlays[0].when, start, 'solo start');
        assert.equal(h.leadPlays[0].mix.tone, 'clean');
      }
      if (run.mode === 'practice') {
        const next = start + beats * 2 * sec;
        h.setMix(makeMix({ tone: 'drive' }));
        h.advanceTo(next + 0.15);
        assert.equal(h.leadPlays.length, 2);
        approx(h.leadPlays[1].when, next, 'next call');
        assert.equal(h.leadPlays[1].mix.tone, 'drive');
      }
      if (run.lesson === 'notes') {
        h.advanceTo(start + (beats + 8) * sec);
        assert.equal(h.leadPlays.length, 1);
        assert.equal(h.played.filter((p) => p.hit.channel === 'cue').length, 2);
        assert.equal(h.views.at(-1)?.phase, 'find');
      }
    } finally {
      cleanup();
    }
  }
});

test('only a changed tempo or slice needs a new solo, while changing grooves only replaces accompaniment', () => {
  const cases: Array<{
    original: BandMix['groove'];
    groove: BandMix['groove'];
    bpm?: number;
    last?: number;
    solo: boolean;
    band: boolean;
  }> = [
    { original: 'hard-rock', groove: 'hard-rock', bpm: 100, solo: false, band: false },
    { original: 'hard-rock', groove: 'hard-rock', last: 1, solo: false, band: false },
    { original: 'hard-rock', groove: 'blues-shuffle', solo: true, band: false },
    { original: 'blues-shuffle', groove: 'hard-rock', solo: true, band: false },
    { original: 'blues-shuffle', groove: 'blues-shuffle', solo: true, band: true },
    { original: 'country-train', groove: 'country-train', solo: true, band: false },
  ];
  for (const { original, groove, bpm, last, solo, band } of cases) {
    const course = makeCourse({ defaultGroove: original });
    const h = createHarness(course, bpm ?? course.tempoBpm, initialMix(groove), true);
    const { cleanup } = h.run({ mode: 'demo', last: last ?? course.totalBars });
    try {
      h.advanceTo(11.9);
      assert.equal(h.leadPlays.length, Number(solo));
      assert.equal(h.backingPlays.length, Number(band));
      assert.equal(
        h.played.some((p) => p.hit.channel === 'lead'),
        !solo,
      );
      assert.equal(h.played.some(isGrooveChannel), !band);
    } finally {
      cleanup();
    }
  }
});

test('lead gain changes trigger backing.update without spamming unchanged mixes', () => {
  const course = makeCourse();
  const h = createHarness(course, course.tempoBpm, makeMix(), true);
  const { cleanup } = h.run({ mode: 'practice' });
  try {
    h.advanceTo(10.5);
    assert.equal(h.backingUpdates.length, 0);

    h.setMix(makeMix({ lead: 0.42 }));
    h.advanceTo(10.6);
    assert.equal(h.backingUpdates.length, 1);
    assert.equal(h.backingUpdates[0].lead, 0.42);

    h.advanceTo(10.7);
    assert.equal(h.backingUpdates.length, 1);

    h.getMix().lead = 0.65;
    h.advanceTo(10.8);
    assert.equal(h.backingUpdates.length, 2);
    assert.equal(h.backingUpdates[1].lead, 0.65);
  } finally {
    cleanup();
  }
});
