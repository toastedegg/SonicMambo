import { drumKeys, kitGain, layerIndex, layers, placement } from './kit.ts';
import type { GuitarCourse } from '../data/guitarCourses.ts';
import { LessonBand } from './lessonBand.ts';
import { registerOutput, releaseOutput } from './output.ts';
import type { BandMix, Hit, Instrument } from './arrangement.ts';

const guitar = [40, 41, 45, 48, 50, 52, 55, 59, 61, 64, 67, 71, 72, 74, 77, 80, 82, 85];
const doubled = new Set<Instrument>(['clean', 'drive', 'kit']);
export const anchors: Record<Instrument, number[]> = {
  clean: guitar,
  drive: guitar,
  bass: Array.from({ length: 12 }, (_, i) => 28 + i),
  chop: [48, 52, 55, 59, 61, 64, 67, 71],
  kit: [37, ...drumKeys],
};
interface Sample {
  buffer: AudioBuffer;
  offset: number;
  peak: number;
}
const volumes = { clean: 0.34, drive: 0.33, chop: 0.24, bass: 0.32 };

export function analyzeSample(buffer: AudioBuffer): Sample {
  // Remove the varying MP3 encoder delay before transposing. Preserve the pick attack.
  let peak = 0,
    first = buffer.length;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  }
  if (!Number.isFinite(peak) || peak < 0.001) throw Error('Silent sample');
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const data = buffer.getChannelData(c);
    const i = data.findIndex((v) => Math.abs(v) > 0.025 * peak);
    if (i >= 0) first = Math.min(first, i);
  }
  return { buffer, peak, offset: Math.max(0, first / buffer.sampleRate - 0.0015) };
}

const primaryKeys = Object.entries(anchors).flatMap(([name, keys]) => keys.map((key) => name + key));
export const dynamicKeys = [
  ...[71, 72, 74, 77, 80].flatMap((n) => ['clean' + n + 'c', 'drive' + n + 'c']),
  ...drumKeys.flatMap((n) => ['kit' + n + 's', 'kit' + n + 't', 'kit' + n + 'm']),
  ...anchors.bass.map((n) => 'bass' + n + 'p'),
  ...guitar.filter((n) => n <= 64).map((n) => 'clean' + n + 's'),
];
const extraKeys = dynamicKeys.concat(
  [...doubled].flatMap((name) => anchors[name].map((key) => name + key + 'b')),
);

// Load the core kit before beat one. A missing secondary layer can use
// the nearest recorded stroke while optional alternatives load.
const kitKeys = extraKeys.filter((name) => name.startsWith('kit'));
const altKeys = extraKeys.filter((name) => !name.startsWith('kit'));

class SampleBank {
  samples = new Map<string, Sample>();
  loading: Promise<void> | null = null;
  altLoading: Promise<void> | null = null;
  private async fetchOne(ctx: AudioContext, key: string, signal: AbortSignal) {
    if (this.samples.has(key) || ctx.state === 'closed') return;
    const res = await fetch('/band/' + key + '.mp3', { signal });
    if (!res.ok) throw Error(key);
    const buf = await res.arrayBuffer();
    const data = await ctx.decodeAudioData(buf);
    this.samples.set(key, analyzeSample(data));
  }
  async load(ctx: AudioContext) {
    if (this.loading) return this.loading;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    this.loading = Promise.allSettled(
      [...primaryKeys, ...kitKeys]
        .filter((k) => !this.samples.has(k))
        .map((k) => this.fetchOne(ctx, k, controller.signal)),
    ).then(() => {
      clearTimeout(timer);
      this.loading = null;
      this.loadAlternates(ctx);
    });
    return this.loading;
  }
  private loadAlternates(ctx: AudioContext, concurrency = 2) {
    if (this.altLoading || ctx.state === 'closed') return;
    const queue = altKeys.filter((k) => !this.samples.has(k));
    if (!queue.length) return;
    const worker = async () => {
      while (queue.length && ctx.state !== 'closed') {
        const key = queue.shift()!;
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8500);
        try {
          await this.fetchOne(ctx, key, controller.signal);
        } catch {
          // Optional alternate take; primary take remains playable.
        } finally {
          clearTimeout(timer);
        }
      }
    };
    this.altLoading = Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker)).then(
      () => {
        this.altLoading = null;
      },
    );
  }
  pick(
    instrument: Instrument,
    key: number,
    alternate: boolean,
    lastTake: Map<string, number>,
    take?: Hit['take'],
    level = 1,
  ) {
    if (instrument === 'kit' && key !== 37) {
      const id = 'kit' + key;
      const target = layerIndex(level, lastTake.get(id));
      for (let distance = 0; distance < layers.length; distance++) {
        for (const index of [target - distance, target + distance]) {
          if (index < 0 || index >= layers.length) continue;
          const sample = this.samples.get(id + layers[index]);
          if (sample) {
            lastTake.set(id, index);
            return { root: key, sample };
          }
        }
      }
      return undefined;
    }
    const canDouble = doubled.has(instrument);
    const candidates = (instrument === 'kit' ? [key] : anchors[instrument]).filter(
      (r) => this.samples.has(instrument + r) || (canDouble && this.samples.has(instrument + r + 'b')),
    );
    if (!candidates.length) return undefined;
    const root = candidates.reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a));
    const id = instrument + root;
    if (take) {
      const flag = take === 'picked' ? 'p' : 's';
      const a = this.samples.get(id + flag);
      if (a) return { root, sample: a };
    }
    const first = this.samples.get(id);
    const second = canDouble ? this.samples.get(id + 'b') : undefined;
    if (first && second && alternate) {
      const third = this.samples.get(id + 'c');
      const takes = third ? [first, second, third] : [first, second];
      const next = ((lastTake.get(id) ?? -1) + 1) % takes.length;
      lastTake.set(id, next);
      return { root, sample: takes[next] };
    }
    if (first) {
      if (canDouble) lastTake.set(id, 0);
      return { root, sample: first };
    }
    if (canDouble) lastTake.set(id, 1);
    return { root, sample: second! };
  }
}
const bank = new SampleBank();

