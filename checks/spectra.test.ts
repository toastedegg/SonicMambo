import { linkPhrases } from '../src/data/linkPhrases.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import { DspPipeline } from '../src/dsp/pipeline.ts';
import { openGuitarScore } from '../src/importers/guitarScore.ts';
import { GUITAR_COURSES } from '../src/data/guitarCourses.ts';
import { Answer, passage, sequence } from '../src/utils/phraseCoach.ts';
import { EarSession, type View } from '../src/audio/earSession.ts';
import { grooveBeat, initialMix, type Hit } from '../src/audio/arrangement.ts';
import { noteLabelToMidi, midiToFrequency } from '../src/utils/noteFromFrequency.ts';

Object.assign(globalThis, { DOMParser });
const read = (name: string) => readFileSync(name, 'utf8');
const xml = read('public/examples/afterglow.musicxml');
const solo = openGuitarScore(read('src/data/lead.musicxml')).read(0);
const study = openGuitarScore(read('src/data/strings.musicxml'));
const blues = GUITAR_COURSES[0];
const phrase = passage(solo, 1, 1);
const keys = [79, 78, 76, 74, 73, 71, 69];
const beat = 60000 / 86;

test('MusicXML maps octave guitar, gaps, harmony, named parts and sections', () => {
  const song = openGuitarScore(xml).read(0);
  assert.equal(song.title, 'Afterglow');
  assert.equal(song.tempoBpm, 88);
  assert.equal(song.barChords[0], 'Am7');
  assert.equal(song.notes[0].label, 'A3');
  assert.equal(song.notes[1].startBeat, 1.5);
  assert.match(study.names[1], /^Slide and release$/);
  assert.deepEqual(study.read(1).sections?.[1], { name: 'Answer', first: 3, last: 4 });
  assert.equal(study.read(0).notes[1].tech, 'hammer');
  assert(study.read(1).notes.some((n) => n.tech === 'bend-release'));
  assert.deepEqual(
    solo.notes.map((n) => noteLabelToMidi(n.label)),
    keys,
  );
  assert.deepEqual(
    solo.notes.map((n) => n.fret),
    [14, 14, 12, 15, 14, 12, 10],
  );
  assert.equal(solo.notes[0].tech, 'half-bend');
  assert.equal(solo.notes[6].durationBeats, 2.5);
});
test('invalid or ambiguous MusicXML cannot silently change the phrase', () => {
  for (const [from, to, re] of [
    ['<beats>4', '<beats>3', /4\/4/],
    ['<fret>2', '<fret>5', /fret/],
    ['<note>', '<note><chord/>', /single-note/],
    ['<note>', '<backup/><note>', /single melody/],
    ['<note>', '<repeat/><note>', /repeats/],
    ['<duration>2', '<duration>1', /four beats/],
    ['tempo="88"', 'tempo="300"', /tempo/],
  ] as const)
    assert.throws(() => openGuitarScore(xml.replace(from, to)).read(0), re);
  assert.throws(() => openGuitarScore('<!ENTITY hello>'), /entities/);
  assert.throws(() => openGuitarScore('<svg/>'), /partwise/);
  assert.throws(() => study.read(5), /part/);
});
test('swing subdivision, chord change and space for the answer', () => {
  const call = grooveBeat('blues-shuffle', 'Em7 / A7', 3, false);
  const answer = grooveBeat('blues-shuffle', 'Em7 / A7', 3, true);
  assert(call.some((h) => h.channel === 'rhythm' && Math.abs(h.at - (3 + 2 / 3)) < 1e-8));
  assert(!answer.some((h) => h.channel === 'rhythm'));
  assert.equal(grooveBeat('hard-rock', 'Em7 / A7', 2, false).find((h) => h.channel === 'bass')?.key, 33);
  assert.deepEqual(grooveBeat('off', 'G', 1, false), []);
  const rounds = sequence(blues, 1, 4);
  assert.equal(rounds[0].notes.length, 5);
  assert.equal(rounds[1].notes.length, 5);
  assert.deepEqual(
    rounds.filter((r) => r.memory).map((r) => r.beats),
    [16],
  );
  assert.equal(rounds.at(-2)?.step, 'join');
  assert.deepEqual(
    sequence(solo, 1, 1).map((r) => [r.step, r.notes.length]),
    [
      ['echo', 7],
      ['cue', 7],
      ['recall', 7],
    ],
  );
  assert(rounds.at(-1)?.memory && rounds.at(-1)?.beats === 16);
});

