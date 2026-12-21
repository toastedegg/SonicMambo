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
| `bass.wav` | Solo the bass when using `--bass DIR`. |
| `drums.mid`, `bass.mid`, `rhythm.mid` | Import the three files at the same start position. Each has the same tempo, meter and length. Assign a drum kit, picked bass and electric rhythm guitar. |
| `band.json` | Inspect the chord chart, beat positions, note lengths, velocities and instrument choices. The authoring inputs are the course, drum options and rock preset. |
| `analysis.json` | Check the drum performance, the drum audio and the band audio separately. |

`--midi-only` skips audio rendering. A MIDI file records notes and timing. The instrument playing those notes determines the final timbre. The preview uses Sonic Mambo's recordings, with a separate take for each side of the rhythm guitar and a short stagger for each string. The guitar MIDI describes one performance. To reproduce the stereo effect in a DAW, assign independent takes or a double-tracking patch to that part.

The built-in song, scale and technique courses use the Take 7 pack. Each exercise loads its own drums, bass and rhythm guitar. Listen also loads two tones of the same solo. The player selects one at the beginning of each call. Changing the lead fader affects a ringing note immediately. The mixer starts at the reference balance. In Notes, the band plays under the example and leaves the answer untimed. Timed exercises keep the four stick clicks before beat one. Whole-phrase practice has backing on both passes. The web player fades long cymbals after the musical boundary to keep the next entry clear.

The offline audition excludes the browser's bus compressor, input monitoring, scoring and count-in. Imports, individual hints, bar slices and changed tempos use the real-time sampler. Changing the groove replaces only the accompaniment. If a backing file is unavailable, the sampler plays all three backing parts and the prepared lead still plays. A missing Listen performance prompts a retry.

## Two-guitar audition

