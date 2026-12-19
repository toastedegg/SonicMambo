# SonicMambo

An ear-training app for guitar with live pitch feedback, recorded instruments and optional notation and TAB.

## Play by ear with Spectra

Open **Course** for the learning path. Pick a stage and press **Start stage**, or select **Practice library**, **Bring a score** or **Guitar setup** on Home. A direct link to `/?view=roadmap` opens the path and `/?view=stage` opens practice.

With guitar input on, each new phrase starts at your pace by default. The boxes show the opening position and the landing note. An up or down arrow asks you to play higher or lower. Tap the lit box or press H to hear that note. A check marks a match. A clock means the pitch was right but the attack was early or late. Turn off **Find each phrase at your pace** in practice settings to go directly to timed responses.

Listen to the call and play it back in the space that follows. Choose **Connect guitar** for feedback. Headphones help keep the backing band out of your microphone. With input off, the band still trades phrases with you and leaves your playing ungraded.

- Open the **song title** or **stage number** to see the course. Start with the whole high run, then the lower answer. The third stage joins the two. Choose any stage or resume the next one. Completed stages are saved in this browser with guitar input enabled.
- **Build by ear** plays a complete phrase and leaves space to answer. Then it gives only the starting pitch. Two clicks cue the echo, four quick clicks cue a response after a count. The last round leaves the melody entirely to you. One unclear or mistimed attack in five or more notes can pass, and the history still records the miss. When the joined passage breaks down, the coach revisits the affected phrase before returning to the passage.
- **Practice settings** lets you change the bar range and mode. **Find every note** waits for each pitch without a deadline. You can also repeat bars, play over the backing, or listen once. Space toggles playback when focus is outside controls. R replays a phrase and Escape pauses or closes the current dialog.
- **Score** opens standard notation and guitar TAB. **By ear** returns to the listening view. Add `?legacy=1` to the app URL to use the earlier course interface.
- Under **Sound**, change the groove, select a clean or overdriven guitar, and balance the band and cues. The browser first loads [64 local samples](public/band/LICENSE.txt) of guitar, bass and drums (1.6 MB). Another 44 guitar and drum takes load afterward (2.9 MB total). Missing samples use a fallback synth and show a warning. Native ASIO synthesis is an optional output when the bridge is connected.
- Try **《狗尿馆》 → High run** at 76 BPM, then raise the tempo toward 86 BPM. The [lead studies](src/data/lead.musicxml) simplify the recording into single notes with suggested fingerings. The pickup and lower answer are approximate. The [two-part example](src/data/strings.musicxml) is available through the importer. The app checks pitch and timing. It does not grade chords or the exact shape of bends.

### Bring a score

Select **Import MusicXML** from the library, choose a part, then select bars. Start with the [editable example](public/examples/afterglow.musicxml). Use uncompressed partwise MusicXML under 2 MB, complete 4/4 bars, a single melody per part, explicit rests, standard tuning and a steady tempo of 40–200 BPM. Expand repeats before export. Include string and fret numbers for specific fingerings. Imports are read in the browser.

### Optional reference recording

To hear the original beside a study, set `SONIC_LOCAL_RECORDING` in the repository's ignored `.env.local` to the absolute path of your local M4A of 《狗尿馆》. Keep it outside the project, restart Vite and open the site on localhost. The section times assume the 1 minute 57 second recording. The local player can play once, loop or leave an equal-length space for your reply. It plays the full mix without grading. The recording is excluded from the build. Other songs and the single-note studies work without it.

### Sound and input

[Arrangement](src/audio/arrangement.ts) produces timed notes and drum hits. [SampleBand](src/audio/sampleBand.ts) renders them with Web Audio. [EarSession](src/audio/earSession.ts) coordinates listening, responses and replay. [PhraseCoach](src/utils/phraseCoach.ts) checks the performance independently of the interface. A future chord exercise could compare the sound of a strum with a specified chord and close alternatives. It would need polyphonic input analysis alongside the existing single-pitch detector.

### Desktop monitoring

Enable guitar input and **Amp monitor** with headphones connected. Detection and the live trace work with monitoring off. The scope reads the dry guitar input, independently of the practice band. Reduced motion disables the animated scope. The desktop trace requires the updated bridge and a loopback page. Restart an older bridge to pick up this change.

By default the bridge sends audio to the first ASIO stereo pair. In Windows, you can also mirror that stereo mix, including the amp, to another device. Stop the existing bridge before starting a new one. Run `npm run bridge -- --list-outputs` to list numbered outputs. Run `npm run bridge -- --mirror-output 0` with the number you want, or use `-1` for the Windows default. To disable mirroring, start the bridge without the option. The mirrored device adds its own buffering and may sound later. Browser sample playback keeps using the browser output.

## Artwork

The iridescent pick uses a transparent WebP. A separate layer carries reflected light past the edges, responding to audio unless reduced motion is enabled. Run `node art/render-pick.mjs` with ffmpeg-static installed to regenerate it from the outline and material settings. No 3D engine runs in the page.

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