// Separate from the dry capture context. A native input may own the interface
// while samples play on the browser's output. All lesson sounds use recordings.
export class SampleBand {
  private ctx: AudioContext | null = null;
  private bus?: GainNode;
  private backing = new LessonBand();
  private tap?: AnalyserNode;
  private delay?: DelayNode;
  private active = new Set<AudioScheduledSourceNode>();
  private lastTake = new Map<string, number>();
  private data = new Float32Array(512);
  private disposed = false;
  private openHat?: GainNode;
  private get context() {
    return (this.ctx ??= new AudioContext({ latencyHint: 'interactive' }));
  }
  get clock() {
    return this.context.currentTime;
  }
  get audibleTime() {
    const ctx = this.context;
    const stamp = ctx.getOutputTimestamp?.();
    if (stamp && stamp.performanceTime && stamp.contextTime) {
      return Math.min(
        ctx.currentTime,
        stamp.contextTime + (performance.now() - stamp.performanceTime) / 1000,
      );
    }
    return ctx.currentTime - (ctx.outputLatency || 0);
  }
  get level() {
    if (!this.tap) return 0;
    this.tap.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.data.length) * 6);
  }
  async prepare(course?: GuitarCourse, listen = true) {
    const ctx = this.context;
    // Resume synchronously in the play gesture, even on the first cold load.
    const [parts] = await Promise.all([
      this.backing.load(ctx, course, listen),
      ctx.resume(),
      registerOutput(ctx),
      bank.load(ctx),
    ]);
    if (this.disposed) return;
    if (ctx.state !== 'running') throw Error('Audio unavailable. Check your output and press play again.');
    if (!this.bus) {
      const comp = ctx.createDynamicsCompressor();
      // Let the stick attack through before controlling the body of the hit.
      comp.threshold.value = -11;
      comp.knee.value = 9;
      comp.ratio.value = 3;
      comp.attack.value = 0.018;
      comp.release.value = 0.105;
      this.tap = ctx.createAnalyser();
      this.tap.fftSize = 512;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0.91;
      // Leave headroom when a clean pick and a drum transient coincide.
      const output = ctx.createGain();
      output.gain.value = 0.84;
      this.bus.connect(comp).connect(output).connect(this.tap).connect(ctx.destination);
      this.delay = ctx.createDelay(0.3);
      this.delay.delayTime.value = 0.083;
      const slap = ctx.createGain();
      slap.gain.value = 0.115;
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 3100;
      this.delay.connect(lp).connect(slap).connect(this.bus);
    }
    if (!primaryKeys.every((k) => bank.samples.has(k)))
      throw Error('Recordings unavailable. Check your connection and press play to retry.');
    if (parts) return this.backing.connect(ctx, this.bus, parts);
  }
  cancelLoad() {
    this.backing.cancelLoad();
  }
  stop() {
    this.backing.stop();
    for (const src of this.active) src.stop();
    this.active.clear();
    this.openHat = undefined;
    if (this.bus && this.ctx) {
      const now = this.ctx.currentTime;
      this.bus.gain.cancelScheduledValues(now);
      this.bus.gain.setValueAtTime(0, now);
      this.bus.gain.setValueAtTime(0.91, now + 0.09);
    }
  }
  dispose() {
    this.disposed = true;
    this.stop();
    if (this.ctx) {
      releaseOutput(this.ctx);
      void this.ctx.close();
    }
  }
  play(hit: Hit, when: number, seconds: number, mix: BandMix) {
    const { channel, instrument, key } = hit;
    const vel = hit.level * mix[channel];
    if (vel <= 0) return;
    const duration = Math.max(0.055, hit.length * seconds);
    const ctx = this.context;
    const time = Math.max(when, ctx.currentTime);
    const picked = bank.pick(
      instrument,
      key,
      channel === 'lead' || instrument === 'kit',
      this.lastTake,
      hit.take,
      hit.level,
    );
    if (!picked) return;
    const { sample, root } = picked;
    const isGuitar = instrument === 'clean' || instrument === 'drive';
    const releaseTail = isGuitar ? 0.055 : 0.014;
    const volume = instrument === 'kit' ? kitGain[key] : volumes[instrument];
    const gain = ctx.createGain();
    // Let acoustic drums and cymbals ring over the following beat.
    const end =
      time + (instrument === 'kit' && key !== 46 ? sample.buffer.duration - sample.offset : duration);
    const src = ctx.createBufferSource();
    src.buffer = sample.buffer;
    src.playbackRate.value = 2 ** ((key - root) / 12);
    if (hit.tech?.includes('slide')) {
      src.detune.setValueAtTime(100 * (hit.approach ?? -2), time);
      src.detune.linearRampToValueAtTime(0, time + Math.min(0.098, duration * 0.5));
    }
    if (hit.tech === 'half-bend') {
      src.detune.setValueAtTime(-100, time);
      src.detune.linearRampToValueAtTime(0, time + Math.min(0.085, duration * 0.4));
    }
    if (hit.tech === 'bend-release') {
      src.detune.setValueAtTime(0, time + 0.14 * duration);
      src.detune.linearRampToValueAtTime(200, time + 0.43 * duration);
      src.detune.setValueAtTime(200, time + 0.62 * duration);
      src.detune.linearRampToValueAtTime(0, time + 0.81 * duration);
    }
    if (hit.tech?.includes('vibrato')) {
      for (let t = time + 0.16; t < end; t += 0.018)
        src.detune.linearRampToValueAtTime(15 * Math.sin((t - time - 0.16) * 33), t);
    }
    const level = (volume * vel) / sample.peak;
    const attackEnd = time + (hit.tech === 'hammer' ? 0.023 : 0.001);
    const releaseStart = Math.max(attackEnd, end - Math.min(isGuitar ? 0.045 : 0.04, duration * 0.3));
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(level, attackEnd);
    gain.gain.setValueAtTime(level, releaseStart);
    gain.gain.linearRampToValueAtTime(0, end + releaseTail);
    if (instrument === 'kit' && (key === 42 || key === 46)) {
      // Closing the pedal damps a previous open hit, even across a loop.
      if (this.openHat) {
        const previous = this.openHat.gain;
        if (previous.cancelAndHoldAtTime) previous.cancelAndHoldAtTime(time);
        else previous.cancelScheduledValues(time);
        previous.linearRampToValueAtTime(0, time + 0.018);
      }
      this.openHat = key === 46 ? gain : undefined;
    }
    src.start(time, sample.offset + (hit.tech === 'hammer' || hit.tech === 'slide' ? 0.035 : 0));
    const pan = ctx.createStereoPanner();
    pan.pan.value =
      channel === 'rhythm'
        ? -0.32
        : channel === 'lead'
          ? 0.09
          : instrument === 'kit'
            ? (placement[key] ?? 0)
            : 0;
    src.connect(gain).connect(pan).connect(this.bus!);
    if (channel === 'lead') pan.connect(this.delay!);
    this.active.add(src);
    src.onended = () => {
      this.active.delete(src);
      src.disconnect();
      gain.disconnect();
      pan.disconnect();
    };
    src.stop(end + releaseTail + 0.006);
  }
}
