const WINDOW_SECONDS = 0.04;
const DISPLAY_SECONDS = 0.016;
const SILENCE_FLOOR = 1e-6;
const HYSTERESIS_RATIO = 0.05;

export class GuitarTrace {
  private ring = new Float32Array(0);
  private capacity = 0;
  private displaySamples = 0;
  private writeIndex = 0;
  private filled = 0;
  private sampleRate = 0;

  push(samples: Float32Array, sampleRate: number): void {
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) {
      return;
    }

    if (sampleRate !== this.sampleRate) {
      this.sampleRate = sampleRate;
      this.capacity = Math.max(1, Math.round(sampleRate * WINDOW_SECONDS));
      this.displaySamples = Math.max(1, Math.min(this.capacity, Math.round(sampleRate * DISPLAY_SECONDS)));
      this.ring = new Float32Array(this.capacity);
      this.writeIndex = 0;
      this.filled = 0;
    }

    const count = samples.length;
    if (count === 0) {
      return;
    }

    const ring = this.ring;
    const capacity = this.capacity;

    if (count >= capacity) {
      const start = count - capacity;
      for (let i = 0; i < capacity; i += 1) {
        const value = samples[start + i];
        ring[i] = Number.isFinite(value) ? value : 0;
      }
      this.writeIndex = 0;
      this.filled = capacity;
      return;
    }

    let writeIndex = this.writeIndex;
    for (let i = 0; i < count; i += 1) {
      const value = samples[i];
      ring[writeIndex] = Number.isFinite(value) ? value : 0;
      writeIndex += 1;
      if (writeIndex === capacity) {
        writeIndex = 0;
      }
    }
    this.writeIndex = writeIndex;
    this.filled = Math.min(capacity, this.filled + count);
  }

  reset(): void {
    this.writeIndex = 0;
    this.filled = 0;
    this.ring.fill(0);
  }

  read(out: Float32Array): void {
    const outLen = out.length;
    if (outLen === 0) {
      return;
    }

    const filled = this.filled;
    const displaySamples = this.displaySamples;
    if (filled === 0 || displaySamples === 0) {
      out.fill(0);
      return;
    }

    // Left-pad a short first buffer. Otherwise align the last complete
    // window to a rising edge, then interpolate into the canvas resolution.
    const lastStart = filled - displaySamples;
    const start = lastStart < 0 ? lastStart : this.findTriggerStart(lastStart);
    const scale = (displaySamples - 1) / Math.max(1, outLen - 1);
    for (let i = 0; i < outLen; i++) {
      const pos = start + i * scale;
      const left = Math.floor(pos);
      const a = this.sampleAt(left);
      out[i] = a + (this.sampleAt(left + 1) - a) * (pos - left);
    }
  }
  private sampleAt(index: number): number {
    if (index < 0 || index >= this.filled) return 0;
    return this.ring[((this.filled < this.capacity ? 0 : this.writeIndex) + index) % this.capacity];
  }

  private findTriggerStart(maxStart: number): number {
    if (maxStart <= 0) {
      return 0;
    }

    let maxAbs = 0;
    for (let i = 0; i <= maxStart; i += 1) {
      const abs = Math.abs(this.sampleAt(i));
      if (abs > maxAbs) {
        maxAbs = abs;
      }
    }

    if (maxAbs <= SILENCE_FLOOR) {
      return maxStart;
    }

    const armLevel = -maxAbs * HYSTERESIS_RATIO;
    let armed = false;
    let trigger = -1;

    for (let i = 0; i <= maxStart; i += 1) {
      const sample = this.sampleAt(i);
      if (sample <= armLevel) {
        armed = true;
      } else if (armed && sample >= 0) {
        trigger = i;
        armed = false;
      }
    }

    return trigger >= 0 ? trigger : maxStart;
  }
}
