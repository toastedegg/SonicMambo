import assert from 'node:assert/strict';
import test from 'node:test';
import { grooveBeat, handoff, initialMix, leadLine, type Hit } from '../src/audio/arrangement.ts';
import type { GrooveStyleId } from '../src/audio/backingTrackEngine.ts';
import type { CourseTabNote } from '../src/data/guitarCourses.ts';
import { noteLabelToMidi } from '../src/utils/noteFromFrequency.ts';

const VALID_KIT_KEYS = new Set([36, 37, 38, 40, 42, 46, 49, 51]);
const SOFT_KIT_KEYS = new Set([36, 38, 40, 42]);
const STYLES: GrooveStyleId[] = ['hard-rock', 'blues-shuffle', 'country-train', 'soul-rock', 'metronome'];

const makeNote = (
  label: string,
  startBeat: number,
  durationBeats: number,
  overrides: Partial<CourseTabNote> = {},
): CourseTabNote => ({
  id: `${label}-${startBeat}`,
  label,
  string: 1,
  fret: 5,
  startBeat,
  durationBeats,
  bar: Math.floor(startBeat / 4) + 1,
  beatInBar: (startBeat % 4) + 1,
  isAnchor: false,
  ...overrides,
});

test('grooveBeat is deterministic, stays within each beat, and uses only valid existing samples', () => {
  assert.deepEqual(grooveBeat('off', 'G7', 0, false), []);
  for (const style of STYLES) {
    for (const space of [false, true]) {
      for (let beat = 0; beat < 16; beat++) {
        const first = grooveBeat(style, 'Em7 / A7', beat, space);
        const second = grooveBeat(style, 'Em7 / A7', beat, space);
        assert.deepEqual(first, second, `${style} beat ${beat} space=${space} must be deterministic`);
        assert(first.length > 0, `${style} beat ${beat} should emit hits`);
        for (const hit of first) {
          assert(
            hit.at >= beat && hit.at < beat + 1,
            `${style} beat ${beat} hit out of beat bounds: ${hit.at}`,
          );
          assert(hit.level > 0 && hit.level <= 1, `${style} invalid level: ${hit.level}`);
          assert(hit.length > 0, `${style} invalid length: ${hit.length}`);
          if (hit.instrument === 'kit') {
            assert(VALID_KIT_KEYS.has(hit.key), `unexpected kit key ${hit.key}`);
            if (hit.take === 'soft') {
              assert(SOFT_KIT_KEYS.has(hit.key), `kit key ${hit.key} has no soft sample`);
            }
          }
          if (hit.take === 'picked') {
            assert.equal(hit.instrument, 'bass');
          }
          if (hit.instrument === 'clean' && hit.take === 'soft') {
            assert(hit.key <= 64);
          }
        }
      }
    }
  }
});

test('hard-rock and blues-shuffle keep accented kick on 1, strong snare on 2 & 4, and breathing hats', () => {
  for (const style of ['hard-rock', 'blues-shuffle'] as const) {
    const snareKey = style === 'hard-rock' ? 40 : 38;
    const hatLevels = new Set<number>();
    const offHatLevels = new Set<number>();

    for (const space of [false, true]) {
      for (let beat = 0; beat < 16; beat++) {
        const hits = grooveBeat(style, 'A7', beat, space);
        const b = beat % 4;
        if (b === 0) {
          const kick = hits.find((h) => h.channel === 'drums' && h.key === 36 && h.at === beat);
          assert(kick, `${style} space=${space} beat ${beat} missing downbeat kick`);
          assert.equal(kick.take, undefined);
          const maxDrum = Math.max(...hits.filter((h) => h.channel === 'drums').map((h) => h.level));
          assert.equal(kick.level, maxDrum, `${style} kick should lead beat 1`);
        }
        if (b === 1 || b === 3) {
          const snare = hits.find(
            (h) => h.channel === 'drums' && h.key === snareKey && h.at >= beat && h.at < beat + 0.05,
          );
          assert(snare, `${style} space=${space} beat ${beat} missing backbeat snare`);
          assert.equal(snare.take, undefined);
          assert(snare.level >= (space ? 0.58 : 0.72), `${style} weak backbeat: ${snare.level}`);
        }
        if (!space) {
          const downCymbal = hits.find(
            (h) => h.channel === 'drums' && (h.key === 42 || h.key === 51) && h.at === beat,
          );
          if (downCymbal) hatLevels.add(Number(downCymbal.level.toFixed(3)));
          const offHat = hits.find((h) => h.channel === 'drums' && h.key === 42 && h.at > beat);
          if (offHat) {
            offHatLevels.add(Number(offHat.level.toFixed(3)));
            assert.equal(offHat.take, 'soft');
          }
        }
      }
    }
    assert(hatLevels.size >= 4, `${style} downbeat hats/ride should breathe across beats & bars`);
    assert(offHatLevels.size >= 4, `${style} offbeat hats should breathe across beats & bars`);
  }
});

