// Objective checks for an agent to review alongside a listening pass.
// Deliberately do not compute a subjective "quality score".
const dB = (value) => (value > 0 ? Math.round(200 * Math.log10(value)) / 10 : null);

export function analyze({ bpm, beats, hits }, wav) {
  const warnings = [];
  const voices = {};
  const names = {
    36: 'kick',
    38: 'snare',
    40: 'snare',
    41: 'floorTom',
    42: 'closedHat',
    45: 'rackTom',
    46: 'openHat',
    49: 'crash',
    51: 'ride',
  };
  const downbeats = new Set();
  const hands = new Map();
  for (const { at, key, level } of hits) {
    if (key === 36 && at % 4 === 0) downbeats.add(at);
    if (key !== 36) {
      const slot = Math.round(at * 16);
      hands.set(slot, (hands.get(slot) ?? 0) + 1);
    }
    const name = names[key];
    const voice = (voices[name] ??= { hits: 0, minVelocity: 127, maxVelocity: 0 });
    voice.hits++;
    const velocity = Math.round(level * 127);
    voice.minVelocity = Math.min(voice.minVelocity, velocity);
    voice.maxVelocity = Math.max(voice.maxVelocity, velocity);
  }
  if (!downbeats.has(0)) warnings.push('No kick on the first downbeat.');
  if ([...hands.values()].some((n) => n > 2)) warnings.push('More than two simultaneous hand strokes.');
  if (!voices.snare) warnings.push('No snare in this arrangement.');
  const report = {
    bpm,
    bars: beats / 4,
    durationSeconds: (beats * 60) / bpm,
    downbeatsWithKick: downbeats.size,
    voices,
    warnings,
  };
  if (!wav) return report;
  report.audio = measureAudio(wav);
  if (report.audio.clippedSamples) warnings.push('Clipped audio. Inspect the gain staging.');
  return report;
}

// render.mjs writes PCM16 stereo with a 44-byte header.
export function measureAudio(wav) {
  const frames = (wav.length - 44) / 4;
  let peak = 0,
    power = 0,
    clipped = 0;
  for (let i = 44; i < wav.length; i += 2) {
    const sample = wav.readInt16LE(i) / 32768;
    peak = Math.max(peak, Math.abs(sample));
    if (Math.abs(sample) >= 32767 / 32768) clipped++;
    power += sample * sample;
  }
  const rms = Math.sqrt(power / (frames * 2));
  return { peakDbFS: dB(peak), rmsDbFS: dB(rms), crestDb: dB(peak / rms), clippedSamples: clipped };
}
