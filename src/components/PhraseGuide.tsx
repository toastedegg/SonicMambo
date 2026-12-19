import { midiToNoteLabel, noteLabelToMidi } from '../utils/noteFromFrequency';
import { useMemo } from 'react';
import type { GuitarCourse } from '../data/guitarCourses';
import { lead, soloCourse } from '../data/leadCourse';
import type { View } from '../audio/earSession';
import type { Region } from './SpectraPanels';
import { sequence, passage } from '../utils/phraseCoach';

const strings = ['', 'High E', 'B string', 'G string', 'D string', 'A string', 'Low E'];
const pitch = (name: string) => name.replace(/-?\d+$/, '').replace('#', '♯');
const meaning: Record<string, string> = {
  '✓': 'Matched',
  '↑': 'Try higher',
  '↓': 'Try lower',
  '◷': 'Check timing',
  '•': 'Hold it',
  '–': 'Unclear',
};

export function PhraseGuide({
  course,
  region,
  view,
  listen,
}: {
  course: GuitarCourse;
  region: Region;
  view: View;
  listen: () => void;
}) {
  const { first, last, mode } = region;
  const notes = useMemo(
    () =>
      view.notes ??
      (mode === 'learn'
        ? sequence(course, first, last)[view.round]?.notes
        : passage(course, first, last).notes) ??
      [],
    [view.notes, view.round, mode, course, first, last],
  );
  const firstNote = notes[0];
  if (!firstNote) return null;
  const bend = firstNote.tech === 'half-bend';
  const highRun = course === soloCourse || course === lead[0] || course === lead[2];
  const modeName = highRun ? 'E Dorian' : course === lead[1] ? 'E minor pentatonic' : '';
  const start =
    (bend ? pitch(midiToNoteLabel(noteLabelToMidi(firstNote.label)! - 1)!) + ' ↗ ' : '') +
    pitch(firstNote.label);
  const end = pitch(notes[notes.length - 1].label);
  // Keep endpoints in place. For unusually long imports, page by the
  // player's progress, never by an approaching beat.
  const marks = view.marks ?? '';
  const answered = marks.trimEnd().length;
  const length = notes.length;
  const index = Math.min(length - 1, view.active ?? Math.max(0, answered - 1));
  const offset = length > 16 ? Math.floor(index / 12) * 12 : 0;
  const slots = length > 16 ? notes.slice(offset, offset + 12) : notes;
  return (
    <div className="phrase-guide">
      <div className="anchors">
        {modeName && (
          <>
            <span>{modeName}</span> ·{' '}
          </>
        )}
        {strings[firstNote.stringNum]} · {firstNote.fret ? 'fret ' + firstNote.fret : 'open'}
        {bend ? ' · ½ bend' : ''}
      </div>
      <div
        className={'note-row' + (slots.length > 8 ? ' compact' : '')}
        role="group"
        aria-label={'Start on ' + start + ', land on ' + end}
      >
        {slots.map((n, i) => {
          const position = offset + i;
          const label = position === 0 ? start : position === length - 1 ? end : '';
          const mark = marks[position]?.trim();
          const active = view.phase === 'find' && view.active === position;
          return (
            <span
              key={n.id}
              className={'note-slot' + (label ? ' endpoint' : '') + (bend && !position ? ' bent' : '')}
              data-state={mark || undefined}
              aria-current={active ? 'step' : undefined}
              role={active ? undefined : 'img'}
              aria-label={['Note ' + (position + 1), label, meaning[mark]].filter(Boolean).join(' · ')}
            >
              {active && (
                <button
                  className="hear-target"
                  onClick={listen}
                  title="Hear this note (H)"
                  aria-label={'Hear note ' + (position + 1) + (label ? ' · ' + label : '')}
                />
              )}
              {label || mark}
              {mark && label && <sup>{mark}</sup>}
            </span>
          );
        })}
      </div>
      {length > 16 && (
        <small>
          {offset + 1}–{offset + slots.length} of {length} · {start} to {end}
        </small>
      )}
    </div>
  );
}