test('occasional soft ghost pickups appear in both call and response without clutter', () => {
  for (const style of ['hard-rock', 'blues-shuffle'] as const) {
    const callGhosts: Hit[] = [];
    const spaceGhosts: Hit[] = [];
    for (let beat = 0; beat < 16; beat++) {
      const findGhosts = (space: boolean) =>
        grooveBeat(style, 'E7', beat, space).filter(
          (h) => h.channel === 'drums' && h.key === 38 && h.take === 'soft' && h.at >= beat + 0.4,
        );
      callGhosts.push(...findGhosts(false));
      spaceGhosts.push(...findGhosts(true));
    }
    assert(callGhosts.length >= 2 && callGhosts.length <= 5, `${style} call ghosts=${callGhosts.length}`);
    assert(spaceGhosts.length >= 2 && spaceGhosts.length <= 5, `${style} space ghosts=${spaceGhosts.length}`);
    assert(callGhosts.every((g) => g.level < 0.36));
    assert(spaceGhosts.every((g) => g.level < 0.25));
    const avg = (arr: Hit[]) => arr.reduce((s, h) => s + h.level, 0) / arr.length;
    assert(avg(spaceGhosts) < avg(callGhosts), `${style} response ghosts must stay softer than call`);
  }
});

test('grooveBeat respects space, chord changes, and musical bass movement', () => {
  for (let beat = 0; beat < 16; beat++) {
    const call = grooveBeat('hard-rock', 'Em7 / A7', beat, false);
    const space = grooveBeat('hard-rock', 'Em7 / A7', beat, true);
    assert(!space.some((h) => h.key === 49), 'no crash cymbal in response space');
    assert(!space.some((h) => h.channel === 'bass' && h.at > beat), 'no extra offbeat bass pickups in space');
    if (beat % 4 === 3) {
      assert(!space.some((h) => h.channel === 'rhythm'), 'no chop on beat 4 in space');
    }
    const callBass = call.find((h) => h.channel === 'bass' && h.at === beat)!;
    const spaceBass = space.find((h) => h.channel === 'bass' && h.at === beat)!;
    assert(spaceBass.level < callBass.level);
  }
  assert.equal(grooveBeat('hard-rock', 'Em7 / A7', 2, false).find((h) => h.channel === 'bass')?.key, 33);

  const shuffleCallChop = grooveBeat('blues-shuffle', 'Em7 / A7', 3, false).find(
    (h) => h.channel === 'rhythm',
  );
  assert(shuffleCallChop && Math.abs(shuffleCallChop.at - (3 + 2 / 3)) < 1e-8);

  const minorBass = [0, 1, 2, 3].map(
    (b) => grooveBeat('blues-shuffle', 'Em7', b, false).find((h) => h.channel === 'bass' && h.at === b)!.key,
  );
  const domBass = [0, 1, 2, 3].map(
    (b) => grooveBeat('blues-shuffle', 'E7', b, false).find((h) => h.channel === 'bass' && h.at === b)!.key,
  );
  assert.equal(minorBass[0], 28);
  assert.equal(minorBass[1] - minorBass[0], 3, 'minor blues shuffle walks through minor 3rd');
  assert.equal(domBass[1] - domBass[0], 4, 'dominant blues shuffle walks through major 3rd');
  assert.equal(minorBass[2] - minorBass[0], 7);
  assert.notEqual(minorBass[3], domBass[3]);
});

