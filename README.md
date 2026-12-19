# SonicMambo

An ear-training app for guitar with live pitch feedback, recorded instruments and optional notation and TAB.

## Play by ear with Spectra

Home opens the course, practice library, import and guitar setup. **Course** opens a separate [six-island path](src/data/song.json) for 万能青年旅店《狗尿馆》. Choose an island or continue the first unfinished step. Use `/?view=roadmap` to open Course directly, `/?view=stage` to practice and `/?legacy=1` for the earlier interface.

Choose **Connect guitar** and enable input for feedback and saved progress. Headphones help keep the demonstration out of the microphone.

1. **Notes** plays a complete phrase. After two clicks, match the pitches at any speed. The first position and last note anchor the boxes. Arrows show which way to move after a miss. Tap the active box or press H to hear its note.
2. **Groove** gives four count-in clicks. Start on the kick on beat one and keep time with the band. A clock in the box means the pitch was right but the attack was early or late.
3. **Performance** joins the island's phrases and hides the boxes. Both timed steps require the first note on the downbeat and at least 80% of the notes on time. A perfect take earns gold.

**Score** opens notation and TAB on request. The course grades single pitches and their timing. For a half-step bend, it checks the destination pitch. It cannot judge exact fingerings, bend shape or chords. **Library** also offers independent practice with selectable bar ranges. Space toggles playback outside controls, R replays and Escape pauses or closes a dialog.

The sampled band plays in the browser, including when a desktop interface is connected. **Sound** controls the groove, guitar tone and mix. The [sample bank](public/band/LICENSE.txt) loads 64 primary recordings first and 74 alternate or dynamic takes afterward, about 4 MB in total. If a required sample fails to load, retry playback. Optional takes can use the original recording for that key.

See [Editing Sonic Mambo](EDITING.md) for music, illustrations, scoring and tests, and the [roadmap](ROADMAP.md) for planned features.

### Bring a score

Select **Import score or course** from the library, choose a part, then select bars. Start with the [editable example](public/examples/afterglow.musicxml). Use uncompressed partwise MusicXML under 2 MB, complete 4/4 bars, a single melody per part, explicit rests, standard tuning and a steady tempo of 40–200 BPM. Expand repeats before export. Include string and fret numbers for specific fingerings. Imports are read in the browser.

### Optional reference recording

To hear the original beside a study, set `SONIC_LOCAL_RECORDING` in the repository's ignored `.env.local` to the absolute path of your local M4A of 《狗尿馆》. Keep it outside the project, restart Vite and open the site on localhost. The section times assume the 1 minute 57 second recording. The local player can play once, loop or leave an equal-length space for your reply. It plays the full mix without grading. The recording is excluded from the build. Other songs and the single-note studies work without it.

### Sound and input

[Arrangement](src/audio/arrangement.ts) produces timed notes and drum hits. [SampleBand](src/audio/sampleBand.ts) renders them with Web Audio. [EarSession](src/audio/earSession.ts) coordinates listening, responses and replay. [PhraseCoach](src/utils/phraseCoach.ts) checks the performance independently of the interface. A future chord exercise could compare the sound of a strum with a specified chord and close alternatives. It would need polyphonic input analysis alongside the existing single-pitch detector.

### Guitar input and output

Under **Connect guitar**, choose **Open Mic** for browser capture or **Audio Interface** for the Windows ASIO bridge. Enable guitar input, then turn on **Amp monitor** with headphones if you want to hear yourself. The scope and pitch detector work with monitoring off. Changing input methods disconnects the active capture and disables monitoring.

- **Open Mic** needs browser permission on localhost or HTTPS. The input stays on the mic if the bridge comes online.
- **Audio Interface** needs the bridge running on the same PC with an active ASIO driver. Focusrite is the reference interface. With the bridge offline, use **Download for Windows** if offered, extract the ZIP and open `sonicmambo-bridge.exe`. Choose the driver in **Devices, amp & tuner** if needed. A developer can run `npm run bridge` instead. Stop an older instance before starting the updated bridge.
- **Playback output** selects the browser destination for the band, reference audio and browser monitoring where supported. Otherwise playback follows the system default.
- **Second amp output** mirrors the desktop monitor to a Windows device such as a Jabra headset while keeping direct ASIO output active. This path adds buffering. Choose **Interface only** for the shortest monitor path. To hear both the band and guitar on one headset, choose it in both output selectors.

On Windows with the .NET 9 SDK, run `npm run bridge:package` **before** building the web app to offer the Windows x64 download. The ZIP is generated locally and excluded from Git. The download link appears only when the server provides the archive.

## Artwork

The iridescent pick on Home uses a transparent WebP. A separate layer carries reflected light past the edges, responding to audio unless reduced motion is enabled. Run `node art/render-pick.mjs` with ffmpeg-static installed to regenerate it from the outline and material settings. No 3D engine runs in the page.

## Stack

- **React 18** + **Vite 7** + **TypeScript** (`strict`)
- **Tailwind CSS**
- **Pixi.js v8** — hardware-accelerated musical staff (`LessonStaffPixi.tsx`)
- **Pitchy (`Autocorrelator`) + `fft.js` + Custom Guitar DSP (`src/dsp/`)** — 60 Hz Butterworth high-pass filter, lag-bounded McLeod Pitch Method (MPM, 70–1400 Hz) with Goertzel multi-harmonic (`m=2..8`) subharmonic & wound-string 2nd-harmonic verification, semitone median smoothing with jump reset, session tuning-offset compensation, spectral-flux/legato onset segmentation, and cents-based hold scoring.
- **Web Audio API** — raw guitar capture (`echoCancellation: false, noiseSuppression: false, autoGainControl: false`), `BiquadFilterNode`, `AnalyserNode`.

## Setup & Commands

```bash
npm install
npm run dev       # Start Vite dev server (use localhost or HTTPS for mic access)
npm test          # Run unit + real-audio DSP regression tests (Node native test runner)
npm run eval      # Optional, requires the local benchmark script and recordings
npm run lint      # Run ESLint v9 flat config check
npm run build     # Type-check (tsc -b) + production Vite build
```

## Historical lesson benchmark (`traninig_set`)

`npm run eval` requires the optional local evaluation files. It decodes `traninig_set/t1/jam4jimi.mp4` (146 BPM Hendrix R&B lead) and `traninig_set/t2/ejitjtmat-001-lg_audio.mp4` (112 BPM 16th-note Country Pickin' lead) and writes `reports/training-set-benchmark.md`:

- **Jam 4 Jimi (107 notes):** Legacy M0 `19.6%` → Tuned MPM **`100.0%` (`107 / 107`)**
- **Country Pickin' (218 notes):** Legacy M0 `11.5%` → Tuned MPM **`100.0%` (`218 / 218`)**
- **Historical JS bundle:** reduced from `3,005 kB` (`935 kB` gzip with Essentia WASM) to **`473 kB`** (`149 kB` gzip).
