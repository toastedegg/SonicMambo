import { useMemo } from 'react';
import type { CourseTabNote, GuitarCourse } from '../data/guitarCourses';
import { noteLabelToMidi } from '../utils/noteFromFrequency';

// Static study edition of the coupled notation and TAB engraving, in one- or two-bar systems.
const SVG_W = 1280;
const SYS_SVG_H = 312;
const SYSTEM_LEFT = 24;
const MARGIN_LEFT = 112;
const MARGIN_RIGHT = 28;
const BEAT_INSET = 24; // Crisp gap after each barline; pure linear x = MARGIN_LEFT + BEAT_INSET + beat * beatWidth!

const TAB_STRINGS = ['e', 'B', 'G', 'D', 'A', 'E'] as const;

const STEP_BY_SEMITONE = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6] as const;
const SHARP_SEMITONES = [
  false,
  true,
  false,
  true,
  false,
  false,
  true,
  false,
  true,
  false,
  true,
  false,
] as const;

type NoteDurationKind = 'whole' | 'half' | 'quarter' | 'eighth' | 'sixteenth';

interface RhythmSpec {
  kind: NoteDurationKind;
  hollow: boolean;
  hasStem: boolean;
  beamCount: 0 | 1 | 2;
  dotted: boolean;
}

interface LaidOutScoreNote {
  note: CourseTabNote;
  midi: number;
  isSharp: boolean;
  x: number;
  staffY: number;
  tabY: number;
  rhythm: RhythmSpec;
}

interface StemAssignment {
  stemDown: boolean;
  stemX: number;
  tipY: number;
  beamed: boolean;
}

interface SlantedBeamSegment {
  key: string;
  points: string;
  fill: string;
  opacity: number;
}

interface TabBeamSegment {
  key: string;
  x1: number;
  x2: number;
  y: number;
  height: number;
  fill: string;
  opacity: number;
}

interface VerticalMetrics {
  svgH: number;
  barHeaderY: number;
  staffTop: number;
  staffGap: number;
  staffBottom: number;
  tabTop: number;
  tabGap: number;
  tabBottom: number;
  tabStemTop: number;
  tabStemBottom: number;
}

const STACKED_METRICS: VerticalMetrics = {
  svgH: SYS_SVG_H,
  barHeaderY: 18,
  staffTop: 70,
  staffGap: 14,
  staffBottom: 70 + 14 * 4, // 126
  tabTop: 170,
  tabGap: 17,
  tabBottom: 170 + 17 * 5, // 255
  tabStemTop: 266,
  tabStemBottom: 286,
};

// More ledger-line clearance for high-register lead and open bass strings.
const STUDY_METRICS: VerticalMetrics = {
  ...STACKED_METRICS,
  staffTop: 99,
  staffBottom: 155,
  tabTop: 222,
  tabBottom: 307,
  tabStemTop: 318,
  tabStemBottom: 338,
  svgH: 356,
};

function classifyNoteRhythm(durationBeats: number): RhythmSpec {
  if (durationBeats >= 3.75) {
    return { kind: 'whole', hollow: true, hasStem: false, beamCount: 0, dotted: false };
  }
  if (durationBeats >= 2.75) {
    return { kind: 'half', hollow: true, hasStem: true, beamCount: 0, dotted: true };
  }
  if (durationBeats >= 1.85) {
    return {
      kind: 'half',
      hollow: true,
      hasStem: true,
      beamCount: 0,
      dotted: durationBeats >= 2.35,
    };
  }
  if (durationBeats >= 1.38) {
    return { kind: 'quarter', hollow: false, hasStem: true, beamCount: 0, dotted: true };
  }
  if (durationBeats >= 0.86) {
    return { kind: 'quarter', hollow: false, hasStem: true, beamCount: 0, dotted: false };
  }
  if (durationBeats >= 0.68) {
    return { kind: 'eighth', hollow: false, hasStem: true, beamCount: 1, dotted: true };
  }
  if (durationBeats >= 0.36) {
    return { kind: 'eighth', hollow: false, hasStem: true, beamCount: 1, dotted: false };
  }
  return { kind: 'sixteenth', hollow: false, hasStem: true, beamCount: 2, dotted: false };
}

function midiToDiatonic(midi: number): { step: number; isSharp: boolean } {
  const r = Math.round(midi);
  const oct = Math.floor(r / 12) - 1;
  const semi = ((r % 12) + 12) % 12;
  return {
    step: (oct + 1) * 7 + STEP_BY_SEMITONE[semi],
    isSharp: SHARP_SEMITONES[semi],
  };
}

const E3_STEP = midiToDiatonic(52).step;