test('leadLine keeps exact attacks, adds natural phrasing holds and dynamics, and preserves API', () => {
  const notes: CourseTabNote[] = [
    makeNote('E4', 0, 0.5, { isAnchor: true }),
    makeNote('G4', 0.5, 0.25),
    makeNote('G4', 0.75, 0.25),
    makeNote('A4', 1, 0.5),
    makeNote('B4', 1.5, 0.5, { tech: 'hammer' }),
    makeNote('A4', 2, 0.5, { tech: 'pull' }),
    makeNote('G4', 2.5, 0.5, { tech: 'slide' }),
    makeNote('E4', 3, 1, { tech: 'vibrato' }),
  ];

  assert.deepEqual(leadLine([], 0, 4, 'drive'), []);
  const single = leadLine([makeNote('E4', 2, 2)], 0, 4, 'clean');
  assert.equal(single.length, 1);
  assert.equal(single[0].at, 2);
  assert(single[0].length > 1.9 && single[0].length <= 2);

  const first = leadLine(notes, 0, 4, 'clean');
  const second = leadLine(notes, 0, 4, 'clean');
  assert.deepEqual(first, second);

  notes.forEach((n, i) => {
    assert.equal(first[i].at, n.startBeat, 'must preserve exact note attack');
    assert.equal(first[i].key, noteLabelToMidi(n.label));
    assert.equal(first[i].tech, n.tech);
    assert(first[i].level > 0 && first[i].level <= 1);
    assert(first[i].length > 0 && first[i].length <= Math.min(n.durationBeats, 4 - n.startBeat));
  });

  // Legato-connected note holds fuller than repeated re-picked note.
  const repeatedHoldRatio = first[1].length / notes[1].durationBeats;
  const legatoHoldRatio = first[3].length / notes[3].durationBeats;
  const endingHoldRatio = first[7].length / notes[7].durationBeats;
  assert(legatoHoldRatio > repeatedHoldRatio, 'legato lead-in should hold fuller than repeated pitch');
  assert(endingHoldRatio >= 0.97, `phrase ending should ring naturally: ${endingHoldRatio}`);

  // Anchor prominence, soft pull-off, slide approach interval, and non-mechanical dynamics.
  assert(first[0].level > first[1].level, 'anchor beat should lead offbeat');
  const techPair = leadLine(
    [makeNote('B4', 1, 0.5, { tech: 'hammer' }), makeNote('A4', 2, 0.5, { tech: 'pull' })],
    0,
    4,
    'clean',
  );
  assert(
    techPair[1].level < techPair[0].level,
    'pull-off should sit softer than hammer-on on same beat weight',
  );
  assert.equal(first[6].approach, noteLabelToMidi('A4')! - noteLabelToMidi('G4')!);
  assert.equal(first[1].take, undefined, 'G4 (67) exceeds clean soft sample ceiling (64)');
  assert.notEqual(first[1].level, first[2].level, 'repeated offbeats should not have identical velocity');
  const softClean = leadLine([makeNote('E4', 0.5, 0.5)], 0, 4, 'clean');
  assert.equal(softClean[0].take, 'soft', 'offbeat E4 (64) uses existing clean soft take');

  // Verify phrase-end clamping when a note extends past window end.
  const clipped = leadLine([makeNote('E4', 3.5, 2)], 0, 4, 'drive');
  assert(clipped[0].length <= 0.5);

  // Handoff and initialMix API preserved.
  assert.equal(handoff(4).length, 2);
  assert.equal(handoff(4, true).length, 4);
  assert.equal(initialMix('hard-rock').tone, 'drive');
  assert.equal(initialMix('country-train').tone, 'clean');
});
