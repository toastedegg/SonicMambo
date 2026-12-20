export function lessonIslands<T extends { id: string; lesson: 'notes' | 'groove' | 'finale' }>(
  stages: readonly T[],
  done: (step: T) => boolean,
): {
  lesson: T['lesson'];
  steps: T[];
  entry: T;
  complete: boolean;
  completedSteps: number;
}[] {
  const groups: T[][] = [];
  for (const step of stages) {
    const last = groups[groups.length - 1];
    if (last && last[0].lesson === step.lesson) {
      last.push(step);
    } else {
      groups.push([step]);
    }
  }
  return groups.map((steps) => {
    let completedSteps = 0;
    let firstUnfinished: T | undefined;
    for (const step of steps) {
      if (done(step)) completedSteps += 1;
      else if (firstUnfinished === undefined) firstUnfinished = step;
    }
    return {
      lesson: steps[0].lesson,
      steps,
      entry: firstUnfinished ?? steps[0],
      complete: completedSteps === steps.length,
      completedSteps,
    };
  });
}