const frame = (timeMs: number, key: number) => ({
  timeMs,
  rms: 0.15,
  confidence: 0.99,
  midi: key,
  rawHz: midiToFrequency(key),
  smoothedHz: midiToFrequency(key),
  centsOffset: 0,
  label: null,
});
function perform(shift = 0, error = -1) {
  const a = new Answer();
  keys.forEach((key, i) => {
    const at = (i * beat) / 4 + shift;
    for (let t = 0; t < (i === 6 ? 1420 : 115); t += 14)
      a.push(at + t, frame(at + t, key + (error === i ? 2 : 0) + (i === 6 ? Math.sin(t / 31) * 0.28 : 0)), 0);
  });
  return a.review(phrase, beat);
}
test('G5 high run, sustained vibrato, early, late, quiet, wrong and missing', () => {
  assert.equal(perform().hits, 7);
  assert.equal(perform().kind, 'clear');
  assert.match(perform(-144).text, /early/);
  assert.match(perform(149).text, /late/);
  assert.equal(perform(0, 2).kind, 'pitch');
  assert.equal(perform(0, 2).focus, 2);
  assert.equal(new Answer().review(phrase, beat).kind, 'quiet');
  const a = new Answer();
  for (let i = 0; i < 6; i++) a.push(i * 15, frame(i * 15, 79), 0);
  assert.equal(a.review(phrase, beat).kind, 'missing');
});
test('a weak fundamental with consecutive partials is not promoted to the loud third', () => {
  for (const hz of [97, 112, 152, 167]) {
    const render = (weights: number[]) => {
      const wave = Float32Array.from({ length: 11025 }, (_, i) =>
        weights.reduce((sum, w, k) => sum + 0.19 * w * Math.sin((2 * Math.PI * (k + 1) * hz * i) / 44100), 0),
      );
      const { frames } = new DspPipeline().pushSamples(wave);
      return frames
        .slice(-18)
        .filter((f) => f.confidence > 0.65)
        .map((f) => f.smoothedHz ?? 0);
    };
    const low = render([0.045, 0.63, 1, 0.42, 0.3, 0.18]);
    assert(low.length >= 12 && low.every((n) => Math.abs(n - hz) < 2), JSON.stringify(low));
    // An actual higher note with its own second harmonic must stay up.
    const high = render([0, 0, 1, 0, 0, 0.4]);
    assert(high.length >= 12 && high.every((n) => Math.abs(n - hz * 3) < 4), JSON.stringify(high));
  }
});

