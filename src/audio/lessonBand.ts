import { initialMix, type BandMix } from './arrangement.ts';
import type { GuitarCourse } from '../data/guitarCourses.ts';

const channels = ['drums', 'bass', 'rhythm'] as const;
type Part = (typeof channels)[number];
type Track = { part: Part; audio: AudioBuffer };
interface Recording {
  id: string;
  tracks: Track[];
  seconds: number;
}
const reference = initialMix('hard-rock');

// Keep just the current phrase decoded. A failed or incomplete set uses the
// recorded sample player for all three channels, never two different bands.
export class LessonBand {
  private current?: Recording;
  private request?: AbortController;
  private active = new Map<AudioBufferSourceNode, { part: Part; gain: GainNode }>();

  async load(ctx: AudioContext, course?: GuitarCourse) {
    this.cancelLoad();
    const id = course?.backingId;
    if (!id || !course || !/^[a-z0-9-]+$/.test(id)) return;
    const seconds = (course.totalBars * course.beatsPerBar * 60) / course.tempoBpm;
    if (this.current?.id === id && this.current.seconds === seconds) return this.current;
    this.current = undefined;
    const controller = new AbortController();
    this.request = controller;
    const timeout = setTimeout(() => controller.abort(), 8500);
    try {
      const tracks = await Promise.all(
        channels.map(async (part) => {
          const response = await fetch('/band/take-7/' + id + '-' + part + '.flac', {
            signal: controller.signal,
          });
          if (!response.ok) throw Error('Missing ' + part);
          const audio = await ctx.decodeAudioData(await response.arrayBuffer());
          if (
            audio.numberOfChannels !== 2 ||
            audio.duration < seconds - 0.002 ||
            audio.duration > seconds + 3.4
          )
            throw Error('Unexpected ' + part + ' recording');
          return { part, audio };
        }),
      );
      if (controller.signal.aborted) return;
      this.current = { id, tracks, seconds };
      return this.current;
    } catch {
      controller.abort();
      return;
    } finally {
      clearTimeout(timeout);
      if (this.request === controller) this.request = undefined;
    }
  }

  cancelLoad() {
    this.request?.abort();
    this.request = undefined;
  }

  connect(ctx: AudioContext, bus: GainNode, { tracks, seconds }: Recording) {
    // The rendered files already include the reference mix. At the default
    // slider positions they must sum at unity, including the shared room.
    return {
      play: (when: number, mix: BandMix) => {
        for (const { part, audio } of tracks) {
          const src = ctx.createBufferSource();
          src.buffer = audio;
          const gain = ctx.createGain();
          gain.gain.value = mix[part] / reference[part];
          // Keep the transient and a short natural tail. Some isolated
          // cymbals ring for seconds, well into the player's first note.
          const release = ctx.createGain();
          const tail = 0.36;
          release.gain.setValueAtTime(1, when + seconds);
          release.gain.linearRampToValueAtTime(0, when + seconds + tail);
          src.connect(gain).connect(release).connect(bus);
          this.active.set(src, { part, gain });
          src.onended = () => {
            this.active.delete(src);
            src.disconnect();
            gain.disconnect();
            release.disconnect();
          };
          src.start(when, 0, seconds + tail);
        }
      },
      update: (mix: BandMix) => {
        for (const { part, gain } of this.active.values()) {
          gain.gain.setTargetAtTime(mix[part] / reference[part], ctx.currentTime, 0.012);
        }
      },
    };
  }
  stop() {
    this.cancelLoad();
    for (const src of this.active.keys()) src.stop();
    this.active.clear();
  }
}
