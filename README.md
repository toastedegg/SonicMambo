# SonicMambo

An ear-training app for guitar with live pitch feedback, recorded instruments and optional notation and TAB.

## Play by ear with Spectra

From Home, choose **Explore courses → Blues**, then pick a song, scale or technique course. The [song course](src/data/song.json) for 《狗尿馆》 has six phrases and 18 islands. Each phrase has its own Notes, Groove and Performance islands. Imports appear under their own categories. Use `/?view=roadmap` for the map, `/?view=stage` for independent practice and `/?legacy=1` for the earlier interface.

Browse the map with input off. Tap an island to start sound check. Choose **Open Mic** or **Audio Interface** and press **Continue** to connect. Open Mic listens for one clear note. Audio Interface first plays three test notes through your chosen lesson output, then checks that you can hear your guitar.

In **Home → Guitar setup**, check **Use Open Mic for lessons without asking** or its Audio Interface equivalent to remember your choice on this device. Each island still requires a fresh guitar signal. The exercises within an island share that check. A minute without signal offers a recheck without discarding progress. The app does not store sound-check audio.

An unlocked island offers **Start**, **Resume** at the next unfinished step, or **Practice** to replay that island. Each completed island returns you to the map and unlocks the next one. Clearing site data removes imported courses and saved progress. To confirm a successful sound check or advance after a matched phrase, use the button or play E2, G2 and B2 separately in order within three seconds.

1. **Notes** plays a complete phrase. After two clicks, match pitches at any speed. The boxes rise half a box per fret and scale together to fit large intervals. The first position and landing note are visible. Tap the active box or press H for a hint. Multipart islands teach each phrase in order, then join them in an untimed **Together** step.
2. **Groove** counts four with recorded drumsticks. Start with the kick on beat one and keep time with the band at the course tempo. A clock in a box means the attack was early or late.
3. **Performance** hides the boxes. Both timed stages require the opening downbeat and at least 85% of notes on time. After three missed takes, press Play for another set at that stage. A pass earns **Complete** and a perfect performance earns a diamond.

**Score** opens notation and TAB on request. The course grades single pitches and their timing. For a half-step bend, it checks the destination pitch. It cannot judge exact fingerings, bend shape or chords. **Library** plays a whole phrase at course tempo without grading. You can listen with input off. Space toggles playback outside controls, R replays and Escape pauses or closes a dialog.

The sampled band plays in the browser, including when a desktop interface is connected. Sound settings control tone and instrument levels. Independent practice also offers groove and tempo changes. The [sample bank](public/band/LICENSE.txt) loads 64 primary recordings first and 84 alternate or dynamic takes afterward, about 4.8 MB in total. If a required sample fails to load, retry playback. Optional takes can use the original recording for that key.

See [Editing Sonic Mambo](EDITING.md) for music, illustrations, scoring and tests, and the [roadmap](ROADMAP.md) for planned features.

### Bring a score

Select **Import score or course** from the library, choose a part, then select bars. Start with the [editable example](public/examples/afterglow.musicxml). Use uncompressed partwise MusicXML under 2 MB, complete 4/4 bars, a single melody per part, explicit rests, standard tuning and a steady tempo of 40–200 BPM. Expand repeats before export. Include string and fret numbers for specific fingerings. Imports are read in the browser.

### Optional reference recording

To hear the original beside a study, set `SONIC_LOCAL_RECORDING` in the repository's ignored `.env.local` to the absolute path of your local M4A of 《狗尿馆》. Keep it outside the project, restart Vite and open the site on localhost. The section times assume the 1 minute 57 second recording. The local player can play once, loop or leave an equal-length space for your reply. It plays the full mix without grading. The recording is excluded from the build. Other songs and the single-note studies work without it.

### Sound and input

[Arrangement](src/audio/arrangement.ts) produces timed notes and drum hits. [SampleBand](src/audio/sampleBand.ts) renders them with Web Audio. [EarSession](src/audio/earSession.ts) coordinates listening, responses and replay. [PhraseCoach](src/utils/phraseCoach.ts) checks the performance independently of the interface. A future chord exercise could compare the sound of a strum with a specified chord and close alternatives. It would need polyphonic input analysis alongside the existing single-pitch detector.

### Guitar input and output

Under **Connect guitar**, choose **Open Mic** for browser capture or **Audio Interface** for the Windows ASIO bridge. Connect headphones before enabling the interface. Its first deliberate connection starts **Amp monitor** at a low level and mirrors to Windows default. Browser microphones start with monitoring off to avoid feedback. The scope and pitch detector work with monitoring off. Changing input methods disconnects the active capture and disables monitoring.

- **Open Mic** needs browser permission on localhost or HTTPS. The input stays on the mic if the bridge comes online.
- **Audio Interface** needs the bridge running on the same PC with an active ASIO driver. Focusrite is the reference interface. With the bridge offline, use **Download for Windows** if offered, extract the ZIP and open `sonicmambo-bridge.exe`. Choose the driver in **Devices, amp & tuner** if needed. A developer can run `npm run bridge` instead. Stop an older instance before starting the updated bridge.
- **Playback output** selects the browser destination for the band, reference audio and browser monitoring where supported. Otherwise playback follows the system default.
- **Second amp output** mirrors the desktop monitor to a Windows device such as a Jabra headset while keeping direct ASIO output active. For compatible stereo outputs the bridge uses event-driven shared WASAPI playback with clock correction. It keeps the existing waveOut path as a fallback for unsupported drivers, channel layouts or sample rates. Device scheduling and conversion can add monitoring delay. Run `dotnet run --project checks/mirror/MirrorCheck.csproj` for a hardware-free continuity test. Choose **Interface only** for the shortest monitor path. To hear both the band and guitar on one headset, choose it in both output selectors.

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