test('audio clock schedules a count, preserves batched capture timestamps and leaves room for a real answer', () => {
  let tick = () => {};
  Object.assign(globalThis, {
    window: {
      setInterval: (fn: () => void) => {
        tick = fn;
        return 1;
      },
      clearInterval: () => {
        tick = () => {};
      },
    },
  });
  let clock = 0;
  const sounds: { hit: Hit; at: number }[] = [];
  const band = {
    get clock() {
      return clock;
    },
    get audibleTime() {
      return clock;
    },
    stop() {},
    play(hit: Hit, at: number) {
      sounds.push({ hit, at });
    },
  };
  const views: View[] = [];
  const results: string[] = [];
  const options = {
    course: solo,
    first: 1,
    last: 1,
    mode: 'repeat' as const,
    round: 0,
    find: false,
    input: true,
    latency: 0,
    settings: () => ({ bpm: 86, mix: initialMix('hard-rock') }),
    show: (v: View) => views.push(v),
    result: (_p: unknown, r: { kind: string }) => results.push(r.kind),
  };
  const player = new EarSession(band as never, options);
  player.startPlaying();
  const runTo = (ms: number) => {
    while (clock * 1000 + 16 < ms) {
      clock += 0.016;
      tick();
    }
    clock = ms / 1000;
    tick();
  };
  const answerAt = 110 + 4 * beat;
  runTo(110);
  player.receive(frame(110, 79), 0);
  runTo(answerAt);
  assert.equal(sounds.filter((s) => s.hit.channel === 'lead').length, 7);
  assert.equal(sounds.filter((s) => s.hit.channel === 'cue').length, 2);
  keys.forEach((key, i) => {
    const start = answerAt + (i * beat) / 4;
    runTo(start + 100);
    for (let t = 0; t <= 100; t += 15) player.receive(frame(start + t, key), 0);
  });
  runTo(answerAt + 4 * beat + 210);
  assert.deepEqual(results, ['clear']);
  assert(views.some((v) => v.phase === 'answer' && v.marks?.trim() === '✓✓✓✓✓✓✓'));
  assert(!sounds.some((s) => s.hit.channel === 'lead' && s.at >= answerAt / 1000));
  runTo(110 + 12 * beat + 10);
  assert(Math.abs(sounds.filter((s) => s.hit.channel === 'lead')[7].at - (110 + 12 * beat) / 1000) < 0.00001);
  player.stop();

  clock = 0;
  const hunt = new EarSession(band as never, { ...options, mode: 'find' });
  hunt.startPlaying();
  runTo(answerAt + 50);
  assert.equal(views.at(-1)?.phase, 'handoff');
  runTo(answerAt + beat + 50);
  assert.equal(views.at(-1)?.phase, 'find');
  const heard = sounds.length;
  hunt.hearTarget();
  assert.equal(sounds.length, heard + 1);
  assert.equal(sounds.at(-1)?.hit.key, 79);
  assert.equal(sounds.at(-1)?.hit.tech, 'half-bend');
  for (const [key, arrow] of [
    [76, '↑'],
    [81, '↓'],
  ] as const) {
    clock += 0.016;
    hunt.receive(frame(clock * 1000, key), 0);
    tick();
    assert.equal(views.at(-1)?.marks, arrow);
    assert.equal(views.at(-1)?.active, 0);
  }
  for (const key of keys) {
    for (let j = 0; j < 11; j++) {
      clock += 0.016;
      hunt.receive(frame(clock * 1000, key), 0);
      tick();
    }
    assert.equal(views.at(-1)?.marks, '✓'.repeat(keys.indexOf(key) + 1));
  }
  runTo(clock * 1000 + 800);
  assert.equal(views.at(-1)?.phase, 'done');

  clock = 0;
  sounds.length = 0;
  let completed = 0;
  const free = new EarSession(band as never, {
    ...options,
    mode: 'learn',
    lesson: 'notes',
    find: true,
    matched: () => completed++,
  });
  free.startPlaying();
  runTo(answerAt + beat + 4200);
  assert.equal(sounds.filter((s) => s.hit.channel === 'cue').length, 2);
  assert.equal(views.at(-1)?.phase, 'find');
  // A brief pitch crossing should not get credit for the opening note.
  for (let j = 0; j < 3; j++) {
    clock += 0.016;
    free.receive(frame(clock * 1000, keys[0]), 0);
    tick();
  }
  assert.equal(views.at(-1)?.active, 0);
  assert.equal(completed, 0);
  for (const key of keys) {
    runTo(clock * 1000 + 1480);
    for (let j = 0; j < 10; j++) {
      clock += 0.016;
      free.receive(frame(clock * 1000, key), 0);
      tick();
    }
  }
  runTo(clock * 1000 + 6000);
  assert.equal(completed, 1);
  assert.equal(views.at(-1)?.phase, 'matched');
  assert.equal(views.at(-1)?.marks, '✓✓✓✓✓✓✓');
  assert.deepEqual(results, ['clear']);
  for (const [lesson, skip, pass] of [
    ['groove', 0, false],
    ['groove', 3, true],
    ['finale', 1, true],
    ['finale', -1, true],
    ['finale', 2, false],
  ] as const) {
    clock = 0;
    sounds.length = 0;
    let saved = false;
    const groove = new EarSession(band as never, {
      ...options,
      lesson,
      result: (_p, _r, _t, complete) => {
        saved = complete;
      },
    });
    groove.startPlaying();
    runTo(110 + beat * 3.25);
    assert.equal(views.at(-1)?.phase, 'count');
    assert.equal(views.at(-1)?.beat, 3);
    runTo(answerAt + 5);
    assert.equal(sounds.filter((s) => s.hit.channel === 'cue').length, 4);
    assert(sounds.some((s) => s.hit.key === 36 && Math.abs(s.at * 1000 - answerAt) < 1));
    assert(!sounds.some((s) => s.hit.channel === 'lead'));
    keys.forEach((key, i) => {
      if (i === skip || (skip === 2 && i === 3)) return;
      const start = answerAt + (i * beat) / 4;
      for (let j = 0; j < 100; j += 15) {
        runTo(start + j + 10);
        groove.receive(frame(start + j, key), 0);
      }
    });
    runTo(answerAt + beat * 4 + 200);
    assert.equal(saved, pass, 'downbeat + 85% required, omitted ' + skip);
    assert.equal(views.at(-1)?.score, skip < 0 ? 100 : skip === 2 ? 71 : 85);
    runTo(answerAt + beat * 8 + 100);
    assert.equal(views.at(-1)?.phase, pass ? 'matched' : 'count');
    if (!pass) {
      runTo(110 + 36 * beat + 250);
      assert.equal(views.at(-1)?.phase, 'done');
      assert.equal(views.at(-1)?.attempt, 3);
      assert.equal(sounds.filter((s) => s.hit.channel === 'cue').length, 12);
      assert.equal(saved, false);
    }
    groove.stop();
  }
});