function midiToStaffY(midi: number, m: VerticalMetrics): number {
  const { step } = midiToDiatonic(midi);
  const y = m.staffBottom - (step - E3_STEP) * (m.staffGap / 2);
  if (m === STUDY_METRICS) return y;
  return Math.max(m.staffTop - m.staffGap * 2.5, Math.min(m.staffBottom + m.staffGap * 2, y));
}

function stringToTabY(stringNum: 1 | 2 | 3 | 4 | 5 | 6, m: VerticalMetrics): number {
  return m.tabTop + (stringNum - 1) * m.tabGap;
}

/**
 * Pure 100.0% linear beat -> SVG X coordinate across a system of `barCount` bars:
 * - Measure `b` left barline sits at `MARGIN_LEFT + b * barWidth`
 * - Closing right barline sits at `SVG_W - MARGIN_RIGHT` (`=== MARGIN_LEFT + BEAT_INSET + totalBeats * beatWidth`)
 * - `dx / d(beat)` is a strict constant (`beatWidth`) everywhere from beat `0` to `totalBeats` — ZERO barline jumps!
 */
function createLinearSystemGeometry(barCount: number, beatsPerBar: number, width = SVG_W) {
  const usableW = width - MARGIN_LEFT - MARGIN_RIGHT - BEAT_INSET;
  const barWidth = usableW / Math.max(1, barCount);
  const beatWidth = barWidth / Math.max(1, beatsPerBar);
  const beatInSystemToX = (beatInSystem: number): number =>
    MARGIN_LEFT + BEAT_INSET + beatInSystem * beatWidth;
  return { barWidth, beatWidth, beatInSystemToX };
}

function buildSmoothContourPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[i];
    const p1 = points[i + 1];
    const cx = (p0.x + p1.x) * 0.5;
    d += ` C ${cx.toFixed(1)} ${p0.y.toFixed(1)}, ${cx.toFixed(1)} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`;
  }
  return d;
}

function buildVibratoWavePath(startX: number, y: number, length: number): string {
  const cycles = Math.max(3, Math.floor(length / 10));
  let d = `M ${startX.toFixed(1)} ${y.toFixed(1)}`;
  for (let i = 0; i < cycles; i += 1) {
    const x1 = startX + i * 10 + 2.5;
    const x2 = startX + i * 10 + 5;
    const x3 = startX + i * 10 + 7.5;
    const x4 = startX + (i + 1) * 10;
    d += ` Q ${x1.toFixed(1)} ${(y - 2.9).toFixed(1)}, ${x2.toFixed(1)} ${y.toFixed(1)} Q ${x3.toFixed(1)} ${(y + 2.9).toFixed(1)}, ${x4.toFixed(1)} ${y.toFixed(1)}`;
  }
  return d;
}

function buildMusicalFlagPath(stemX: number, tipY: number, stemDown: boolean, flagIndex: number): string {
  if (!stemDown) {
    const y0 = tipY + flagIndex * 7;
    return [
      `M ${stemX.toFixed(1)} ${y0.toFixed(1)}`,
      `C ${(stemX + 5.8).toFixed(1)} ${(y0 + 3.2).toFixed(1)}, ${(stemX + 12).toFixed(1)} ${(y0 + 8.8).toFixed(1)}, ${(stemX + 8.8).toFixed(1)} ${(y0 + 17).toFixed(1)}`,
      `C ${(stemX + 10.2).toFixed(1)} ${(y0 + 10.6).toFixed(1)}, ${(stemX + 5.0).toFixed(1)} ${(y0 + 6.2).toFixed(1)}, ${stemX.toFixed(1)} ${(y0 + 4.2).toFixed(1)}`,
      'Z',
    ].join(' ');
  }
  const y0 = tipY - flagIndex * 7;
  return [
    `M ${stemX.toFixed(1)} ${y0.toFixed(1)}`,
    `C ${(stemX + 5.8).toFixed(1)} ${(y0 - 3.2).toFixed(1)}, ${(stemX + 12).toFixed(1)} ${(y0 - 8.8).toFixed(1)}, ${(stemX + 8.8).toFixed(1)} ${(y0 - 17).toFixed(1)}`,
    `C ${(stemX + 10.2).toFixed(1)} ${(y0 - 10.6).toFixed(1)}, ${(stemX + 5.0).toFixed(1)} ${(y0 - 6.2).toFixed(1)}, ${stemX.toFixed(1)} ${(y0 - 4.2).toFixed(1)}`,
    'Z',
  ].join(' ');
}

function makeBeamPolygon(x1: number, y1: number, x2: number, y2: number, inwardThickness: number): string {
  return `${x1.toFixed(2)},${y1.toFixed(2)} ${x2.toFixed(2)},${y2.toFixed(2)} ${x2.toFixed(2)},${(y2 + inwardThickness).toFixed(2)} ${x1.toFixed(2)},${(y1 + inwardThickness).toFixed(2)}`;
}

