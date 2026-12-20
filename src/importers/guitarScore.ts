import { STRING_OPEN_MIDI, type CourseTabNote, type GuitarCourse } from '../data/guitarCourses.ts';
import { midiToNoteLabel } from '../utils/noteFromFrequency.ts';

export const MAX_SCORE_BYTES = 2 * 1024 * 1024;
const steps: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const qualities: Record<string, string> = {
  major: '',
  minor: 'm',
  dominant: '7',
  'major-seventh': 'maj7',
  'minor-seventh': 'm7',
  power: '5',
};

function children(el: Element, name?: string) {
  return Array.from(el.childNodes).filter(
    (n): n is Element => n.nodeType === 1 && (!name || (n as Element).localName === name),
  );
}
function first(el: Element, name: string) {
  return el.getElementsByTagNameNS('*', name).item(0);
}
function value(el: Element, name: string, fallback = '') {
  return first(el, name)?.textContent?.trim() ?? fallback;
}
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message);
}
function number(text: string, label: string) {
  const n = Number(text);
  check(text && Number.isFinite(n), 'Missing or invalid ' + label + '.');
  return n;
}
function pitch(el: Element, prefix = '') {
  const step = value(el, prefix + 'step');
  const alter = number(value(el, prefix + 'alter', '0'), 'accidental');
  check(
    /^[A-G]$/.test(step) && Number.isInteger(alter) && Math.abs(alter) <= 2,
    'Use pitches A–G with whole-semitone accidentals.',
  );
  return steps[step] + alter;
}
function fingering(el: Element, midi: number, previous: number) {
  const string = value(el, 'string');
  const fret = value(el, 'fret');
  const choices = ([1, 2, 3, 4, 5, 6] as const)
    .map((stringNum) => {
      const f = midi - STRING_OPEN_MIDI[stringNum];
      return { stringNum, fret: f, cost: Math.abs(previous - f) + 0.3 * f };
    })
    .filter(
      (p) =>
        p.fret >= 0 && p.fret <= 24 && (!string || +string === p.stringNum) && (!fret || +fret === p.fret),
    );
  check(choices.length, 'Check the string, fret and sounding octave. Standard tuning supports E2–E6.');
  const { stringNum, fret: position } = choices.sort((a, b) => a.cost - b.cost)[0];
  return { stringNum, fret: position };
}

