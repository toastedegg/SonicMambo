# Editing Sonic Mambo

## Change a lesson

The built-in course is stored as two text files. Edit [song.json](src/data/song.json) to change the title, artist, island order, instructions, scale and phrase groupings. Edit [lead.musicxml](src/data/lead.musicxml) for note pitches, fingering, timing and harmony. Both files are read at build time.

- Version 1 keeps the `islands` field for compatibility. Each entry describes one phrase. [lessonIslands.ts](src/data/lessonIslands.ts) groups its exercises into three map islands. The catalog counts completed islands and saved progress still uses the original exercise IDs.
- A phrase's `parts` array contains zero-based positions in the MusicXML part list. For example, `[0, 2]` teaches the first and third parts at the player's pace. For multiple parts, a final untimed Together step joins the phrases. [songPath.ts](src/data/songPath.ts) then builds Groove and a box-free Performance over the complete phrase.
- Set `category` to a style such as `Blues` and `kind` to `song`, `scale` or `technique`. The catalog groups any number of courses by category. Existing files without these optional fields appear under **My courses** as song courses. To add a bundled option, pair the metadata with its MusicXML in [catalog.ts](src/data/catalog.ts).
- Give the song and each island a stable, lowercase ID with hyphens between words. A saved step uses the song ID, island ID, lesson type and position within the island. Renaming or moving an island preserves its progress. Changing the order of parts changes what each saved position means. Give a new exercise its own ID.
- Use the island's `scale` for the phrase's tonal context. The lead here is labeled E Dorian. A chromatic line can be labeled by its endpoints. This field is editorial, independent of the pitch detector.
- Use plain partwise MusicXML, one melodic voice per part, complete 4/4 bars and a steady tempo of 40–200 BPM. Expand repeats. Start each course part on beat one. For a standalone pickup, use the score importer. Guitar notation may be written an octave above sounding pitch with the octave transposition specified.
- For a half-step bend, enter the fretted pitch, string and fret, and a bend alteration of 1. The player matches the destination. The high run starts with F♯ bent to G. For vibrato, put `<other-technical>vibrato</other-technical>` inside the note's technical notation. If the sound spans tied notes, mark the attack.

### Exchange a course

Use **Course → Export course** for a single JSON file including the XML string. **MusicXML** downloads just the score for a notation editor. Bring a course back with **Home → Bring a score** or **Library → Import score or course**. Imports stay in local storage, keyed by course ID. Re-importing a course with the same ID replaces its content. **Remove import** removes the imported copy. Clearing site data removes progress and imports. Scores imported alone last for the current session. Progress, recordings and instrument files stay out of exports.

[Course validation](src/importers/songBook.ts) accepts version 1, up to 30 islands and 1–4 distinct parts per island. Keep JSON within 3 MiB and the uncompressed [score](src/importers/guitarScore.ts) within 2 MiB. To edit a downloaded course using a separate MusicXML editor, replace the exported JSON's `xml` value with the revised file text using a JSON serializer. The repository's built-in course already keeps these files separate.

## Change a course icon

Replace a file in [public/islands](public/islands) and preserve its view box, transparent background and filename. Its gradients and colors are inside the SVG. [art/islands.json](art/islands.json) maps phrase IDs to the illustrations beside phrase headings. [art/lessons.json](art/lessons.json) maps Notes, Groove and Performance to their own SVGs. Changing the artwork leaves progress intact. The path, focus, progress and responsive layout live in [Islands.tsx](src/components/Islands.tsx) and [islands.css](src/components/islands.css).

## Change playback or grading

| Change | Where to look |
| --- | --- |
| Groove, attacks, backing pattern | [arrangement.ts](src/audio/arrangement.ts) |
| Instrument samples, dynamics, alternate takes | [sampleBand.ts](src/audio/sampleBand.ts) and [sample credits](public/band/LICENSE.txt) |
| Stage flow, cue scheduling, hold duration and pass percentage | [earSession.ts](src/audio/earSession.ts) |
| Pitch tolerance and octave hints | [echoJamEngine.ts](src/utils/echoJamEngine.ts) and [staff.ts](src/config/staff.ts) |
| Timing windows and attack matching | [phraseCoach.ts](src/utils/phraseCoach.ts) |
| Browser and desktop pitch tracking | [pitchDetector.ts](src/dsp/pitchDetector.ts) and [MpmPitchEngine.cs](bridge/MpmPitchEngine.cs) |
| Input choice, browser routing and Windows monitoring | [useAudioEngine.ts](src/hooks/useAudioEngine.ts), [output.ts](src/audio/output.ts) and [MonitorMirror.cs](bridge/MonitorMirror.cs) |

Notes currently requires 55 ms of stable pitch, ignoring the tempo. Silence or a gap longer than 100 ms breaks the hold. Timed lessons require beat one plus 85% correct notes. The player gets three full takes before the controls offer another set on the same stage. Each passed step is saved immediately. Changing the older course's star thresholds will not change this rule. Keep the detector independent of the expected note. Tune on multiple guitar tones and check wrong notes as well as hits.

## Check a change

Use Node 24 and install dependencies with `npm ci`. Run `npm test`, `npm run lint` and `npm run build`. Check the test summary for skipped audio tests. They need the binary from ffmpeg-static or a local executable specified by `FFMPEG_BIN`. The [recording tests](checks/samplePlayback.test.ts) exercise clean guitar samples at the song tempo and an overtone-heavy alternate take at two capture rates.

Run `npm run preview` and check a narrow phone and a desktop viewport. Export the course, import it again, reload and play the same step. Confirm hint playback, a wrong note followed by recovery, downbeat retries, a box-free Performance and the saved next step. For Windows packaging and input setup see the [README](README.md). Test the physical microphone and interface separately with headphones. A simulated input cannot measure room noise or monitoring delay.
