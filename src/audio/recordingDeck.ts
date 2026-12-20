import { registerOutput, releaseOutput } from './output';
import type { View } from './earSession';

export const clips = [
  { name: 'Opening riff', from: 6.22, to: 10.63 },
  { name: 'Band entrance', from: 10.63, to: 16.21 },
  { name: 'Lead pickup', from: 32.97, to: 35.76 },
  { name: 'High run', from: 44.17, to: 46.96 },
  { name: 'Lower answer', from: 46.96, to: 49.75 },
  { name: 'High answer', from: 44.17, to: 49.75 },
  { name: 'Whole lead', from: 32.9, to: 55.1 },
  { name: 'Riff return', from: 55.1, to: 71.84 },
  { name: 'Full recording', from: 0, to: 116.8 },
  { name: 'Turnaround', from: 41.39, to: 44.17 },
  { name: 'Chromatic climb', from: 83.2, to: 88.8 },
];
export type ClipMode = 'trade' | 'listen' | 'loop';
export type ClipChoice = { index: number; mode: ClipMode };
const url = '/__sonicmambo/local-track';
const request = { headers: { 'x-sonic-local': '1' }, cache: 'no-store', mode: 'same-origin' } as const;

export async function recordingAvailable() {
  if (!['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname)) return false;
  try {
    const res = await fetch(url, { ...request, method: 'HEAD' });
    return res.ok && res.headers.get('content-type') === 'audio/mp4';
  } catch {
    return false;
  }
}

// The whole recording is decoded locally. In trade mode the other half of
// every loop is silence. No sampler, metronome or pitch evaluator is attached.
export class RecordingDeck {
  private context = new AudioContext({ latencyHint: 'interactive' });
  private analyser = this.context.createAnalyser();
  private samples = new Float32Array(512);
  private gain = this.context.createGain();
  private buffer?: Promise<AudioBuffer>;
  private sources = new Set<AudioBufferSourceNode>();
  private timer = 0;
  private generation = 0;
  constructor() {
    this.analyser.fftSize = 512;
    this.gain.connect(this.analyser).connect(this.context.destination);
  }
  get level() {
    this.analyser.getFloatTimeDomainData(this.samples);
    return Math.min(1, Math.sqrt(this.samples.reduce((sum, x) => sum + x * x, 0) / 512) * 4);
  }
  set volume(value: number) {
    this.gain.gain.setTargetAtTime(value, this.context.currentTime, 0.01);
  }
  private async load() {
    const response = await fetch(url, request);
    if (!response.ok || response.headers.get('content-type') !== 'audio/mp4')
      throw Error('Local recording unavailable. Check the file and reopen the library.');
    return this.context.decodeAudioData(await response.arrayBuffer());
  }
  stop() {
    this.generation++;
    window.clearInterval(this.timer);
    for (const source of this.sources) source.stop();
    this.sources.clear();
  }
  dispose() {
    this.stop();
    releaseOutput(this.context);
    void this.context.close();
  }
  async play(choice: ClipChoice, volume: number, show: (next: View) => void) {
    this.stop();
    const generation = this.generation;
    const { index, mode } = choice;
    const clip = clips[index];
    const ctx = this.context;
    const [, , buffer] = await Promise.all([
      ctx.resume(),
      registerOutput(ctx),
      (this.buffer ??= this.load().catch((err) => {
        this.buffer = undefined;
        throw err;
      })),
    ]);
    if (this.generation !== generation) return;
    this.volume = volume;
    const duration = Math.min(clip.to, buffer.duration) - clip.from;
    if (duration <= 0) throw Error('That section is outside the recording.');
    const cycle = duration * (mode === 'trade' ? 2 : 1);
    const start = ctx.currentTime + 0.07;
    let next = start;
    const schedule = (at: number) => {
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(1, at + 0.007);
      envelope.gain.setValueAtTime(1, at + duration - 0.022);
      envelope.gain.linearRampToValueAtTime(0, at + duration);
      source.connect(envelope).connect(this.gain);
      this.sources.add(source);
      source.onended = () => {
        source.disconnect();
        envelope.disconnect();
        this.sources.delete(source);
      };
      source.start(at, clip.from, duration);
    };
    let previous = '';
    const tick = () => {
      const elapsed = ctx.currentTime - (ctx.outputLatency || 0) - start;
      if (next < ctx.currentTime + 0.2) {
        schedule(next);
        next = mode === 'listen' ? Infinity : next + cycle;
      }
      const phase =
        mode === 'listen' && elapsed >= duration ? 'done' : elapsed % cycle >= duration ? 'answer' : 'call';
      if (phase === 'done') this.stop();
      if (phase !== previous) {
        previous = phase;
        show({ phase, bar: 1, last: 1, round: 0, beat: -1, message: 'Full mix · self-check' });
      }
    };
    tick();
    this.timer = window.setInterval(tick, 35);
  }
}
