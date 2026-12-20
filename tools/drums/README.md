# Drum arrangement and audition

From the repository root, use Node 24 and the project's npm dependencies. The agent translates a musical request into a short arrangement. Playback uses the same TypeScript beat planner in the app and in this tool. No original recording, cloud call, plugin or DAW is required.

For an offline rock backing with picked bass and rhythm guitar, see [Building a backing band from a lesson](BACKING_TRACKS.md). The optional `--backing` flag adds a band preview and two more MIDI files to an island export.

## Make a take

```sh
npm run drums -- --island entrance --out reports/drums/entrance-01
npm run drums -- --plan reports/drums/entrance-01/plan.json --feel half-time --fill none --energy 73 --out reports/drums/entrance-02
npm run drums -- --plan tools/drums/example.json --out reports/drums/lift-01
```

Use `--book path/to/course.json --island ID` for an exported course. Built-in island IDs are `exchange`, `figure`, `entrance`, `pickup`, `turn`, and `climb`. The generator reads the authored tempo, all parts in order and the positions of the guitar attacks. Use a fresh output directory for each take. `--midi-only` skips audio rendering when the FFmpeg executable is unavailable.

Each take includes a reusable `plan.json`, a sorted `hits.json` in quarter-note beats, a standard channel 10 `drums.mid`, a stereo `drums.wav` and an `analysis.json` report. MIDI ends exactly on the loop boundary. WAV preserves cymbal decay, so use the musical duration from the report when cutting loops. The preview isolates the kit. The browser also mixes the other players and applies master compression.

## Direct the drummer

For an independent track, provide a JSON plan with `bpm` (40–240) and an ordered `sections` array covering 1–64 total bars of 4/4. Each section takes a name, an integer bar count, optional zero-based `attacks` in beats and a `drums` object. See [the two-section example](example.json). Use several sections for changes in feel or density.

For a course, copy just the chosen `drums` object onto its island in the source JSON. Export and import preserve these settings. No audio files go into course data. Each key can also be overridden with a CLI flag.

| Control | Meaning |
| --- | --- |
| `feel` | `driving` follows syncopations, `straight` keeps a regular backbeat, `half-time` puts the snare on three, `shuffle` delays the offbeat to the last triplet |
| `energy` | Integer 1–100. Affects strike strength, cymbal choice and ghost notes |
| `fill` | `toms`, `snare` or `none` on the last beat |
| `kick`, `snare`, `hats` | Optional single-bar grid repeated for that instrument. Each string has 16 steps. Use `X` for accents, `x` for ordinary hits, `g` for ghost notes and `.` for rests |

An explicit snare grid owns the fill. Explicit hats override automatic cymbal changes. Keep a strong opening kick for a scored exercise. A custom grid can intentionally remove it, which the analysis flags. The app keeps the lesson clock independent from small performance offsets. Agent changes are deterministic and reviewable in a diff.

## Listen, change, repeat

1. Render the authored take. Listen for a clear one, the snare against the melody, instrument balance and a clean transition back to the start.
2. Check the report for missing kicks, awkward simultaneous hand strokes, clipping and per-voice velocity ranges. These checks cannot judge feel.
3. Change one musical decision at a time. Preserve the attack positions and tempo. Render to a second folder, compare at matched loudness and test the winner with the full band in the app.
4. Store the selected direction in course data. Run `npm test` and audition the timed response as well as the demonstration.

## Sources and maintenance

* [AVL Drumkits by Glen MacArthur](https://github.com/studiorack/avl-drumkits) supplied the five velocity layers. The stick count uses Salamander. [Sample credits, licenses and archive revision](../../public/band/LICENSE.txt) apply to the edited recordings. To rebuild with Python 3.11+, numpy, soundfile and imageio-ffmpeg, run `python tools/drums/build_kit.py path/to/avl-kit.zip public/band` in a clean checkout.
* [Google LLC's Groove MIDI Dataset](https://magenta.withgoogle.com/datasets/groove) is licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See Gillick et al., “Learning to Groove with Inverse Sequence Transformations” (2019). With Python 3.11+ and mido, run `python tools/drums/measure.py groove-v1.0.0-midionly.zip` to reproduce the aggregate hat velocities and timing used in the planner. The profile summarizes 173 straight rock grooves. The small timing adjustments are relative to beat one.
* Useful implementation references include [Hydrogen's layer selection](https://github.com/hydrogen-music/hydrogen/blob/3c7f44560c6157280afddf630fe74757c9616890/src/core/Basics/Note.cpp#L303), [hi-hat muting](https://github.com/hydrogen-music/hydrogen/blob/3c7f44560c6157280afddf630fe74757c9616890/src/core/Sampler/Sampler.cpp#L361), [Sound On Sound on programming playable parts](https://www.soundonsound.com/techniques/programming-realistic-drum-parts), and [GrooVAE's treatment of timing and velocity](https://magenta.withgoogle.com/groovae). The app uses its own rules. No model weights or third-party sequencer code are embedded.