// The DOM stays in memory only. Selecting a different part never merges its clock with the first.
export function openGuitarScore(xml: string, fallback = 'Imported riff') {
  check(xml.length <= MAX_SCORE_BYTES, 'Use a MusicXML file under 2 MB.');
  check(!/<!ENTITY/i.test(xml), 'XML entities are not supported.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  check(
    root && root.localName === 'score-partwise' && !first(root, 'parsererror'),
    'Open an uncompressed score-partwise .musicxml or .xml file.',
  );
  const parts = children(root, 'part');
  check(parts.length, 'There are no instrument parts in this score.');
  const list = children(root, 'part-list')[0];
  const title = value(root, 'work-title') || value(root, 'movement-title') || fallback;
  const names = parts.map((part, i) => {
    const entry =
      list && children(list, 'score-part').find((p) => p.getAttribute('id') === part.getAttribute('id'));
    return (entry && value(entry, 'part-name')) || 'Part ' + (i + 1);
  });
  return {
    title,
    names,
    read(index: number): GuitarCourse {
      const part = parts[index];
      check(part, 'Select a melody part.');
      const bars = children(part, 'measure');
      check(bars.length && bars.length <= 512, 'Choose a score with 1–512 measures.');
      const tempos = Array.from(part.getElementsByTagNameNS('*', 'sound'))
        .filter((s) => s.hasAttribute('tempo'))
        .map((s) => number(s.getAttribute('tempo')!, 'tempo'));
      const tempo = tempos[0] ?? Number(first(root, 'sound')?.getAttribute('tempo') || 84);
      check(
        tempo >= 40 && tempo <= 200 && tempos.every((t) => t === tempo),
        'Use one tempo between 40 and 200 BPM.',
      );
      const notes: CourseTabNote[] = [];
      const barChords: string[] = [];
      let divisions = 1,
        transpose = 0,
        previous = 3,
        chord = '',
        tied = false;
      for (const [i, bar] of bars.entries()) {
        try {
          check(!first(bar, 'repeat') && !first(bar, 'ending'), 'Expand repeats before importing.');
          let beat = 0,
            half = '';
          for (const el of children(bar)) {
            const tag = el.localName;
            if (tag === 'attributes') {
              divisions = number(value(el, 'divisions', String(divisions)), 'divisions');
              check(
                divisions > 0 && value(el, 'beats', '4') === '4' && value(el, 'beat-type', '4') === '4',
                'Use 4/4 time with positive divisions.',
              );
              const tr = first(el, 'transpose');
              if (tr)
                transpose =
                  number(value(tr, 'chromatic', '0'), 'transpose') +
                  12 * number(value(tr, 'octave-change', '0'), 'octave');
              else if (first(el, 'clef-octave-change'))
                transpose = 12 * number(value(el, 'clef-octave-change'), 'clef octave');
              continue;
            }
            check(tag !== 'backup' && tag !== 'forward', 'Export a single melody voice with explicit rests.');
            if (tag === 'harmony') {
              const kind = value(el, 'kind');
              check(
                Object.prototype.hasOwnProperty.call(qualities, kind) &&
                  !first(el, 'bass') &&
                  !first(el, 'degree'),
                'Use major, minor, dominant 7, maj7, m7 or power chords.',
              );
              const at = beat + number(value(el, 'offset', '0'), 'chord offset') / divisions;
              check(at === 0 || at === 2, 'Place chord changes on beat 1 or 3.');
              const name = midiToNoteLabel(60 + pitch(el, 'root-'))!.slice(0, -1) + qualities[kind];
              if (at === 0) chord = name;
              else half = name;
              continue;
            }
            if (tag !== 'note') continue;
            check(
              !first(el, 'chord') && !first(el, 'grace') && !first(el, 'unpitched'),
              'Choose a single-note melody without grace notes.',
            );
            const duration = number(value(el, 'duration'), 'duration') / divisions;
            check(
              duration >= 0.125 && beat + duration <= 4.00001,
              'Use notes of at least a 32nd and no more than four beats per bar.',
            );
            const startBeat = i * 4 + beat;
            beat += duration;
            if (first(el, 'rest')) {
              check(!tied, 'A tie cannot continue into a rest.');
              continue;
            }
            const midi = 12 * (number(value(el, 'octave'), 'octave') + 1) + pitch(el) + transpose;
            check(Number.isInteger(midi) && midi >= 40 && midi <= 88, 'Sounding pitches must be E2–E6.');
            // MusicXML specifies the fretted pitch. Match the bend's destination,
            // but retain the original position for the player's hand and tab.
            const halfBend =
              !!first(el, 'bend') &&
              value(el, 'bend-alter') === '1' &&
              !first(el, 'release') &&
              !first(el, 'pre-bend');
            check(!halfBend || midi < 88, 'The bent pitch must be in the E2–E6 range.');
            const label = midiToNoteLabel(midi + (halfBend ? 1 : 0))!;
            const tie = (type: string) => children(el, 'tie').some((t) => t.getAttribute('type') === type);
            check(tied === tie('stop'), 'Check the start and end of each tie.');
            if (tied) {
              const last = notes[notes.length - 1];
              check(last.label === label, 'Tied notes must have the same pitch.');
              last.durationBeats += duration;
            } else {
              const pos = fingering(el, midi, previous);
              previous = pos.fret;
              const tech = halfBend
                ? 'half-bend'
                : first(el, 'bend') && value(el, 'bend-alter') === '2' && first(el, 'release')
                  ? 'bend-release'
                  : first(el, 'slide')?.getAttribute('type') === 'stop'
                    ? 'slide'
                    : first(el, 'hammer-on')?.getAttribute('type') === 'stop'
                      ? 'hammer'
                      : value(el, 'other-technical') === 'vibrato'
                        ? 'vibrato'
                        : undefined;
              notes.push({
                id: 'n' + notes.length,
                ...pos,
                label,
                tech,
                startBeat,
                durationBeats: duration,
                bar: i + 1,
                beatInBar: startBeat - i * 4,
                isAnchor: startBeat % 1 === 0,
              });
            }
            tied = tie('start');
          }
          check(Math.abs(4 - beat) < 0.00001, 'Fill all four beats. Use rests for missing time or pickups.');
          const anchor = notes.find((n) => n.bar === i + 1);
          // No chord symbol: use the first pitch as a bass pedal and omit the third.
          const base = chord || (anchor?.label.slice(0, -1) || '') + (anchor ? '5' : '');
          barChords.push(half ? base + ' / ' + half : base);
          if (half) chord = half;
        } catch (err) {
          throw new Error('Bar ' + (i + 1) + ' · ' + (err as Error).message);
        }
      }
      check(!tied && notes.length, tied ? 'Unfinished tie at the end.' : 'This part contains only rests.');
      const conductor = children(parts[0], 'measure');
      const labels = bars.flatMap((bar, i) => {
        const name = value(bar, 'rehearsal') || (conductor[i] && value(conductor[i], 'rehearsal'));
        return name ? [{ name, first: i + 1 }] : [];
      });
      const sections = labels.map((s, i) => ({ ...s, last: (labels[i + 1]?.first ?? bars.length + 1) - 1 }));
      return {
        id: 'xml-' + Date.now() + '-' + index,
        title,
        subtitle: names[index],
        sections,
        chapterId: 'midnight-blues',
        order: 0,
        styleLabel: 'MusicXML',
        keySignature: '',
        tempoBpm: Math.round(tempo),
        beatsPerBar: 4,
        totalBars: bars.length,
        notes,
        barChords,
        defaultGroove: 'soul-rock',
      };
    },
  };
}