test('a missed beat retries the same call, then a guided correction still requires actual recall', () => {
  let tick = () => {};
  Object.assign(globalThis, {
    window: {
      setInterval: (fn: () => void) => {
        tick = fn;
        return 1;
      },
      clearInterval: () => {
        tick = () => {};
      },
    },
  });
  let now = 0;
  const band = {
    get clock() {
      return now / 1000;
    },
    get audibleTime() {
      return now / 1000;
    },
    play() {},
    stop() {},
  };
  const phases: string[] = [];
  const attempts: string[] = [];
  const session = new EarSession(band as never, {
    mode: 'learn',
    course: blues,
    first: 1,
    last: 1,
    round: 0,
    find: false,
    input: true,
    latency: 0,
    settings: () => ({ bpm: 120, mix: initialMix('hard-rock') }),
    show: (v) => {
      if (phases.at(-1) !== v.phase) phases.push(v.phase);
    },
    result: (p, r, b, done) => {
      assert.equal(b, 120);
      attempts.push([p.notes.length, r.kind, done].join('/'));
    },
  });
  session.startPlaying();
  // 4 beats of call/count, 4 beats to play, then 4 beats of feedback.
  const play = (round: number, count: number, delay: number) => {
    const start = 110 + 6000 * round;
    const melody = blues.notes.slice(0, count);
    for (; now < start + 6000; now += 10) {
      const elapsed = now - start - 2000 - delay;
      const note = melody.find((n) => elapsed >= n.startBeat * 500 && elapsed < n.startBeat * 500 + 105);
      if (note) session.receive(frame(now, noteLabelToMidi(note.label)!), 0);
      tick();
    }
  };
  play(0, 5, 145);
  play(1, 5, 0);
  play(2, 5, 0);
  play(3, 5, 145);
  play(4, 5, 0);
  play(5, 5, 0);
  tick();
  assert.deepEqual(attempts, [
    '5/timing/false',
    '5/clear/false',
    '5/clear/false',
    '5/timing/false',
    '5/clear/false',
    '5/clear/true',
  ]);
  assert.equal(phases.filter((p) => p === 'count').length, 3);
  assert.equal(phases.at(-1), 'done');
});

