import { noteLabelToMidi } from '../../src/utils/noteFromFrequency.ts';

// Research preset for straight, four-beat rock. Follow the written chord
// changes and the drummer's actual foot, including syncopation and short rests.
export function rockBand({ bpm, beats, hits }, barChords) {
  if (barChords.length * 4 !== beats) throw Error('Expected one chord entry per 4/4 bar.');
  const accents = new Map();
  const bass = [];
  const rhythm = [];
  for (const hit of hits) {
    if (hit.key === 36 && hit.take !== 'soft') accents.set(hit.at, hit.level);
  }
  for (const [bar, chord] of barChords.entries()) {
    // A change of harmony still needs an attack when the kick rests.
    const at = 4 * bar;
    if (!accents.has(at)) accents.set(at, 0.82);
    if (chord.includes(' / ') && !accents.has(at + 2)) accents.set(at + 2, 0.8);
  }

  const strokes = [...accents.keys()].sort((a, b) => a - b);
  const secondsToBeats = bpm / 60;
  const strums = [];
  for (const [i, at] of strokes.entries()) {
    const position = at % 4;
    const [first, second] = barChords[Math.floor(at / 4)].split(' / ');
    const symbol = position >= 2 && second ? second : first;
    const match = /^([A-G]#?)(?:5|m|7|maj7|m7)?$/.exec(symbol);
    if (!match) throw Error('The rock preset needs a supported chord at beat ' + (at + 1) + '.');
    const pitch = noteLabelToMidi(match[1] + '1');
    const root = pitch < 28 ? pitch + 12 : pitch;
    const gap = (strokes[i + 1] ?? beats) - at;
    const level = accents.get(at);
    const change = position === 0 || (!!second && position === 2);
    const pickup = !change && position >= 3 && gap <= 0.55;

    // The bass player shortens pickups and lets the tonic breathe on long gaps.
    bass.push({
      channel: 'bass',
      instrument: 'bass',
      key: pickup ? root + 7 : root,
      take: pickup ? undefined : 'picked',
      at,
      length: Math.min(1.75, gap * (pickup ? 0.58 : 0.92)),
      level: Math.min(1, 0.34 + level * 0.63),
    });

    // Let the chord sustain through kick doubles. Answer on the offbeat
    // before three, then give the drummer the last beat of the phrase.
    const down = change || position === 2;
    if (down || (position > 1.45 && position < 1.6 && at < beats - 1)) {
      strums.push({ at, down, level, root });
    }
  }

  for (const [i, { at, down, level, root }] of strums.entries()) {
    const space = (strums[i + 1]?.at ?? beats) - at;
    const intervals = down ? [12, 19, 24] : [19, 12];
    const spread = (down ? 0.009 : 0.006) * secondsToBeats;
    const ring = Math.min(space * (down ? 0.94 : 0.54), down ? 2.2 : 0.34);
    for (const [string, interval] of intervals.entries()) {
      rhythm.push({
        channel: 'rhythm',
        instrument: 'drive',
        key: root + interval,
        at: at + string * spread,
        length: ring - string * spread,
        level: (down ? [0.79, 0.61, 0.43] : [0.39, 0.55])[string] * level,
      });
    }
  }
  return { bass, rhythm };
}

// Alternate a held bass note with a tighter bar. Let the last pickup
// approach the next root from above instead of always repeating a fifth.
function bassPerformance(bass, beats) {
  const played = bass.filter((hit, i) => {
    const beat = hit.at % 4;
    const firstBar = Math.floor(hit.at / 4) % 2 === 0;
    const quickDouble = beat > 0 && beat < 1 && bass[i + 1]?.at - hit.at < 1.05;
    return !(firstBar && quickDouble);
  });
  return played.map((hit, i) => {
    const next = played[i + 1];
    const gap = (next?.at ?? beats) - hit.at;
    const pickup = hit.at % 4 >= 3 && gap < 0.58;
    const offbeat = hit.at % 1 > 0.1;
    return {
      ...hit,
      at: hit.at + (offbeat ? 0.009 : 0),
      key: pickup && next ? next.key + 2 : hit.key,
      take: offbeat && i % 2 === 0 ? undefined : hit.take,
      length: Math.min(1.98, gap * (pickup ? 0.65 : offbeat ? 0.76 : 0.957)),
      level: Math.min(0.99, hit.level * (offbeat ? 0.92 : 1.02)),
    };
  });
}

// A short two-string response to a syncopated kick in the second bar.
// Keep the first chord open to establish the harmony.
export function studioParts({ bass, rhythm }, { hits, beats }) {
  const guitar = rhythm.map((hit) => ({ ...hit }));
  for (const root of rhythm.filter((hit) => hit.at > 0 && hit.at % 8 === 4)) {
    const kick = hits.find((hit) => hit.key === 36 && hit.at > root.at + 0.45 && hit.at < root.at + 0.9);
    if (!kick) continue;
    for (const string of guitar) {
      if (string.at >= root.at && string.at < root.at + 0.1) {
        string.length = kick.at - string.at - 0.048;
      }
    }
    guitar.push(
      { ...root, at: kick.at + 0.004, length: 0.215, level: 0.53 },
      { ...root, at: kick.at + 0.017, length: 0.19, level: 0.38, key: root.key + 7 },
    );
  }
  const strokes = guitar
    .sort((a, b) => a.at - b.at)
    .map((hit) => ({
      ...hit,
      touch: hit.length < 0.4 ? 'short' : hit.at % 4 >= 1.9 ? 'soft' : 'hard',
    }));
  return { bass: bassPerformance(bass, beats), rhythm: strokes };
}
