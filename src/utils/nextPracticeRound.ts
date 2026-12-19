export interface PracticeRound {
  first: number;
  last: number;
  step?: 'echo' | 'cue' | 'join' | 'recall';
}

export interface PracticeReview {
  kind: string;
  hits: number;
  total: number;
  missedBar: number;
  extra: number;
}

export interface NextPracticeRoundResult {
  pass: boolean;
  complete: boolean;
  next: number;
  guided: boolean;
  returnTo?: number;
}

function isPassingReview(review: PracticeReview): boolean {
  if (review.extra !== 0) return false;
  if (review.kind === 'clear') return true;
  if (review.kind !== 'timing' && review.kind !== 'missing') return false;
  return (
    review.total >= 5 &&
    review.hits >= review.total - 1 &&
    review.hits * 5 >= review.total * 4
  );
}

function findRepairEcho(
  rounds: readonly PracticeRound[],
  round: number,
  missedBar: number,
): number {
  const current = rounds[round];
  if (missedBar < current.first || missedBar > current.last) return -1;
  let best = -1;
  let bestSpan = current.last - current.first;
  for (let i = 0; i < round; i++) {
    const candidate = rounds[i];
    if (
      candidate.step === 'echo' &&
      candidate.first <= missedBar &&
      missedBar <= candidate.last
    ) {
      const span = candidate.last - candidate.first;
      if (span < bestSpan) {
        best = i;
        bestSpan = span;
      }
    }
  }
  return best;
}

export function nextPracticeRound(
  rounds: readonly PracticeRound[],
  round: number,
  guided: boolean,
  returnTo: number | undefined,
  review: PracticeReview,
): NextPracticeRoundResult {
  const step = rounds[round].step;
  const hasGuidedOverride = step === 'cue' || step === 'recall';
  const pass = isPassingReview(review);

  if (pass) {
    if (hasGuidedOverride && guided) {
      return returnTo !== undefined
        ? { pass: true, complete: false, next: round, guided: false, returnTo }
        : { pass: true, complete: false, next: round, guided: false };
    }
    if (returnTo !== undefined) {
      return { pass: true, complete: false, next: returnTo, guided: false };
    }
    const complete = step === 'recall' && round === rounds.length - 1;
    const next = complete ? round : Math.min(round + 1, rounds.length - 1);
    return { pass: true, complete, next, guided: false };
  }

  if (returnTo !== undefined) {
    return { pass: false, complete: false, next: round, guided: false, returnTo };
  }

  if ((step === 'join' || step === 'recall') && review.kind !== 'quiet') {
    const repair = findRepairEcho(rounds, round, review.missedBar);
    if (repair !== -1) {
      return { pass: false, complete: false, next: repair, guided: false, returnTo: round };
    }
  }

  return {
    pass: false,
    complete: false,
    next: round,
    guided: hasGuidedOverride,
  };
}