For an alternative to the bundled guitar, download or check out [Karoryfer Black And Green Guitars](https://github.com/sfzinstruments/karoryfer.black-and-green-guitars/tree/b3b3249d37dc977a1a297bd2dc053e6d9b6b805c) outside the public web folder. [Karoryfer describes the sampled articulations](https://shop.karoryfer.com/pages/free-black-and-green-guitars) and [publishes the license](https://shop.karoryfer.com/pages/free-samples). Pass the folder that contains `Samples/green` and `Samples/black`. The recordings stay local.

```sh
npm run drums -- --island entrance --backing --guitars "path/to/BlackAndGreen" --out reports/drums/entrance-studio
```

This preset lets the bass sustain through selected kick doubles. Each side of the stereo mix uses a different sampled guitar. Both strum according to a common part with slight timing differences. A short upstroke triggers a real staccato recording. Downstrokes use stronger or softer plucks. The two physical guitar performances are assembled from individual string samples. Each side sums the strings into its own nonlinear amp model before the band shares a short stereo room effect. This is an offline audition, and the amp and room are simulated. No desktop plugin is required.

The `touch` field in `band.json` identifies the sample articulation. Standard MIDI carries timing, duration, pitch and velocity. Map the articulation to the receiving instrument's key switches if needed. Missing sample files cause a named error. The tool never substitutes a synthetic tone.

## Sampled bass

Use `--bass DIR` with `--backing` for the Dark Black instrument from [Karoryfer Black And Blue Basses](https://github.com/sfzinstruments/karoryfer.black-and-blue-basses/tree/6e7d674cdb41be7a54dbccb15472401ad01099b9). Point to the directory containing `Samples/darkblack`. Store the recordings outside the web assets. The guitar and bass directories can be separate. Take 7 combines all three options.

```sh
npm run drums -- --island entrance --backing --live-kit --guitars "path/to/BlackAndGreen" --bass "path/to/BlackAndBlue" --out reports/drums/take-7
```

- Listen to `bass.wav` for the dry center part with its own tone shaping. The shared room is audible in `band.wav`. Import `bass.mid` to edit the note choices, lengths and dynamics. Use `band.json` for the exact sample names in the `touch` field.
- Bar starts stay on the grid. The bassist can play a fifth between repeated roots on beat three. A short approach to the next chord uses a staccato recording. Paired pickups stay in a closer register when a jump would interrupt the line.
- The renderer selects strong, medium, soft and short plucks and alternates medium takes. It measures the attack to control loudness, removes subsonic energy and adds a small amount of saturation. The bass uses actual pitch samples without transposition.
- To isolate this change, render the same island twice, once with and once without `--bass`. Keep `--live-kit`, `--guitars` and the course fixed. Match the volume of the two full mixes. Check the kick against the low E and the drop into the next chord. The six-section listening demo joins individual parts and adds a final ringing E5. A single island export generates just that island.

## Drum performance and room

Use `--live-kit` to hear the same kick part with a human timing profile and a short stereo room. It works for a drum solo, a drum plan, or the backing preset. Include the flag again when rendering from the saved plan. Take 6 combines it with the two-guitar arrangement.

```sh
npm run drums -- --island entrance --live-kit --out reports/drums/drum-room
npm run drums -- --island entrance --backing --live-kit --guitars "path/to/BlackAndGreen" --out reports/drums/take-6
```

The kick stays put. Selected snare and cymbal strokes follow the timing and velocity of a drummer playing at 75 BPM. Soft tip strokes and ghost notes occupy gaps between accents. The planner leaves explicit hi-hat and snare patterns alone and preserves the triplet grid on shuffles. The room processor blends dry attack with a compressed layer and a filtered stereo decay. It processes the kit before adding the other players. The room is a simulation. The dry drum hits are recordings.

[rockTouch.json](rockTouch.json) adapts Google LLC's [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Source performance is drummer 7, session 2, `27_rock_75_beat_4-4.mid`. Eight bars were selected, bar timing was re-centered and the strongest hi-hat and snare events were reduced to pairs of velocity and offset in thousandths of a beat. Run `python tools/drums/rock_touch.py groove-v1.0.0-midionly.zip` with Python 3.11+ and mido to reproduce the profile. See the [sample credits](../../public/band/LICENSE.txt) for instrument sources. Preserve source and license notices with shared renders.

## What changed and why

The timed hard-rock answer in [arrangement.ts](../../src/audio/arrangement.ts) plays a regular bass pattern and reduces the rhythm guitar to a brief offbeat chord on beat two's upbeat. At 76 BPM the written chord lasts about 166 ms. Adjusting drum samples alone leaves that empty space. Compare the old and new parts over identical drums before changing the kit.

1. **Choose the groove from the riff.** Use the score's guitar attacks, section energy, meter and length to suggest a kick pattern. Keep a clear beat one and author the fill into the next phrase. [EZdrummer's Bandmate and Edit Play Style](https://www.toontrack.com/product/ezdrummer-3/) illustrate matching grooves and then controlling the performance. The existing [drummer](../../src/audio/drummer.ts) uses deterministic rules and a small timing and velocity profile derived from the [Groove MIDI Dataset](https://magenta.tensorflow.org/datasets/groove).
2. **Write bass against kick and harmony.** [Toontrack's bass programming guide](https://www.toontrack.com/blog/how-to-program-bass-guitar-a-guide-to-better-basslines/) separates chord choices, groove and performance. The prototype follows the actual kick placements, ignores ghost kicks, anchors a chord change even when the kick rests and shortens pickups. The two-guitar preset sustains selected bass notes over quick kicks. The optional sampled bass adds fifths and varies the attack.
3. **Treat guitar as strings.** [MMA's Plectrum tracks](https://www.mellowood.ca/mma/online-docs/html/ref/node11.html) specify strum timing and per-string dynamics. [RealEight](https://musiclab.com/products/realeight/info.html) illustrates articulation and variation. Here, a downstroke fans out across three notes, a lighter upstroke reverses direction and ringing chords bridge kick subdivisions. Repeated exposed attacks still sound similar. For closer realism, pick true short mutes, ringing chords, releases and connected transitions from a sampled instrument. [SFZ trigger regions](https://sfzformat.com/opcodes/trigger/) can distinguish a first attack, legato and release.
4. **Render on the author's machine.** A practical next test is to send these same MIDI files into [DawDreamer's plugin host](https://github.com/DBraun/DawDreamer/blob/main/docs/user_guide/plugin_processor.rst) using local instrument presets. The alternative is an [SFZ sampler such as sfizz](https://github.com/sfztools/sfizz) with suitable sampled instruments. Verify plugin compatibility, preset recall and rights for the intended audio deliverables before distribution. No third-party plugin or instrument purchase is required for this prototype.

## Acceptance test for a production renderer

- Compare the current part and candidate using identical drum events, tempo, count-in offset and total beats. Match integrated loudness with a fixed gain and leave headroom. Then compare two instruments on the same MIDI to isolate the sound source.
- Listen in stereo and mono, first with the lead muted, then under the melody. Check the kick against bass, space before the fill, repeated attacks, chord changes, the loop seam and the first beat after count-in.
- Render separate drums, bass and rhythm stems from one time origin. Preserve a tail and store exact beat length separately. Trim any plugin delay and verify the decoded beat-one location after web encoding. Keep the learner's input and scoring clock independent.
- For fixed-tempo authored courses, cache stems by score, arrangement and preset version. Fetch only the current island, preserve independent mixer controls and use the live sampler for newly imported material. Compare on headphones and a small speaker before switching live playback.

## Build the lesson audio

The Take 7 pack in `public/band/take-7` contains five stereo FLAC files per exercise. The song has eight exercises across six sections, including the separate parts of Lead Exchange. The scale adds one exercise and the technique course adds three. Only bundled books are eligible. The [recording IDs](../../src/data/recordingId.ts) keep the song URLs stable and distinguish each book’s call and answer. The underlying sample libraries are only needed to regenerate these files. The app download contains no workstation plugins or raw instrument libraries.

```sh
node tools/drums/pack.mjs --guitars "path/to/BlackAndGreen" --bass "path/to/BlackAndBlue" --out reports/take-7-candidate
node tools/drums/packListen.mjs --guitars "path/to/BlackAndGreen" --bass "path/to/BlackAndBlue" --out reports/listen-candidate
```

Run both commands from the repository root with a new folder for each. The first produces the 24 song backing files. It reads the built-in course and uses the same `--live-kit`, `--backing`, guitar and bass options as the audition. Intermediate MIDI and arrangement files stay in a fresh directory under `reports`. Each stereo file starts on the same beat and retains its own tail. The rhythm section shares linear room reflections, so summing the three files at unity reproduces the reference to within two 16-bit sample units. The packer checks this before release. The lesson clock determines the repeat point.

The second command produces the other 36 files, including all 24 lead parts and the 12 backing parts for the two blues studies. Keep the Green guitar's `ord`, `hammer` and `rel` sample folders. The [performance directions](lead.mjs) assign one articulation to each MusicXML note. High Run bends and releases on one attack. The renderer measures each take’s tuning before adding expressive pitch changes, then sends the whole phrase through [the amp and room](leadAmp.mjs). The [blues arrangement](bluesBand.mjs) uses a shuffle, walking bass and E minor seventh chord accents.

Combine both folders in `public/band/take-7` and run `node --test checks/packedBand.test.ts`. The test checks the complete file list and durations. With ffmpeg-static installed, it also compares both decoded leads to the written pitches. Listen to the isolated guitar and to the band before publishing. Check that the opening bend releases without a second attack and that the melody drops out for the response.

When changing the score or drums, regenerate the whole pack, listen to the result, replace the files together and check the [credits](../../public/band/LICENSE.txt). Version the asset folder for a new release. The directory contains audio for the authored phrases only. A local song recording is never an input.
