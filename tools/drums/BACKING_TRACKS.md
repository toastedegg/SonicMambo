# Building a backing band from a lesson

A good test is to mute the lead. Can the player hear where to come in, feel the riff and follow the change into the next bar? Keep the lesson clock and target notes fixed. Give the rhythm section a shared performance that leaves space for the player.

## Audition the rock prototype

Run from the repository root with a fresh output directory for each take.

```sh
npm run drums -- --island entrance --backing --out reports/drums/entrance-band
npm run drums -- --island exchange --backing --fill none --out reports/drums/exchange-band
```

Use `--book path/to/course.json` to supply another exported course. `--backing` needs `--island` because a drum plan alone carries no chords. The rock preset assumes 4/4 and uses roots, fifths and octaves. A split bar such as `A / Em` switches harmony on beat three. A power chord omits the third, so this is a poor choice for lessons that teach major versus minor harmony.

| File | How to use it |
| --- | --- |
| `band.wav` | Audition the rhythm section without the learner's lead or the original recording. Leave time for resonances after the last beat. |
| `drums.wav` | Solo the drummer. |
| `drums.mid`, `bass.mid`, `rhythm.mid` | Import the three files at the same start position. Each has the same tempo, meter and length. Assign a drum kit, picked bass and electric rhythm guitar. |
| `band.json` | Inspect the chord chart, beat positions, note lengths, velocities and instrument choices. The authoring inputs are the course, drum options and rock preset. |
| `analysis.json` | Check the drum performance, the drum audio and the band audio separately. |

`--midi-only` skips audio rendering. A MIDI file records notes and timing. The instrument playing those notes determines the final timbre. The preview uses Sonic Mambo's recordings, with a separate take for each side of the rhythm guitar and a short stagger for each string. The guitar MIDI describes one performance. To reproduce the stereo effect in a DAW, assign independent takes or a double-tracking patch to that part.

This experiment stays in the authoring tool. The live learner still uses the existing player. The offline audition excludes the browser's bus compressor, input monitoring, scoring and count-in.

## What changed and why

The timed hard-rock answer in [arrangement.ts](../../src/audio/arrangement.ts) plays a regular bass pattern and reduces the rhythm guitar to a brief offbeat chord on beat two's upbeat. At 76 BPM the written chord lasts about 166 ms. Adjusting drum samples alone leaves that empty space. Compare the old and new parts over identical drums before changing the kit.

1. **Choose the groove from the riff.** Use the score's guitar attacks, section energy, meter and length to suggest a kick pattern. Keep a clear beat one and author the fill into the next phrase. [EZdrummer's Bandmate and Edit Play Style](https://www.toontrack.com/product/ezdrummer-3/) illustrate matching grooves and then controlling the performance. The existing [drummer](../../src/audio/drummer.ts) uses deterministic rules and a small timing and velocity profile derived from the [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove).
2. **Write bass against kick and harmony.** [Toontrack's bass programming guide](https://www.toontrack.com/blog/how-to-program-bass-guitar-a-guide-to-better-basslines/) separates chord choices, groove and performance. The prototype follows the actual kick placements, ignores ghost kicks, anchors a chord change even when the kick rests and shortens pickups. The next improvement is to sustain through selected kicks and add intentional approaches into a new root.
3. **Treat guitar as strings.** [MMA's Plectrum tracks](https://www.mellowood.ca/mma/online-docs/html/ref/node11.html) specify strum timing and per-string dynamics. [RealEight](https://musiclab.com/products/realeight/info.html) illustrates articulation and variation. Here, a downstroke fans out across three notes, a lighter upstroke reverses direction and ringing chords bridge kick subdivisions. Repeated exposed attacks still sound similar. For closer realism, pick true short mutes, ringing chords, releases and connected transitions from a sampled instrument. [SFZ trigger regions](https://sfzformat.com/opcodes/trigger/) can distinguish a first attack, legato and release.
4. **Render on the author's machine.** A practical next test is to send these same MIDI files into [DawDreamer's plugin host](https://github.com/DBraun/DawDreamer/blob/main/docs/user_guide/plugin_processor.rst) using local instrument presets. The alternative is an [SFZ sampler such as sfizz](https://github.com/sfztools/sfizz) with suitable sampled instruments. Verify plugin compatibility, preset recall and rights for the intended audio deliverables before distribution. No third-party plugin or instrument purchase is required for this prototype.

## Acceptance test for a production renderer

- Compare the current part and candidate using identical drum events, tempo, count-in offset and total beats. Match integrated loudness with a fixed gain and leave headroom. Then compare two instruments on the same MIDI to isolate the sound source.
- Listen in stereo and mono, first with the lead muted, then under the melody. Check the kick against bass, space before the fill, repeated attacks, chord changes, the loop seam and the first beat after count-in.
- Render separate drums, bass and rhythm stems from one time origin. Preserve a tail and store exact beat length separately. Trim any plugin delay and verify the decoded beat-one location after web encoding. Keep the learner's input and scoring clock independent.
- For fixed-tempo authored courses, cache stems by score, arrangement and preset version. Fetch only the current island, preserve independent mixer controls and use the live sampler for newly imported material. Compare on headphones and a small speaker before switching live playback.
