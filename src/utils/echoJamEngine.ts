import { AUDIO, SCORING } from '../config/staff.ts';
import { frequencyToMidi, noteLabelToMidi } from './noteFromFrequency.ts';

interface HuntPitchInput {
  targetLabel: string;
  detectedHz: number | null;
  confidence: number;
  tuningOffsetCents?: number;
}

// Free-time pitch finding uses the same tuning correction as timed answers.
export function evaluateHuntPitch({
  targetLabel, detectedHz, confidence, tuningOffsetCents = 0,
}: HuntPitchInput) {
  const target = noteLabelToMidi(targetLabel);
  if (target == null || !detectedHz || detectedHz < 0 || !Number.isFinite(detectedHz)
      || confidence < AUDIO.minConfidence) {
    return { zone: 'silent', direction: 'none', isOctaveOff: false } as const;
  }

  const cents = 100 * (frequencyToMidi(detectedHz) - target) - tuningOffsetCents;
  return {
    zone: Math.abs(cents) <= SCORING.matchCentsTolerance ? 'locked' : 'searching',
    direction: cents > 0 ? 'down' : 'up',
    isOctaveOff: Math.abs(Math.abs(cents) - 1200) <= 55,
  } as const;
}
