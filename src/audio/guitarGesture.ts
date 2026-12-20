const TARGET_NOTES = [40, 43, 47] as const; // E2, G2, B2
const NOTE_TOLERANCE = 0.45; // semitones
const STABLE_MS = 70;
const TIMEOUT_MS = 3000;
const MAX_DROPOUT_MS = 80;
const RELEASE_MS = 80;

function matchesNote(midi: number, target: number): boolean {
  return Math.abs(midi - target) <= NOTE_TOLERANCE;
}

export class GuitarGesture {
  private step = 0;
  private sequenceStartMs: number | null = null;
  private noteStartMs: number | null = null;
  private lastMatchMs: number | null = null;
  private lastTimeMs: number | null = null;
  private awaitingRelease = false;
  private releaseStartMs: number | null = null;

  reset(): void {
    this.clearSequence();
    this.lastTimeMs = null;
    this.awaitingRelease = false;
    this.releaseStartMs = null;
  }

  push(midi: number | null, timeMs: number): boolean {
    if (!Number.isFinite(timeMs)) {
      this.reset();
      return false;
    }

    if (this.lastTimeMs !== null && timeMs < this.lastTimeMs) {
      this.reset();
      return false;
    }
    this.lastTimeMs = timeMs;

    if (this.awaitingRelease) {
      return this.handleRelease(midi, timeMs);
    }

    if (this.sequenceStartMs !== null && timeMs - this.sequenceStartMs > TIMEOUT_MS) {
      this.clearSequence();
    }

    if (midi === null) {
      this.handleDropout(timeMs);
      return false;
    }

    if (!Number.isFinite(midi)) {
      this.clearSequence();
      return false;
    }

    const target = TARGET_NOTES[this.step];
    if (matchesNote(midi, target)) {
      return this.handleTargetNote(timeMs);
    }

    // Allow the immediately previous note to keep ringing while waiting for the next note.
    if (this.step > 0 && matchesNote(midi, TARGET_NOTES[this.step - 1])) {
      this.clearNoteHold();
      return false;
    }

    this.clearSequence();
    return false;
  }

  private handleRelease(midi: number | null, timeMs: number): boolean {
    if (midi === null) {
      if (this.releaseStartMs === null) {
        this.releaseStartMs = timeMs;
      }
      if (timeMs - this.releaseStartMs >= RELEASE_MS) {
        this.awaitingRelease = false;
        this.releaseStartMs = null;
      }
      return false;
    }

    if (this.releaseStartMs !== null && timeMs - this.releaseStartMs >= RELEASE_MS) {
      this.awaitingRelease = false;
      this.releaseStartMs = null;
      return this.push(midi, timeMs);
    }

    this.releaseStartMs = null;
    return false;
  }

  private handleDropout(timeMs: number): void {
    if (this.lastMatchMs !== null && timeMs - this.lastMatchMs > MAX_DROPOUT_MS) {
      this.clearNoteHold();
      if (this.step === 0) {
        this.sequenceStartMs = null;
      }
    }
  }

  private handleTargetNote(timeMs: number): boolean {
    if (
      this.noteStartMs === null ||
      (this.lastMatchMs !== null && timeMs - this.lastMatchMs > MAX_DROPOUT_MS)
    ) {
      this.noteStartMs = timeMs;
      if (this.step === 0) {
        this.sequenceStartMs = timeMs;
      }
    }

    this.lastMatchMs = timeMs;

    if (timeMs - this.noteStartMs < STABLE_MS) {
      return false;
    }

    if (this.step === TARGET_NOTES.length - 1) {
      this.clearSequence();
      this.awaitingRelease = true;
      this.releaseStartMs = null;
      return true;
    }

    this.step += 1;
    this.clearNoteHold();
    return false;
  }

  private clearNoteHold(): void {
    this.noteStartMs = null;
    this.lastMatchMs = null;
  }

  private clearSequence(): void {
    this.step = 0;
    this.sequenceStartMs = null;
    this.clearNoteHold();
  }
}
