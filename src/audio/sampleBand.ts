import { asioBridgeClient } from './asioBridgeClient.ts';
import type { BandMix, Hit, Instrument } from './arrangement.ts';
import { midiToFrequency } from '../utils/noteFromFrequency.ts';

const guitar = [40, 44, 48, 52, 55, 59, 62, 66, 69, 73, 76, 80, 84];
export const anchors: Record<Instrument, number[]> = {
  clean: guitar,
  drive: guitar,
  bass: [28, 32, 36, 40, 44, 48],
  chop: guitar.slice(2, 10),
  kit: [36, 37, 38, 40, 42, 46, 49, 51],
};
interface Sample {
  buffer: AudioBuffer;
  offset: number;
  peak: number;
}
const kitVolume: Record<number, number> = {
  36: 0.55,
  37: 0.52,
  38: 0.44,
  40: 0.51,
  42: 0.24,
  46: 0.21,
  49: 0.21,
  51: 0.25,
};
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

class SampleBank {
  samples = new Map<string, Sample>();
  loading: Promise<void> | null = null;
  async load(ctx: AudioContext) {
    if (this.loading) return this.loading;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);
    const keys = Object.entries(anchors).flatMap(([name, keys]) => keys.map((key) => name + key));
    this.loading = Promise.allSettled(
      keys
        .filter((k) => !this.samples.has(k))
        .map(async (k) => {
          const res = await fetch('/band/' + k + '.mp3', { signal: controller.signal });
          if (!res.ok) throw Error(k);
          const data = await ctx.decodeAudioData(await res.arrayBuffer());
          this.samples.set(k, analyzeSample(data));
        }),
    ).then(() => {
      clearTimeout(timer);
      this.loading = null;
    });
    return this.loading;
  }
}
const bank = new SampleBank();
const sampleCount = Object.values(anchors).reduce((n, keys) => n + keys.length, 0);

// Separate from the dry capture context. A native input may own the interface
// while samples play on the browser's output. Native synthesis remains selectable.
export class SampleBand {
  private ctx: AudioContext | null = null;
  private bus?: GainNode;
  private tap?: AnalyserNode;
  private delay?: DelayNode;
  private active = new Set<AudioScheduledSourceNode>();
  private data = new Float32Array(512);
  private native = false;
  private disposed = false;
  private get context() {
    return (this.ctx ??= new AudioContext({ latencyHint: 'interactive' }));
  }
  get clock() {
    return this.native ? performance.now() / 1000 : this.context.currentTime;
  }
  get audibleTime() {
    if (this.native) return this.clock;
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
    if (this.native || !this.tap) return 0;
    this.tap.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (const v of this.data) sum += v * v;
    return Math.min(1, Math.sqrt(sum / this.data.length) * 6);
  }
  async prepare(native: boolean) {
    this.native = native && asioBridgeClient.isAsioActive();
    if (this.native) return 'ASIO · synthesized band';
    const ctx = this.context;
    // Resume synchronously in the play gesture, even on the first cold load.
    await Promise.all([ctx.resume(), bank.load(ctx)]);
    if (this.disposed) return '';
    if (ctx.state !== 'running') throw Error('Audio unavailable. Check your output and press play again.');
    if (!this.bus) {
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -13;
      comp.ratio.value = 4;
      comp.attack.value = 0.004;
      comp.release.value = 0.17;
      this.tap = ctx.createAnalyser();
      this.tap.fftSize = 512;
      this.bus = ctx.createGain();
      this.bus.gain.value = 0.91;
      this.bus.connect(comp).connect(this.tap).connect(ctx.destination);
      this.delay = ctx.createDelay(0.3);
      this.delay.delayTime.value = 0.083;
      const slap = ctx.createGain();
      slap.gain.value = 0.115;
      const lp = ctx.createBiquadFilter();
      lp.frequency.value = 3100;
      this.delay.connect(lp).connect(slap).connect(this.bus);
    }
    return bank.samples.size === sampleCount ? '' : 'Some samples unavailable · using synth fallback';
  }
  stop() {
    if (this.native) asioBridgeClient.clearVoices();
    for (const src of this.active) src.stop();
    this.active.clear();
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
    if (this.ctx) void this.ctx.close();
  }
  play(hit: Hit, when: number, seconds: number, mix: BandMix) {
    const { channel, instrument, key } = hit;
    const vel = hit.level * mix[channel];
    if (vel <= 0) return;
    const duration = Math.max(0.055, hit.length * seconds);
    if (this.native) {
      const kind =
        instrument !== 'kit'
          ? 'guitar'
          : key === 36
            ? 'kick'
            : key === 37
              ? 'click-accent'
              : key === 38 || key === 40
                ? 'snare'
                : key === 42
                  ? 'hat-closed'
                  : 'hat-open';
      asioBridgeClient.triggerVoice({
        kind,
        delayMs: (when - this.clock) * 1000,
        vel,
        durSec: duration,
        freqHz: midiToFrequency(key),
        slide: hit.tech === 'slide',
        vibrato: hit.tech === 'vibrato',
      });
      return;
    }
    const ctx = this.context;
    const time = Math.max(when, ctx.currentTime);
    const root = anchors[instrument].reduce((a, b) => (Math.abs(b - key) < Math.abs(a - key) ? b : a));
    const sample = bank.samples.get(instrument + root);
    const volume = instrument === 'kit' ? kitVolume[key] : volumes[instrument];
    const gain = ctx.createGain();
    const end = time + duration;
    let voice: AudioScheduledSourceNode;
    if (sample) {
      const src = ctx.createBufferSource();
      voice = src;
      src.buffer = sample.buffer;
      src.playbackRate.value = 2 ** ((key - root) / 12);
      if (hit.tech?.includes('slide')) {
        src.detune.setValueAtTime(100 * (hit.approach ?? -2), time);
        src.detune.linearRampToValueAtTime(0, time + Math.min(0.098, duration * 0.5));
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
      gain.gain.setValueAtTime(0, time);
      gain.gain.linearRampToValueAtTime(level, time + (hit.tech === 'hammer' ? 0.023 : 0.001));
      gain.gain.setValueAtTime(level, end - Math.min(0.04, duration * 0.3));
      gain.gain.linearRampToValueAtTime(0, end + 0.014);
      src.start(time, sample.offset + (hit.tech === 'hammer' || hit.tech === 'slide' ? 0.035 : 0));
    } else {
      const osc = ctx.createOscillator();
      voice = osc;
      const drum = instrument === 'kit';
      osc.type = drum ? 'sine' : 'triangle';
      osc.frequency.value = drum
        ? key === 36
          ? 95
          : key === 37
            ? 1650
            : key < 41
              ? 310
              : 5200
        : midiToFrequency(key);
      if (drum) osc.frequency.exponentialRampToValueAtTime(osc.frequency.value * 0.46, time + 0.056);
      gain.gain.setValueAtTime(vel * volume * 0.68, time);
      gain.gain.exponentialRampToValueAtTime(0.0001, drum ? time + 0.09 : end);
      osc.start(time);
    }
    const pan = ctx.createStereoPanner();
    pan.pan.value = channel === 'rhythm' ? -0.32 : channel === 'lead' ? 0.09 : key === 42 ? 0.19 : 0;
    voice.connect(gain).connect(pan).connect(this.bus!);
    if (channel === 'lead') pan.connect(this.delay!);
    this.active.add(voice);
    voice.onended = () => {
      this.active.delete(voice);
      voice.disconnect();
      gain.disconnect();
      pan.disconnect();
    };
    voice.stop(end + 0.02);
  }
}
