import { initialMix, type BandMix } from './arrangement.ts';
import type { GuitarCourse } from '../data/guitarCourses.ts';

const channels = ['drums', 'bass', 'rhythm'] as const;
type Part = (typeof channels)[number] | 'lead';
type Track = { part: Part; audio: AudioBuffer };
interface Recording {
  id: string;
  tracks: Track[];
  solos?: Record<BandMix['tone'], AudioBuffer>;
  seconds: number;
}
const reference = initialMix('hard-rock');

// Keep just the current phrase decoded. A failed or incomplete set uses the
// recorded sample player for all three channels, never two different bands.
export class LessonBand {
  private current?: Recording;
  private request?: AbortController;
  private active = new Map<AudioBufferSourceNode, { part: Part; gain: GainNode }>();

  async load(ctx: AudioContext, course?: GuitarCourse, listen = false) {
    this.cancelLoad();
    const id = course?.backingId;
    if (!id || !course || !/^[a-z0-9-]+$/.test(id)) return;
    const seconds = (course.totalBars * course.beatsPerBar * 60) / course.tempoBpm;
    const cached = this.current?.id === id && this.current.seconds === seconds ? this.current : undefined;
    if (cached && (!listen || cached.solos)) return cached;
    this.current = undefined;
    const controller = new AbortController();
    this.request = controller;
    const timeout = setTimeout(() => controller.abort(), 8500);
    const read = async (part: string) => {
      const response = await fetch('/band/take-7/' + id + '-' + part + '.flac', {
        signal: controller.signal,
      });
      if (!response.ok) throw Error('Missing ' + part);
      const audio = await ctx.decodeAudioData(await response.arrayBuffer());
      if (audio.numberOfChannels !== 2 || audio.duration < seconds - 0.002 || audio.duration > seconds + 3.4)
        throw Error('Unexpected ' + part + ' recording');
      return audio;
    };
    try {
      // A broken bass or drum file must not discard a good performance.
      // Keep both tones ready for the next loop, but skip them entirely on timed answers.
      const backing =
        cached?.tracks ??
        Promise.all(channels.map(async (part) => ({ part, audio: await read(part) }))).catch(() => []);
      const lead = listen ? Promise.all([read('lead-drive'), read('lead-clean')]) : undefined;
      const [tracks, tones] = await Promise.all([backing, lead]);
      if (this.request !== controller) return;
      const solos = tones ? { drive: tones[0], clean: tones[1] } : undefined;
      if (!tracks.length && !solos) return;
      const recording = { id, tracks, seconds, solos };
      if (tracks.length) this.current = recording;
      return recording;
    } catch {
      controller.abort();
      if (this.request === controller && listen)
        throw Error('Couldn’t load the guitar performance. Check your connection and press play to retry.');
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

  connect(ctx: AudioContext, bus: GainNode, { tracks, seconds, solos }: Recording) {
    // The rendered files already include the reference mix. At the default
    // slider positions they must sum at unity, including the shared room.
    const playTrack = ({ part, audio }: Track, when: number, mix: BandMix) => {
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
    };
    return {
      hasBand: tracks.length === channels.length,
      play: (when: number, mix: BandMix) => {
        for (const track of tracks) playTrack(track, when, mix);
      },
      playLead: solos
        ? (when: number, mix: BandMix) => playTrack({ part: 'lead', audio: solos[mix.tone] }, when, mix)
        : undefined,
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
