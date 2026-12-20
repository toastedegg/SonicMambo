import type { PitchFrame } from '../dsp/types.ts';

// Check raw pitch so the detector's held pitch cannot turn silence into a pass.
// Require a short stable pluck within the standard guitar range, allowing tuning drift.
const MIN_HZ = 80;
const MAX_HZ = 1360;
const MIN_CONFIDENCE = 0.65;
const REQUIRED_HOLD_MS = 70;
const MIN_FRAMES = 3;
const MAX_GAP_MS = 40;
const MAX_SPREAD_OCTAVES = 55 / 1200;

export class GuitarCheck {
  private passed = false;
  private frameCount = 0;
  private streakStartMs = 0;
  private lastTimeMs = 0;
  private minLogHz = 0;
  private maxLogHz = 0;

  push(frame: PitchFrame, rmsThreshold: number): boolean {
    if (this.passed) {
      return true;
    }

    if (!isValidFrame(frame, rmsThreshold)) {
      this.clearStreak();
      return false;
    }

    const logHz = Math.log2(frame.rawHz as number);

    if (this.frameCount === 0) {
      this.startStreak(frame.timeMs, logHz);
      return false;
    }

    const dtMs = frame.timeMs - this.lastTimeMs;
    if (dtMs <= 0 || dtMs > MAX_GAP_MS) {
      this.startStreak(frame.timeMs, logHz);
      return false;
    }

    const nextMinLogHz = logHz < this.minLogHz ? logHz : this.minLogHz;
    const nextMaxLogHz = logHz > this.maxLogHz ? logHz : this.maxLogHz;
    const spreadOctaves = nextMaxLogHz - nextMinLogHz;

    if (spreadOctaves > MAX_SPREAD_OCTAVES) {
      this.startStreak(frame.timeMs, logHz);
      return false;
    }

    this.frameCount += 1;
    this.lastTimeMs = frame.timeMs;
    this.minLogHz = nextMinLogHz;
    this.maxLogHz = nextMaxLogHz;

    if (this.frameCount >= MIN_FRAMES && frame.timeMs - this.streakStartMs >= REQUIRED_HOLD_MS) {
      this.passed = true;
      return true;
    }

    return false;
  }

  reset(): void {
    this.passed = false;
    this.clearStreak();
  }

  private startStreak(timeMs: number, logHz: number): void {
    this.frameCount = 1;
    this.streakStartMs = timeMs;
    this.lastTimeMs = timeMs;
    this.minLogHz = logHz;
    this.maxLogHz = logHz;
  }

  private clearStreak(): void {
    this.frameCount = 0;
    this.streakStartMs = 0;
    this.lastTimeMs = 0;
    this.minLogHz = 0;
    this.maxLogHz = 0;
  }
}

function isValidFrame(frame: PitchFrame, rmsThreshold: number): boolean {
  if (!Number.isFinite(frame.timeMs)) {
    return false;
  }
  if (!Number.isFinite(rmsThreshold) || rmsThreshold < 0) {
    return false;
  }
  if (!Number.isFinite(frame.rms) || frame.rms <= 0 || frame.rms < rmsThreshold) {
    return false;
  }
  if (!Number.isFinite(frame.confidence) || frame.confidence < MIN_CONFIDENCE || frame.confidence > 1) {
    return false;
  }
  const hz = frame.rawHz;
  if (hz === null || !Number.isFinite(hz) || hz < MIN_HZ || hz > MAX_HZ) {
    return false;
  }
  return true;
}
