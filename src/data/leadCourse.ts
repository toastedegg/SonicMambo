import type { GuitarCourse } from './guitarCourses';
import { linkPhrases } from './linkPhrases';
import { standardBook } from './songPath';
import leadXml from './lead.musicxml?raw';
import { openGuitarScore } from '../importers/guitarScore';
import { planStages } from '../utils/planStages';
import { readCourseProgress } from '../utils/courseProgress';

const solo = openGuitarScore(leadXml);
export const lead = solo.names.map((name, i): GuitarCourse => {
  const song = solo.read(i);
  const island = standardBook.islands.find((section) => section.parts.includes(i));
  return {
    ...song,
    title: name,
    id: 'lead-' + i,
    order: i + 2,
    keySignature: island?.scale ?? song.keySignature,
    drums: island?.drums,
    defaultGroove: 'hard-rock',
  };
});

// These are contiguous in the recording. The earlier pickup is a separate study.
export const soloCourse = {
  ...linkPhrases([lead[0], lead[2]], 'lead-pair', '狗尿馆 · Lead guitar'),
  order: 1,
};
export const titles = [soloCourse, ...lead];
const plan = planStages(soloCourse.notes, 1, soloCourse.totalBars, soloCourse.sections);
const details = [
  { name: 'High run', clip: 3, hint: 'Let the six quick notes fall into one long, singing note.' },
  { name: 'Lower answer', clip: 4, hint: 'Move down the neck. Let the last note ring into the next beat.' },
  {
    name: 'Put it together',
    clip: 5,
    hint: 'Carry the pulse across the shift. Play both lines back, then try once from memory.',
  },
];
export const stages = plan.flatMap((p, round) =>
  p.step === 'echo' || p.step === 'join'
    ? [{ ...p, ...details[p.stage - 1], round, id: soloCourse.id + '-stage-' + p.stage }]
    : [],
);

export function stageProgress() {
  const { courses } = readCourseProgress();
  const cleared = stages.map(({ id }) => !!courses[id]?.completed);
  const next = cleared.findIndex((complete) => !complete);
  return { cleared, next: next === -1 ? 0 : next, finished: next === -1 };
}
