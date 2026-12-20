import type { Hit } from './arrangement.ts';
import type { GrooveStyleId } from './backingTrackEngine.ts';
import type { DrumDirection } from '../importers/songBook.ts';

export interface DrumPhrase {
  beats: number;
  attacks: ReadonlySet<number>;
  direction?: DrumDirection;
}

// Use the score's attacks as suggestions for kick placement. Never move a
// target note or alter the clock used to judge the player's downbeat.
export function drumPhrase(
  notes: readonly { startBeat: number }[],
  offset: number,
  beats: number,
  direction?: DrumDirection,
): DrumPhrase {
  const attacks = new Set<number>();
  for (const note of notes) {
    const pos = (note.startBeat - offset) * 4;
    if (Math.abs(pos - Math.round(pos)) < 0.12) attacks.add(Math.round(pos));
  }
  return { beats, attacks, direction };
}

const patterns = {
  driving: { kick: 'X.....x.X.x.....', snare: '....X.......X...' },
  'half-time': { kick: 'X..x..x....x..x.', snare: '........X.......' },
  shuffle: { kick: 'X.......X.x.....', snare: '....X.......X...' },
  straight: { kick: 'X.......X.......', snare: '....X.......X...' },
  train: { kick: 'X.......X.......', snare: '....X.g.....X.g.' },
  soul: { kick: 'X..x....X.......', snare: '....X......gX...' },
};
// Median eighth-note velocities from 173 rock beats (tools/drums/measure.py).
// The measured hat offsets are relative to the kick on one, rounded to
// thousandths of a beat. Keep the downbeat itself pinned to the count-in.
const hatVelocity = [91, 71, 121, 66, 90, 71, 112, 71];
const hatDelay = [0, 0.002, 0.006, 0.008, 0.004, 0.008, 0.004, 0.006];

const defaults = {
  'hard-rock': 'driving',
  'soul-rock': 'soul',
  'country-train': 'train',
  'blues-shuffle': 'shuffle',
} as const;

// A sixteenth grid is optional. Supplying one lane overrides only that
// instrument, leaving the other players free to follow the phrase.
export function drumBeat(style: GrooveStyleId, beat: number, space: boolean, phrase?: DrumPhrase): Hit[] {
  if (style === 'off') return [];
  const bar = Math.floor(beat / 4);
  const b = beat % 4;
  const hits: Hit[] = [];
  function hit(key: number, level: number, offset = 0, length = 1, soft = false) {
    hits.push({
      channel: 'drums',
      instrument: 'kit',
      key,
      level: Math.min(1, level),
      at: beat + offset,
      length,
      take: soft ? 'soft' : undefined,
    });
  }
  if (style === 'metronome') {
    hit(b === 0 ? 37 : 42, b === 0 ? 0.58 : 0.52);
    return hits;
  }

  const part = phrase?.direction ?? {};
  const feel = part.feel ?? defaults[style];
  const pattern = patterns[feel];
  const shuffle = feel === 'shuffle';
  const driving = feel === 'driving';
  const energy = part.energy ?? (driving ? 86 : 72);
  const strength = 0.5 + energy * 0.005;
  const ending = phrase && beat === phrase.beats - 1;
  const fill =
    ending && !part.snare ? (part.fill ?? (phrase.beats >= 8 && driving ? 'toms' : 'none')) : 'none';
  const accent = beat === 0 && energy >= 80 && (!space || !!phrase);
  // A modest pocket behind the kick. Shuffle maps the eighth to the last triplet.
  const positions = shuffle ? [0, 1 / 3, 2 / 3, 5 / 6] : [0, 0.25, 0.5, 0.75];
  for (let step = 0; step < 4; step++) {
    const slot = b * 4 + step;
    const time = positions[step];
    const attack = phrase?.attacks.has(beat * 4 + step);
    let kick = (part.kick ?? pattern.kick)[slot];
    if (!part.kick && driving && phrase && step === 2) {
      // Catch syncopations and leave the tail open under the fill.
      if (b === 0 && attack) kick = 'x';
      if (b === 2 && !attack && bar % 2 === 0) kick = '.';
      if (b === 3 && !ending && bar % 2 === 0) kick = 'x';
    }
    if (kick !== '.') {
      const level = kick === 'X' ? (b === 0 ? 1 : 0.94) : kick === 'g' ? 0.36 : attack ? 0.88 : 0.77;
      const push = step === 2 ? [0.012, 0, 0.01, 0][b] : 0;
      hit(36, level * strength, time + push, 1, kick === 'g');
    }

    const snare = (part.snare ?? pattern.snare)[slot];
    const offset = time + (shuffle ? 0.015 : [0.008, 0.011, 0.009, 0.013][b]);
    if (snare !== '.') {
      const level = snare === 'X' ? (b === 3 ? 1 : 0.96) : snare === 'g' ? 0.25 : 0.75;
      hit(driving ? 40 : 38, strength * level, offset, 1, snare === 'g');
    }
    // One soft snare pickup in the gaps, never underneath a new attack.
    if (driving && phrase && !part.snare && !attack && b === 2 && step === 3 && energy > 75 && bar % 2 === 0)
      hit(40, 0.23 * strength, time + 0.009, 0.25, true);
    if (fill !== 'none' && step > 0) {
      if (fill === 'toms') hit([0, 40, 45, 41][step], [0, 0.54, 0.84, 0.99][step] * strength, time);
      else hit(38, [0, 0.42, 0.64, 0.88][step] * strength, time);
    } else if (!part.snare && !ending && b === 3 && bar % 2 === 1 && step === 2 && snare === '.') {
      hit(38, space ? 0.19 : 0.27, offset, 0.5, true);
    }

    // A drummer needs both hands for the fill. Explicit cymbal lanes win.
    if (part.hats) {
      const stroke = part.hats[slot];
      if (stroke !== '.')
        hit(42, strength * (stroke === 'X' ? 0.88 : stroke === 'x' ? 0.54 : 0.27), time, 0.4, stroke === 'g');
    } else if (step === 0 || (step === 2 && fill === 'none')) {
      const index = slot / 2;
      const open = step === 2 && ((b === 3 && !ending) || (driving && b === 1 && energy >= 85));
      const ride =
        (shuffle && b === 0 && step === 0) ||
        (driving && bar % 4 === 2 && step === 0) ||
        (driving && energy >= 95 && bar % 2 === 1);
      const crash = accent && step === 0;
      const key = crash ? 49 : ride ? 51 : open ? 46 : 42;
      const ratio = hatVelocity[index] / 127;
      const level = ratio * (step === 0 ? 0.89 : open ? 1.12 : 0.84) + [0, 0.028, -0.04, 0.016][bar % 4];
      hit(
        key,
        strength * (crash ? 0.94 : level),
        time + (phrase ? hatDelay[index] : 0),
        1 - time,
        key === 42 && step === 2,
      );
    }
  }
  return hits;
}