test('the linked solo fades the guide, repairs only the missed answer, then checks both bars again', () => {
  const parts = openGuitarScore(read('src/data/lead.musicxml'));
  const song = linkPhrases([parts.read(0), parts.read(2)], 'solo', 'Solo');
  const rounds = sequence(song, 1, 2);
  assert.deepEqual(
    rounds.map((p) => p.notes.length),
    [7, 7, 7, 7, 14, 14],
  );
  let tick = () => {};
  Object.assign(globalThis, {
    window: {
      setInterval: (fn: () => void) => {
        tick = fn;
        return 1;
      },
      clearInterval: () => {
        tick = () => {};
      },
    },
  });
  let now = 0;
  const live: Hit[] = [];
  const sounds = {
    get clock() {
      return now / 1000;
    },
    get audibleTime() {
      return now / 1000;
    },
    play(hit: Hit, at: number) {
      live.push({ ...hit, at: Math.round(at * 1000) });
    },
    stop() {},
  };
  const checkpoints: number[] = [];
  const attempts: number[] = [];
  let done = false;
  let phase = '';
  const session = new EarSession(sounds as never, {
    mode: 'learn',
    course: song,
    first: 1,
    last: 2,
    round: 0,
    find: false,
    input: true,
    latency: 0,
    settings: () => ({ bpm: 60, mix: initialMix('hard-rock') }),
    show: (v) => {
      phase = v.phase;
    },
    result: (p, r, _, complete, cleared) => {
      if (cleared) checkpoints.push(cleared);
      attempts.push(r.hits);
      done = complete;
      assert.equal(r.notes.length, p.notes.length);
    },
  });
  session.startPlaying();
  let start = 110;
  function play(round: number, miss = -1, omit = -1) {
    const p = rounds[round];
    const reply = start + (p.step === 'cue' || p.memory ? 4 : p.beats) * 1000;
    const end = reply + (p.beats + 4) * 1000;
    for (; now < end; now += 10) {
      const elapsed = now - reply;
      const i = p.notes.findIndex((n) => {
        const t = elapsed - (n.startBeat - p.offset) * 1000;
        return t >= 0 && t < 100;
      });
      if (i >= 0 && i !== omit)
        session.receive(frame(now, noteLabelToMidi(p.notes[i].label)! + (i === miss ? 2 : 0)), 0);
      tick();
    }
    const guide = live.filter(
      (h) =>
        h.at >= start &&
        h.at < reply &&
        h.instrument !== 'kit' &&
        (h.channel === 'cue' || h.channel === 'lead'),
    );
    assert.equal(guide.length, p.memory ? 0 : p.step === 'cue' ? 1 : p.notes.length);
    if (p.step === 'cue') assert.equal(guide[0].key, noteLabelToMidi(p.notes[0].label));
    assert(!live.some((h) => h.at >= reply && h.at < end && h.channel === 'lead'));
    start = end;
  }
  play(0);
  play(1, -1, 3); // one uncertain attack is recorded honestly and the stage can pass
  play(2);
  play(3);
  play(4);
  play(5, 10);
  assert.deepEqual(checkpoints, [1, 2]);
  play(2);
  assert.equal(done, false);
  play(5);
  tick();
  assert.deepEqual(attempts, [7, 6, 7, 7, 14, 13, 7, 14]);
  assert.deepEqual(checkpoints, [1, 2, 3]);
  assert.equal(phase, 'done');
  assert.equal(done, true);
});
test('half-step approach keeps its pick attack, and the bent destination must sound', () => {
  const play = (reach: boolean) => {
    const a = new Answer();
    keys.forEach((key, i) => {
      for (let t = 0; t < 155; t += 10) {
        const ms = (i * beat) / 4 + t;
        a.push(ms, frame(ms, i === 0 && (!reach || t < 90) ? key - 1 : key), 0);
      }
    });
    return a.review(phrase, beat);
  };
  assert.equal(play(true).notes[0].timingOffsetMs, 0);
  assert.equal(play(true).kind, 'clear');
  assert.equal(play(false).kind, 'pitch');
});

test('whole-phrase practice alternates both bars with a timed answer and never scores a review', () => {
  let tick = () => {};
  Object.assign(globalThis, {
    window: {
      setInterval(fn: () => void) {
        tick = fn;
        return 1;
      },
      clearInterval() {
        tick = () => {};
      },
    },
  });
  const lower = openGuitarScore(read('src/data/lead.musicxml')).read(2);
  const course = linkPhrases([solo, lower], 'pair', 'Exchange');
  let clock = 0;
  const played: { hit: Hit; at: number }[] = [];
  const phases = new Set<string>();
  const band = {
    get clock() {
      return clock;
    },
    get audibleTime() {
      return clock;
    },
    stop() {},
    play(hit: Hit, at: number) {
      played.push({ hit, at });
    },
  };
  const player = new EarSession(band as never, {
    course,
    first: 1,
    last: 2,
    mode: 'practice',
    round: 0,
    find: false,
    input: false,
    latency: 0,
    settings: () => ({ bpm: course.tempoBpm, mix: initialMix('hard-rock') }),
    show: (v) => phases.add(v.phase),
    result: () => assert.fail('A play-along cannot award course progress'),
  });
  player.startPlaying();
  const start = 0.11,
    seconds = 60 / course.tempoBpm;
  for (; clock < start + 16 * seconds + 0.02; clock += 0.01) tick();
  player.stop();
  assert.deepEqual([...phases], ['call', 'answer']);
  const lead = played.filter((e) => e.hit.channel === 'lead');
  assert.equal(lead.length, course.notes.length + 1);
  assert(Math.abs(lead.at(-1)!.at - start - 16 * seconds) < 1e-6);
  assert(played.some(({ hit, at }) => hit.key === 36 && Math.abs(at - start - 8 * seconds) < 1e-6));
});
