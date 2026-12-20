type Phrase = { first: number; last: number; count: number };

const MIN_PHRASE_NOTES = 4;

function mergeSparse(phrases: Phrase[]): Phrase[] {
  while (phrases.length > 1) {
    const index = phrases.findIndex((p) => p.count < MIN_PHRASE_NOTES);
    if (index === -1) break;

    const left = phrases[index - 1];
    const right = phrases[index + 1];

    let mergeLeft: boolean;
    if (!right) {
      mergeLeft = true;
    } else if (!left) {
      mergeLeft = false;
    } else if (right.count < MIN_PHRASE_NOTES && left.count >= MIN_PHRASE_NOTES) {
      mergeLeft = false;
    } else if (left.count < MIN_PHRASE_NOTES && right.count >= MIN_PHRASE_NOTES) {
      mergeLeft = true;
    } else {
      mergeLeft = left.count <= right.count;
    }

    const start = mergeLeft ? index - 1 : index;
    const merged: Phrase = {
      first: phrases[start].first,
      last: phrases[start + 1].last,
      count: phrases[start].count + phrases[start + 1].count,
    };
    phrases.splice(start, 2, merged);
  }
  return phrases;
}

export function planStages(
  notes: readonly { bar: number }[],
  first: number,
  last: number,
  sections: readonly { first: number; last: number }[] = [],
): { first: number; last: number; step: 'echo' | 'cue' | 'join' | 'recall'; stage: number; stages: number }[] {
  if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || first > last) {
    return [];
  }

  const counts = new Map<number, number>();
  let totalNotes = 0;
  for (const note of notes) {
    if (Number.isInteger(note.bar) && note.bar >= first && note.bar <= last) {
      counts.set(note.bar, (counts.get(note.bar) ?? 0) + 1);
      totalNotes += 1;
    }
  }
  if (totalNotes === 0) return [];

  const boundaries = new Set<number>();
  for (const section of sections) {
    if (section.last < section.first || section.last < first || section.first > last) continue;
    if (section.first > first) boundaries.add(section.first);
    if (section.last + 1 <= last) boundaries.add(section.last + 1);
  }
  const starts = [first, ...[...boundaries].sort((a, b) => a - b)];

  const phrases: Phrase[] = [];
  for (let i = 0; i < starts.length; i += 1) {
    const segFirst = starts[i];
    const segLast = i + 1 < starts.length ? starts[i + 1] - 1 : last;
    const segment: Phrase[] = [];
    for (let bar = segFirst; bar <= segLast; bar += 1) {
      segment.push({ first: bar, last: bar, count: counts.get(bar) ?? 0 });
    }
    phrases.push(...mergeSparse(segment));
  }
  mergeSparse(phrases);

  const single = phrases.length === 1;
  const stages = single ? 1 : phrases.length + 1;
  const plan: { first: number; last: number; step: 'echo' | 'cue' | 'join' | 'recall'; stage: number; stages: number }[] = [];

  for (let i = 0; i < phrases.length; i += 1) {
    const phrase = phrases[i];
    const stage = i + 1;
    plan.push({ first: phrase.first, last: phrase.last, step: 'echo', stage, stages });
    plan.push({ first: phrase.first, last: phrase.last, step: 'cue', stage, stages });
  }

  if (!single) {
    plan.push({ first, last, step: 'join', stage: stages, stages });
  }
  plan.push({ first, last, step: 'recall', stage: stages, stages });

  return plan;
}
