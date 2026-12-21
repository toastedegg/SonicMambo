import { drumBeat, drumPhrase } from '../../src/audio/drummer.ts';

// A compact E minor 7 shuffle for the two blues studies. Stab the upper
// strings after the backbeat and let the bass answer in the gaps.
export function bluesBand(sections) {
  const hits = [];
  for (const [bar, { part, partId }] of sections.entries()) {
    if (part.totalBars !== 1 || part.barChords[0] !== 'Em7') throw Error('Revoice blues part ' + partId);
    const answer = partId.endsWith('-1');
    const scale = partId === 'e-blues-climb';
    const offset = bar * 4;
    const drums = drumPhrase(part.notes, 0, 4, {
      feel: 'shuffle',
      energy: scale ? 63 : 73,
      fill: 'none',
      kick: answer ? 'X.....x.X.......' : 'X.......X.x.....',
    });
    for (let beat = 0; beat < 4; beat++)
      for (const stroke of drumBeat('blues-shuffle', beat, false, drums))
        hits.push({ ...stroke, at: stroke.at + offset });
    const line = answer ? [28, 31, 35, 28] : scale ? [28, 35, 40, 35] : [28, 31, 35, 38];
    for (const [i, key] of line.entries()) {
      hits.push({
        channel: 'bass',
        key,
        at: offset + i + [0, 0.008, 0.003, 0.007][i],
        length: [0.91, 0.77, 0.87, 0.84][i],
        level: [0.86, 0.69, 0.81, 0.72][i],
        touch: ['f_rr1', 'mp_rr1', 'mf_rr2', 'mf_rr3'][i],
      });
    }
    const comp = answer ? [0, 2 / 3, 2 + 2 / 3] : [0, 1 + 2 / 3, 3 + 2 / 3];
    for (const at of comp) {
      const open = at === 0;
      const chord = open ? [52, 55, 62] : [62, 55];
      chord.forEach((key, i) =>
        hits.push({
          channel: 'rhythm',
          key,
          at: offset + at + 0.011 * i,
          length: open ? (answer ? 0.48 : 1.28) : 0.19,
          level: open ? 0.43 - 0.055 * i : 0.34,
          touch: open ? 'soft' : 'short',
        }),
      );
    }
  }
  return hits;
}