interface CoupledSystemSvgProps {
  width?: number;
  course: GuitarCourse;
  startBar: number;
  barCount: number;
  metrics: VerticalMetrics;
  isFinalSystemOfPiece: boolean;
  onSelectBar?: (barNumber: number) => void;
}

function CoupledSystemSvg({
  width = SVG_W,
  course,
  startBar,
  barCount,
  metrics: m,
  isFinalSystemOfPiece,
  onSelectBar,
}: CoupledSystemSvgProps) {
  const endBar = Math.min(course.totalBars, startBar + barCount - 1);
  const actualBars = Math.max(1, endBar - startBar + 1);
  const systemStartBeat = (startBar - 1) * course.beatsPerBar;
  const { barWidth, beatWidth, beatInSystemToX } = useMemo(
    () => createLinearSystemGeometry(barCount, course.beatsPerBar, width),
    [barCount, course.beatsPerBar, width],
  );

  const laidOutNotes: ReadonlyArray<LaidOutScoreNote> = useMemo(() => {
    return course.notes
      .filter((n) => n.bar >= startBar && n.bar <= endBar)
      .map((n) => {
        const midi = noteLabelToMidi(n.label) ?? 64;
        const { isSharp } = midiToDiatonic(midi);
        const x = beatInSystemToX(n.startBeat - systemStartBeat);
        const staffY = midiToStaffY(midi, m);
        const tabY = stringToTabY(n.stringNum, m);
        const rhythm = classifyNoteRhythm(n.durationBeats);
        return { note: n, midi, isSharp, x, staffY, tabY, rhythm };
      });
  }, [beatInSystemToX, course.notes, endBar, m, startBar, systemStartBeat]);

  const contourPath = useMemo(
    () => buildSmoothContourPath(laidOutNotes.map((item) => ({ x: item.x, y: item.staffY }))),
    [laidOutNotes],
  );

  const stemLen = 29,
    minClearance = 23;
  const rhythmLayout = useMemo(() => {
    const stemsById: Record<string, StemAssignment> = {};
    const staffBeams: SlantedBeamSegment[] = [];
    const tabBeams: TabBeamSegment[] = [];

    const halfBarSize = course.beatsPerBar === 4 ? 2 : 1;
    const canBeamTogether = (a: LaidOutScoreNote, b: LaidOutScoreNote): boolean => {
      if (a.rhythm.beamCount < 1 || b.rhythm.beamCount < 1) return false;
      if (a.note.bar !== b.note.bar) return false;
      const groupA = Math.floor((a.note.beatInBar + 0.001) / halfBarSize);
      const groupB = Math.floor((b.note.beatInBar + 0.001) / halfBarSize);
      if (groupA !== groupB) return false;
      const endA = a.note.startBeat + a.note.durationBeats;
      return Math.abs(b.note.startBeat - endA) <= 0.22;
    };

    let idx = 0;
    while (idx < laidOutNotes.length) {
      const first = laidOutNotes[idx];
      if (first.rhythm.beamCount >= 1) {
        const group: LaidOutScoreNote[] = [first];
        while (
          idx + 1 < laidOutNotes.length &&
          canBeamTogether(group[group.length - 1], laidOutNotes[idx + 1]) &&
          group.length < 4
        ) {
          idx += 1;
          group.push(laidOutNotes[idx]);
        }

        if (group.length >= 2) {
          const avgStaffY = group.reduce((sum, n) => sum + n.staffY, 0) / group.length;
          const stemDown = avgStaffY <= m.staffTop + m.staffGap * 2;
          const stemOffset = stemDown ? -6.1 : 6.1;

          const firstX = group[0].x + stemOffset;
          const lastX = group[group.length - 1].x + stemOffset;
          const spanX = Math.max(1, lastX - firstX);

          const idealFirstY = stemDown ? group[0].staffY + stemLen : group[0].staffY - stemLen;
          const rawDeltaY = group[group.length - 1].staffY - group[0].staffY;
          const clampedDeltaY = Math.max(-10, Math.min(10, rawDeltaY * 0.45));
          let y1 = idealFirstY;
          let y2 = idealFirstY + clampedDeltaY;

          for (const member of group) {
            const mx = member.x + stemOffset;
            const t = (mx - firstX) / spanX;
            const beamY = y1 + (y2 - y1) * t;
            if (stemDown) {
              const needed = member.staffY + minClearance - beamY;
              if (needed > 0) {
                y1 += needed;
                y2 += needed;
              }
            } else {
              const needed = beamY - (member.staffY - minClearance);
              if (needed > 0) {
                y1 -= needed;
                y2 -= needed;
              }
            }
          }

          const beamYAt = (sx: number): number => y1 + (y2 - y1) * ((sx - firstX) / spanX);

          const groupFill = '#121212';
          const groupOpacity = 1;

          const inwardPrimary = stemDown ? -3.9 : 3.9;
          staffBeams.push({
            key: `sb1-${group[0].note.id}`,
            points: makeBeamPolygon(firstX, y1, lastX, y2, inwardPrimary),
            fill: groupFill,
            opacity: groupOpacity,
          });

          tabBeams.push({
            key: `tb1-${group[0].note.id}`,
            x1: group[0].x,
            x2: group[group.length - 1].x,
            y: m.tabStemBottom - 3.4,
            height: 3.4,
            fill: groupFill,
            opacity: groupOpacity,
          });

          const secondOffset = stemDown ? -6.3 : 6.3;
          const inwardSecondary = stemDown ? -3.3 : 3.3;

          for (let g = 0; g < group.length; g += 1) {
            const cur = group[g];
            const sx = cur.x + stemOffset;
            stemsById[cur.note.id] = {
              stemDown,
              stemX: sx,
              tipY: beamYAt(sx),
              beamed: true,
            };

            if (cur.rhythm.beamCount >= 2) {
              const next = group[g + 1];
              const prev = group[g - 1];
              if (next && next.rhythm.beamCount >= 2) {
                const nx = next.x + stemOffset;
                staffBeams.push({
                  key: `sb2-${cur.note.id}-${next.note.id}`,
                  points: makeBeamPolygon(
                    sx,
                    beamYAt(sx) + secondOffset,
                    nx,
                    beamYAt(nx) + secondOffset,
                    inwardSecondary,
                  ),
                  fill: groupFill,
                  opacity: groupOpacity,
                });
                tabBeams.push({
                  key: `tb2-${cur.note.id}-${next.note.id}`,
                  x1: cur.x,
                  x2: next.x,
                  y: m.tabStemBottom - 8.8,
                  height: 3.0,
                  fill: groupFill,
                  opacity: groupOpacity,
                });
              } else if (!prev || prev.rhythm.beamCount < 2) {
                const stubDir = g === group.length - 1 ? -1 : 1;
                const stubX = sx + stubDir * 12;
                const xStart = Math.min(sx, stubX);
                const xEnd = Math.max(sx, stubX);
                staffBeams.push({
                  key: `sb2-stub-${cur.note.id}`,
                  points: makeBeamPolygon(
                    xStart,
                    beamYAt(xStart) + secondOffset,
                    xEnd,
                    beamYAt(xEnd) + secondOffset,
                    inwardSecondary,
                  ),
                  fill: groupFill,
                  opacity: groupOpacity,
                });
                const tabStubX1 = Math.min(cur.x, cur.x + stubDir * 12);
                const tabStubX2 = Math.max(cur.x, cur.x + stubDir * 12);
                tabBeams.push({
                  key: `tb2-stub-${cur.note.id}`,
                  x1: tabStubX1,
                  x2: tabStubX2,
                  y: m.tabStemBottom - 8.8,
                  height: 3.0,
                  fill: groupFill,
                  opacity: groupOpacity,
                });
              }
            }
          }

          idx += 1;
          continue;
        }
      }

      const stemDown = first.staffY <= m.staffTop + m.staffGap * 2;
      const stemX = stemDown ? first.x - 6.1 : first.x + 6.1;
      const tipY = stemDown ? first.staffY + stemLen : first.staffY - stemLen;
      stemsById[first.note.id] = {
        stemDown,
        stemX,
        tipY,
        beamed: false,
      };
      idx += 1;
    }

    return { stemsById, staffBeams, tabBeams };
  }, [course.beatsPerBar, laidOutNotes, m, minClearance, stemLen]);
  const rightBarlineX = width - MARGIN_RIGHT;

  return (
    <svg
      viewBox={`0 0 ${width} ${m.svgH}`}
      preserveAspectRatio="xMidYMid meet"
      className="w-full h-full max-h-full block select-none"
      role="img"
      aria-label={`Coupled staff and TAB bars ${startBar} to ${endBar}`}
    >
      {/* Coupled Left Grand-System Brace */}
      <line
        x1={SYSTEM_LEFT}
        y1={m.staffTop}
        x2={SYSTEM_LEFT}
        y2={m.tabBottom}
        stroke="#121212"
        strokeWidth="2.5"
      />

      {/* Measure Columns, Linear Beat Grid Ticks, & Clickable BAR + Chord Headings */}
      {Array.from({ length: actualBars }, (_, idx) => {
        const barNum = startBar + idx;
        const bx = MARGIN_LEFT + idx * barWidth;
        return (
          <g key={`bar-${barNum}`}>
            {/* Shared Vertical Measure Barline */}
            <line
              x1={bx}
              y1={m.staffTop}
              x2={bx}
              y2={m.staffBottom}
              stroke="#121212"
              strokeWidth={idx === 0 ? 1.8 : 1.25}
              opacity={idx === 0 ? 0.85 : 0.5}
            />
            <line
              x1={bx}
              y1={m.tabTop}
              x2={bx}
              y2={m.tabBottom}
              stroke="#121212"
              strokeWidth={idx === 0 ? 1.8 : 1.25}
              opacity={idx === 0 ? 0.85 : 0.5}
            />
            <line
              x1={bx}
              y1={m.staffBottom}
              x2={bx}
              y2={m.tabTop}
              stroke="#121212"
              strokeWidth="0.85"
              strokeDasharray="3 4"
              opacity="0.18"
            />

            {/* Pure Linear Beat Subdivision Ticks (1 · 2 · 3 · 4) */}
            {Array.from({ length: course.beatsPerBar }, (__, beatIdx) => {
              const beatX = beatInSystemToX(idx * course.beatsPerBar + beatIdx);
              return (
                <g key={`bt-${barNum}-${beatIdx}`} opacity="0.36">
                  <line
                    x1={beatX}
                    y1={m.tabTop - 11}
                    x2={beatX}
                    y2={m.tabTop - 5}
                    stroke="#57534A"
                    strokeWidth="1"
                  />
                  <text
                    x={beatX}
                    y={m.tabTop - 13.5}
                    textAnchor="middle"
                    fontFamily="Space Mono, monospace"
                    fontWeight="700"
                    fontSize="8.5"
                    fill="#57534A"
                  >
                    {beatIdx + 1}
                  </text>
                  {/* Subtle full-height beat hairline for crystal-clear linear rhythm spacing */}
                  {beatIdx > 0 && (
                    <line
                      x1={beatX - beatWidth * 0.0}
                      y1={m.staffTop}
                      x2={beatX}
                      y2={m.tabBottom}
                      stroke="#121212"
                      strokeWidth="0.6"
                      strokeDasharray="2 5"
                      opacity="0.14"
                    />
                  )}
                </g>
              );
            })}

            {/* Clickable Engraved Bar & Chord Heading */}
            <g
              className={onSelectBar ? 'cursor-pointer' : undefined}
              onClick={onSelectBar ? () => onSelectBar(barNum) : undefined}
              role={onSelectBar ? 'button' : undefined}
              tabIndex={onSelectBar ? 0 : undefined}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectBar?.(barNum);
                }
              }}
            >
              <rect x={bx + 6} y={m.barHeaderY - 16} width={150} height={24} rx="5" fill="transparent" />
              <text
                x={bx + 10}
                y={m.barHeaderY}
                fill="#57534A"
                fontFamily="Space Mono, monospace"
                fontWeight="700"
                fontSize="10.5"
                letterSpacing="0.06em"
              >
                BAR {String(barNum).padStart(2, '0')}
              </text>
              <text
                x={bx + 66}
                y={m.barHeaderY + 1}
                fill="#121212"
                fontFamily="Syne, sans-serif"
                fontWeight="800"
                fontSize="16.5"
              >
                {course.barChords[barNum - 1] ?? ''}
              </text>
            </g>
          </g>
        );
      })}

      {/* System Right Barline (Single barline on intermediate systems; Double barline on piece end) */}
      {isFinalSystemOfPiece ? (
        <>
          <line
            x1={rightBarlineX - 5}
            y1={m.staffTop}
            x2={rightBarlineX - 5}
            y2={m.staffBottom}
            stroke="#121212"
            strokeWidth="1.2"
            opacity="0.7"
          />
          <line
            x1={rightBarlineX}
            y1={m.staffTop}
            x2={rightBarlineX}
            y2={m.staffBottom}
            stroke="#121212"
            strokeWidth="3"
            opacity="0.9"
          />
          <line
            x1={rightBarlineX - 5}
            y1={m.tabTop}
            x2={rightBarlineX - 5}
            y2={m.tabBottom}
            stroke="#121212"
            strokeWidth="1.2"
            opacity="0.7"
          />
          <line
            x1={rightBarlineX}
            y1={m.tabTop}
            x2={rightBarlineX}
            y2={m.tabBottom}
            stroke="#121212"
            strokeWidth="3"
            opacity="0.9"
          />
        </>
      ) : (
        <>
          <line
            x1={rightBarlineX}
            y1={m.staffTop}
            x2={rightBarlineX}
            y2={m.staffBottom}
            stroke="#121212"
            strokeWidth="1.5"
            opacity="0.7"
          />
          <line
            x1={rightBarlineX}
            y1={m.tabTop}
            x2={rightBarlineX}
            y2={m.tabBottom}
            stroke="#121212"
            strokeWidth="1.5"
            opacity="0.7"
          />
        </>
      )}

      {/* ── TOP SYSTEM: 5-LINE TREBLE STAFF ── */}
      {[0, 1, 2, 3, 4].map((lineIdx) => {
        const y = m.staffTop + lineIdx * m.staffGap;
        return (
          <line
            key={`st-${lineIdx}`}
            x1={SYSTEM_LEFT}
            y1={y}
            x2={rightBarlineX}
            y2={y}
            stroke="#121212"
            strokeWidth="1.15"
            opacity="0.48"
          />
        );
      })}

      {/* Treble Clef + Stacked Time Signature (`4/4`) */}
      <text
        x={SYSTEM_LEFT + 8}
        y={m.staffBottom - 2}
        fontSize={62}
        fontFamily="Georgia, serif"
        fill="#121212"
        opacity="0.9"
      >
        𝄞
      </text>
      <g
        fontFamily="Georgia, serif"
        fontWeight="700"
        fontSize={27}
        fill="#121212"
        opacity="0.9"
        textAnchor="middle"
      >
        <text x={SYSTEM_LEFT + 64} y={m.staffTop + m.staffGap + 9}>
          {course.beatsPerBar}
        </text>
        <text x={SYSTEM_LEFT + 64} y={m.staffTop + m.staffGap * 3 + 9}>
          4
        </text>
      </g>

      {/* Subtle Melodic Contour Arc */}
      {contourPath && (
        <path
          d={contourPath}
          fill="none"
          stroke="#2B59FF"
          strokeWidth={1.65}
          strokeLinecap="round"
          opacity={0.38}
        />
      )}

      {/* ── BOTTOM SYSTEM: 6-LINE GUITAR TAB (e B G D A E) ── */}
      {TAB_STRINGS.map((strLabel, idx) => {
        const y = m.tabTop + idx * m.tabGap;
        return (
          <g key={`tab-line-${strLabel}`}>
            <line
              x1={SYSTEM_LEFT}
              y1={y}
              x2={rightBarlineX}
              y2={y}
              stroke="#121212"
              strokeWidth={idx >= 3 ? 1.2 : 1.0}
              opacity="0.38"
            />
            <rect x={SYSTEM_LEFT + 56} y={y - 6.5} width="14" height="13" rx="2" fill="#FFFBF0" />
            <text
              x={SYSTEM_LEFT + 63}
              y={y + 3.8}
              textAnchor="middle"
              fontFamily="Space Mono, monospace"
              fontWeight="700"
              fontSize="10.5"
              fill="#57534A"
            >
              {strLabel}
            </text>
          </g>
        );
      })}

      {/* Vertical T-A-B Clef */}
      <g fontFamily="Syne, sans-serif" fontWeight="800" fontSize="13" fill="#121212" opacity="0.86">
        <rect
          x={SYSTEM_LEFT + 12}
          y={m.tabTop + 6}
          width="22"
          height={m.tabBottom - m.tabTop - 12}
          rx="3"
          fill="#FFFBF0"
        />
        <text x={SYSTEM_LEFT + 23} y={m.tabTop + (m.tabBottom - m.tabTop) * 0.24} textAnchor="middle">
          T
        </text>
        <text x={SYSTEM_LEFT + 23} y={m.tabTop + (m.tabBottom - m.tabTop) * 0.56} textAnchor="middle">
          A
        </text>
        <text x={SYSTEM_LEFT + 23} y={m.tabTop + (m.tabBottom - m.tabTop) * 0.88} textAnchor="middle">
          B
        </text>
      </g>

      {/* Slanted Staff Beams + Guitar-Pro TAB Rhythm Beams */}
      {rhythmLayout.staffBeams.map((seg) => (
        <polygon key={seg.key} points={seg.points} fill={seg.fill} opacity={seg.opacity} />
      ))}
      {rhythmLayout.tabBeams.map((tb) => (
        <rect
          key={tb.key}
          x={tb.x1 - 0.6}
          y={tb.y}
          width={Math.max(2, tb.x2 - tb.x1 + 1.2)}
          height={tb.height}
          rx="0.8"
          fill={tb.fill}
          opacity={tb.opacity * 0.85}
        />
      ))}

      {/* Coupled Staff Rhythm Noteheads + TAB Frets & Rhythm Stems */}
      {laidOutNotes.map((item, idx) => {
        const { note, isSharp, x, staffY, tabY, rhythm } = item;
        const nextItem = laidOutNotes[idx + 1];
        const stem = rhythmLayout.stemsById[note.id];
        const stemDown = stem ? stem.stemDown : staffY <= m.staffTop + m.staffGap * 2;
        const stemX = stem ? stem.stemX : stemDown ? x - 6.1 : x + 6.1;
        const stemY2 = stem ? stem.tipY : stemDown ? staffY + stemLen : staffY - stemLen;

        const noteheadFill = '#121212';

        const tabDigitFill = noteheadFill;

        const onStaffLine = Math.abs((((staffY - m.staffTop) % m.staffGap) + m.staffGap) % m.staffGap) < 1.5;
        const staffDotY = onStaffLine ? staffY - 4.0 : staffY;

        const ledgerLines: number[] = [];
        if (staffY <= m.staffTop - m.staffGap) {
          for (let ly = m.staffTop - m.staffGap; ly >= staffY - 2; ly -= m.staffGap) {
            ledgerLines.push(ly);
          }
        }
        if (staffY >= m.staffBottom + m.staffGap) {
          for (let ly = m.staffBottom + m.staffGap; ly <= staffY + 2; ly += m.staffGap) {
            ledgerLines.push(ly);
          }
        }

        return (
          <g key={note.id}>
            {ledgerLines.map((ly) => (
              <line
                key={ly}
                x1={x - 11.5}
                y1={ly}
                x2={x + 11.5}
                y2={ly}
                stroke="#121212"
                strokeWidth="1.1"
                opacity="0.55"
              />
            ))}

            {(note.tech === 'slide' || note.tech === 'slide-start') &&
              nextItem &&
              nextItem.note.bar === note.bar && (
                <>
                  <line
                    x1={x + 10}
                    y1={staffY + (nextItem.staffY > staffY ? 3 : -3)}
                    x2={nextItem.x - 10}
                    y2={nextItem.staffY + (nextItem.staffY > staffY ? -3 : 3)}
                    stroke="#121212"
                    strokeWidth="1.3"
                    opacity="0.65"
                  />
                  <line
                    x1={x + 13}
                    y1={tabY + (nextItem.tabY > tabY ? 2 : -2)}
                    x2={nextItem.x - 13}
                    y2={nextItem.tabY + (nextItem.tabY > tabY ? -2 : 2)}
                    stroke="#121212"
                    strokeWidth="1.25"
                    opacity="0.55"
                  />
                </>
              )}

            {note.tech === 'vibrato' && (
              <path
                d={buildVibratoWavePath(
                  x + 10,
                  Math.max(m.barHeaderY + 11, staffY - 13),
                  Math.max(36, note.durationBeats * 52),
                )}
                fill="none"
                stroke="#121212"
                strokeWidth="1.25"
                opacity="0.62"
              />
            )}

            {note.tech === 'tie-start' && nextItem && (
              <path
                d={`M ${x + 8} ${staffY - 5} q ${(nextItem.x - x - 16) / 2} -24 ${nextItem.x - x - 16} 0`}
                stroke="#121212"
                fill="none"
                strokeWidth="1.6"
              />
            )}
            {(note.tech === 'hammer' || note.tech === 'hammer-start' || note.tech === 'pull') &&
              nextItem &&
              nextItem.note.bar === note.bar && (
                <path
                  d={`M ${x + 2} ${staffY - 11} Q ${((x + nextItem.x) * 0.5).toFixed(1)} ${(Math.min(staffY, nextItem.staffY) - 24).toFixed(1)}, ${nextItem.x - 2} ${nextItem.staffY - 11}`}
                  fill="none"
                  stroke="#121212"
                  strokeWidth="1.3"
                  opacity="0.68"
                />
              )}

            {isSharp && (
              <text
                x={x - 14.5}
                y={staffY + 4}
                fontFamily="Georgia, serif"
                fontSize="13.5"
                fontWeight="700"
                fill={noteheadFill}
              >
                ♯
              </text>
            )}

            {rhythm.hasStem && (
              <line x1={stemX} y1={staffY} x2={stemX} y2={stemY2} stroke={noteheadFill} strokeWidth="1.3" />
            )}

            {rhythm.hasStem && !stem?.beamed && rhythm.beamCount >= 1 && (
              <>
                <path d={buildMusicalFlagPath(stemX, stemY2, stemDown, 0)} fill={noteheadFill} />
                {rhythm.beamCount >= 2 && (
                  <path d={buildMusicalFlagPath(stemX, stemY2, stemDown, 1)} fill={noteheadFill} />
                )}
              </>
            )}

            {rhythm.kind === 'whole' ? (
              <g>
                <ellipse cx={x} cy={staffY} rx="8.0" ry="5.0" fill={noteheadFill} />
                <ellipse
                  cx={x}
                  cy={staffY}
                  rx="4.3"
                  ry="3.1"
                  transform={`rotate(-22 ${x} ${staffY})`}
                  fill={'#FFFBF0'}
                />
              </g>
            ) : rhythm.hollow ? (
              <g>
                <ellipse
                  cx={x}
                  cy={staffY}
                  rx="7.0"
                  ry="4.9"
                  transform={`rotate(-18 ${x} ${staffY})`}
                  fill={noteheadFill}
                />
                <ellipse
                  cx={x}
                  cy={staffY}
                  rx="4.8"
                  ry="2.5"
                  transform={`rotate(-30 ${x} ${staffY})`}
                  fill={'#FFFBF0'}
                />
              </g>
            ) : (
              <ellipse
                cx={x}
                cy={staffY}
                rx="6.5"
                ry="4.8"
                transform={`rotate(-18 ${x} ${staffY})`}
                fill={noteheadFill}
              />
            )}

            {rhythm.dotted && <circle cx={x + 12} cy={staffDotY} r="2.25" fill={noteheadFill} />}

            {/* TAB Fret Digit */}
            <g>
              <rect
                x={note.fret >= 10 ? x - 7.5 : x - 5.5}
                y={tabY - 7.5}
                width={note.fret >= 10 ? 15 : 11}
                height={15}
                rx="2"
                fill="#FFFBF0"
                stroke="none"
              />
              <text
                x={x}
                y={tabY + 4.2}
                textAnchor="middle"
                fontFamily="Space Mono, monospace"
                fontWeight="700"
                fontSize="13"
                fill={tabDigitFill}
              >
                {note.fret}{note.tech === 'half-bend' ? '↗' : ''}
              </text>
            </g>

            {/* Coupled TAB Rhythm Stem / Flag / Dot */}
            {rhythm.kind === 'whole' ? (
              <circle
                cx={x}
                cy={m.tabStemBottom - 5}
                r="3.0"
                fill="none"
                stroke={tabDigitFill}
                strokeWidth="1.5"
                opacity="0.78"
              />
            ) : (
              <g opacity="0.84">
                <line
                  x1={x}
                  y1={rhythm.hollow ? m.tabStemTop + 9 : m.tabStemTop}
                  x2={x}
                  y2={m.tabStemBottom}
                  stroke={tabDigitFill}
                  strokeWidth="1.3"
                />
                {!stem?.beamed && rhythm.beamCount >= 1 && (
                  <>
                    <line
                      x1={x}
                      y1={m.tabStemBottom - 1.5}
                      x2={x + 8.5}
                      y2={m.tabStemBottom - 5.2}
                      stroke={tabDigitFill}
                      strokeWidth="2.4"
                      strokeLinecap="round"
                    />
                    {rhythm.beamCount >= 2 && (
                      <line
                        x1={x}
                        y1={m.tabStemBottom - 6.6}
                        x2={x + 8.5}
                        y2={m.tabStemBottom - 10.4}
                        stroke={tabDigitFill}
                        strokeWidth="2.2"
                        strokeLinecap="round"
                      />
                    )}
                  </>
                )}
                {rhythm.dotted && (
                  <circle
                    cx={x + 5.2}
                    cy={m.tabStemBottom - (rhythm.beamCount >= 1 ? 12.2 : 5.5)}
                    r="1.9"
                    fill={tabDigitFill}
                  />
                )}
              </g>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** The existing engraving without the timed playhead or demo performance data. */
export function StudyScore({
  course,
  startBar,
  count,
  onSelectBar,
}: {
  course: GuitarCourse;
  startBar: number;
  count: number;
  onSelectBar?: (bar: number) => void;
}) {
  const engraved = useMemo(
    () => ({
      ...course,
      notes: course.notes.flatMap((n, i): CourseTabNote[] => {
        // The importer attaches legato to the arrival for the sampler. The
        // engraving links the departure to that arrival, in the other direction.
        const arrival = course.notes[i + 1]?.tech;
        const tech =
          arrival === 'hammer' || arrival === 'slide'
            ? arrival + '-start'
            : n.tech === 'hammer' || n.tech === 'slide'
              ? undefined
              : n.tech;
        if (n.durationBeats === 2.5 && n.beatInBar === 1.5)
          return [
            { ...n, tech: 'tie-start', durationBeats: 0.5 },
            { ...n, id: n.id + '-tail', beatInBar: 2, startBeat: n.startBeat + 0.5, durationBeats: 2 },
          ];
        return [{ ...n, tech }];
      }),
    }),
    [course],
  );
  const extended = engraved.notes.some((n) => {
    const key = noteLabelToMidi(n.label) ?? 52;
    return key > 74 || key < 45;
  });
  return (
    <CoupledSystemSvg
      course={engraved}
      startBar={startBar}
      barCount={count}
      width={count === 1 ? 660 : SVG_W}
      metrics={extended ? STUDY_METRICS : STACKED_METRICS}
      isFinalSystemOfPiece={startBar + count > course.totalBars}
      onSelectBar={onSelectBar}
    />
  );
}
