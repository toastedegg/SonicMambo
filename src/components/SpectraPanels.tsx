import { useEffect, useRef, useState, type ReactNode } from 'react';
import { parseSongBook, type SongBook } from '../importers/songBook';
import { SoundCheck, type CheckActions } from './SoundCheck';
import { InputRoute } from './InputRoute';
import { WindowsOutput, WebOutput } from './Outputs';
import { GROOVE_STYLE_META } from '../audio/backingTrackEngine';
import type { BandMix } from '../audio/arrangement';
import type { Mode } from '../audio/earSession';
import { clips, RecordingDeck, type ClipChoice } from '../audio/recordingDeck';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import type { GuitarCourse } from '../data/guitarCourses';
import { lead, soloCourse, stages, stageProgress } from '../data/leadCourse';
import { PhraseLight } from './PhraseLight';
import './course.css';
import studyXml from '../data/strings.musicxml?raw';
import leadXml from '../data/lead.musicxml?raw';
import { MAX_SCORE_BYTES, openGuitarScore } from '../importers/guitarScore';
import { HistoryView } from './HistoryView';
import { Setup } from './Setup';

const example = openGuitarScore(studyXml);
export type Panel = 'songs' | 'import' | 'mix' | 'input' | 'setup' | 'history' | 'section' | 'recording';
export type Region = { first: number; last: number; mode: Mode };
type Score = ReturnType<typeof openGuitarScore>;

interface Props {
  soundCheck?: CheckActions;
  lockedCourse: boolean;
  importBook: (next: SongBook) => void;
  panel: Panel;
  hasRecording: boolean;
  clip: ClipChoice | null;
  playClip: (choice: ClipChoice) => void;
  volume: number;
  adjust: (n: number) => void;
  demo: () => void;
  open: (panel: Panel | null) => void;
  course: GuitarCourse;
  imported: Score | null;
  save: (source: Score) => void;
  choose: (course: GuitarCourse) => void;
  playStage: (round: number) => void;
  currentStage?: number;
  region: Region;
  select: (region: Region, play: boolean, hunt: boolean) => void;
  mix: BandMix;
  update: (mix: BandMix) => void;
  find: boolean;
}

function Sheet({
  title,
  close,
  wide,
  roadmap,
  children,
}: {
  title: string;
  close: () => void;
  wide: boolean;
  roadmap: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      className={'sp-dialog' + (wide ? ' expanded' : roadmap ? ' roadmap' : '')}
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === dialog.current) close();
      }}
    >
      <div className="sp-content">
        <div className="sp-cap">
          <h2>{title}</h2>
          <button type="button" onClick={close} aria-label="Close">
            ×
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

function Importer({ choose, save, imported, importBook }: Props) {
  const [source, setSource] = useState(imported);
  const [part, setPart] = useState(0);
  const [error, setError] = useState('');
  async function read(file?: File) {
    setError('');
    setSource(null);
    try {
      if (file && /\.json$/i.test(file.name)) {
        if (file.size > 3 * 1024 * 1024) throw Error('Use a song file under 3 MB.');
        importBook(parseSongBook(await file.text()));
        return;
      }
      if (file && file.size > MAX_SCORE_BYTES) throw Error('Use an uncompressed MusicXML file under 2 MB.');
      const xml = file ? await file.text() : await (await fetch('/examples/afterglow.musicxml')).text();
      setSource(openGuitarScore(xml, file?.name));
      setPart(0);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="sp-options">
      <p>
        Choose a guitar part from MusicXML or load a course from JSON. Imported courses stay on this device.
      </p>
      <label className="upload">
        Open MusicXML or course JSON
        <input
          type="file"
          accept=".xml,.musicxml,.json"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void read(f);
            e.target.value = '';
          }}
        />
      </label>
      {source && (
        <>
          <strong>{source.title}</strong>
          <label>
            Part
            <select
              value={part}
              onChange={(e) => {
                setError('');
                setPart(+e.target.value);
              }}
            >
              {source.names.map((name, i) => (
                <option key={i} value={i}>
                  {i + 1} · {name}
                </option>
              ))}
            </select>
          </label>
          <button
            className="sp-primary"
            onClick={() => {
              try {
                const course = source.read(part);
                save(source);
                choose(course);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            Choose bars
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>Supported notation</summary>
        <p>
          Uncompressed partwise MusicXML, 4/4, complete measures, standard tuning, one voice, 40–200 BPM. Use
          sound tempo and explicit rests. Expand repeats. Use octave transpose for written guitar or enter
          sounding pitches.
        </p>
        <p>
          Use major, minor, 7, maj7, m7 or power harmony on beats 1 and 3. Without symbols the bass follows
          the first note and the rhythm guitar plays open fifths. TAB uses the supplied string and fret or
          suggests a position.
        </p>
      </details>
      <div className="sp-row">
        <button onClick={() => void read()}>Try Afterglow</button>
        <a href="/examples/afterglow.musicxml" download>
          Download XML ↓
        </a>
      </div>
      <div className="sp-row">
        <button
          onClick={() => {
            setSource(example);
            setPart(0);
            setError('');
          }}
        >
          Try two parts
        </button>
        <a
          download="two-guitars.musicxml"
          href={'data:application/xml;charset=utf-8,' + encodeURIComponent(studyXml)}
        >
          Download XML ↓
        </a>
      </div>
    </div>
  );
}

function SourceButton({ index, volume }: { index: number; volume: number }) {
  const deck = useRef<RecordingDeck | null>(null);
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState(false);
  useEffect(
    () => () => {
      deck.current?.dispose();
      deck.current = null;
    },
    [],
  );
  const clip = clips[index];
  async function preview() {
    if (playing) {
      deck.current?.stop();
      setPlaying(false);
      return;
    }
    setPlaying(true);
    setError(false);
    try {
      const player = (deck.current ??= new RecordingDeck());
      await player.play({ index, mode: 'listen' }, volume, (view) => setPlaying(view.phase !== 'done'));
    } catch {
      setPlaying(false);
      setError(true);
    }
  }
  return (
    <>
      <button onClick={() => void preview()}>
        {playing ? 'Stop' : 'Hear recording'} · {clip.from}–{clip.to} s
      </button>
      {error && <p role="alert">Couldn’t play the local M4A.</p>}
    </>
  );
}

function Sections({ course, region, select, find, hasRecording, volume, open }: Props) {
  const audio = useAudioEngineControl();
  const soloPart = course === soloCourse ? lead.length : lead.indexOf(course);
  const [part, setPart] = useState(region);
  const [hunt, setHunt] = useState(find);
  const valid =
    Number.isInteger(part.first) &&
    Number.isInteger(part.last) &&
    part.first >= 1 &&
    part.last <= course.totalBars &&
    part.last >= part.first &&
    course.notes.some((n) => n.bar >= part.first && n.bar <= part.last);
  return (
    <div className="sp-options">
      <strong>{course.title}</strong>
      {soloPart >= 0 && (
        <>
          <p>
            Omnipotent Youth Society · 狗尿馆.{' '}
            {soloPart === 0
              ? 'By-ear reduction of the high guitar run.'
              : 'Simplified outline by ear. The pitches are approximate.'}{' '}
            Practice one note at a time. The suggested fingering and 76 BPM rhythm leave room to learn the
            line. The recording is about 86 BPM.
          </p>
          {hasRecording && <SourceButton index={[3, 2, 4, 0, 1, 10, 9, 5][soloPart]} volume={volume} />}
          <a
            download="lead.musicxml"
            href={'data:application/xml;charset=utf-8,' + encodeURIComponent(leadXml)}
          >
            Download lead studies ↓
          </a>
        </>
      )}
      {course.id.startsWith('xml-') && <p>{course.subtitle}</p>}
      {course.totalBars > 1 && (
        <>
          <div className="sp-row">
            <span>Bars · {course.totalBars} total</span>
            <button onClick={() => setPart({ ...part, first: 1, last: course.totalBars })}>Select all</button>
          </div>
          <div className="bar-range">
            {(['first', 'last'] as const).map((k) => (
              <label key={k}>
                {k === 'first' ? 'From' : 'To'}
                <input
                  type="number"
                  min="1"
                  max={course.totalBars}
                  value={part[k] || ''}
                  onChange={(e) => setPart({ ...part, [k]: +e.target.value })}
                />
              </label>
            ))}
          </div>
          {!valid && <p role="alert">Select a valid range with at least one melody note.</p>}
        </>
      )}
      {!!course.sections?.length && (
        <label>
          Section
          <select
            value=""
            onChange={(e) => {
              if (e.target.value !== '') setPart({ ...part, ...course.sections![+e.target.value] });
            }}
          >
            <option value="">Jump to…</option>
            {course.sections.map((s, i) => (
              <option key={i} value={i}>
                {s.name} · {s.first}–{s.last}
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        Practice
        <select value={part.mode} onChange={(e) => setPart({ ...part, mode: e.target.value as Mode })}>
          <option value="learn">Build by ear</option>
          <option value="find">Find every note</option>
          <option value="repeat">Repeat these bars</option>
          <option value="backing">Backing only</option>
          <option value="demo">Listen once</option>
        </select>
      </label>
      {part.mode === 'learn' && (
        <label>
          Find each phrase at your pace
          <input type="checkbox" checked={hunt} onChange={(e) => setHunt(e.target.checked)} />
        </label>
      )}
      <p>
        {part.mode === 'find'
          ? 'Hear the line, then match each sound without a clock. A high chime confirms each pitch.'
          : part.mode === 'learn'
            ? 'Echo a whole phrase, then try with only the starting note. Join the phrases at the end and play from memory. With guitar input, the band waits for a good take before moving on.'
            : part.mode === 'repeat'
              ? 'The band trades the same passage with you until you pause.'
              : part.mode === 'backing'
                ? 'After the count, supply the melody from memory. The band loops with room to breathe.'
                : 'Hear the lead with the band for the selected bars.'}
      </p>
      {!audio.isListening && part.mode !== 'demo' && (
        <button
          disabled={!valid}
          onClick={() => {
            select(part, false, hunt);
            open('input');
          }}
        >
          Connect guitar for feedback
        </button>
      )}
      <button
        className="sp-primary"
        disabled={!valid || (part.mode === 'find' && !audio.isListening)}
        onClick={() => {
          select(part, true, hunt);
        }}
      >
        Play selection
      </button>
      <button
        disabled={!valid}
        onClick={() => {
          select(part, false, hunt);
        }}
      >
        Set without playing
      </button>
    </div>
  );
}

function LocalTrack({ clip, playClip, volume, adjust, open, choose }: Props) {
  const [choice, setChoice] = useState<ClipChoice>(clip ?? { index: 0, mode: 'trade' });
  return (
    <div className="sp-options">
      <strong>Omnipotent Youth Society · 狗尿馆</strong>
      <p>
        Your recording · full mix. Take an equal-length turn after the band. This mode is for listening and
        self-checking.
      </p>
      <button className="sp-primary" onClick={() => choose(lead[0])}>
        Practice high run · single notes
      </button>
      <label>
        Playback
        <select
          value={choice.mode}
          onChange={(e) => setChoice({ ...choice, mode: e.target.value as ClipChoice['mode'] })}
        >
          <option value="trade">Listen, then answer</option>
          <option value="loop">Loop recording</option>
          <option value="listen">Listen once</option>
        </select>
      </label>
      <label>
        Volume
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => adjust(+e.target.value / 100)}
        />
        <output>{Math.round(volume * 100)}</output>
      </label>
      <div>
        {clips.map((c, index) => (
          <button
            key={index}
            className="song-choice"
            aria-pressed={choice.index === index}
            onClick={() => playClip({ index, mode: choice.mode })}
          >
            <span>▷ {c.name}</span>
            <small>
              {c.from.toFixed(2)}–{c.to.toFixed(2)} s
            </small>
          </button>
        ))}
      </div>
      <button onClick={() => open('songs')}>Back to library</button>
    </div>
  );
}

function CoursePath({
  open,
  choose,
  playStage,
  currentStage,
  course,
  clip,
  volume,
  hasRecording,
  demo,
}: Props) {
  const [{ cleared, next }] = useState(stageProgress);
  const [active, setActive] = useState(currentStage ? currentStage - 1 : next);
  const item = stages[active];
  const imported = course.id.startsWith('xml-');
  return (
    <>
      <div className="course-tools">
        <button onClick={() => open('import')}>＋ Import score or course</button>
        <button onClick={() => open('history')}>History</button>
      </div>
      <div className="course-layout">
        <section className="course-list">
          <div className="course-track">
            <h3 lang="zh">狗尿馆</h3>
            <span lang="en">Omnipotent Youth Society</span>
          </div>
          <ol aria-label="Practice stages">
            {stages.map((s, i) => (
              <li key={s.id}>
                <button aria-pressed={active === i} onClick={() => setActive(i)}>
                  <span className="station" aria-hidden="true">
                    {cleared[i] ? '✓' : '0' + s.stage}
                  </span>
                  <span>
                    {s.name}
                    <small>
                      {cleared[i]
                        ? 'Played'
                        : s.step === 'join'
                          ? 'Full passage'
                          : s.stage === 1
                            ? 'First phrase'
                            : 'Second phrase'}
                    </small>
                  </span>
                </button>
              </li>
            ))}
          </ol>
        </section>
        <section className="course-detail" aria-live="polite">
          <PhraseLight stage={item.stage} />
          <div className="course-caption">
            Stage 0{item.stage} / 0{stages.length}
          </div>
          <h3>{item.name}</h3>
          <p>{item.hint}</p>
          <div className="course-actions">
            <button className="launch" onClick={() => playStage(item.round)}>
              <svg width="14" height="16" viewBox="0 0 14 16" aria-hidden="true">
                <path fill="currentColor" d="M1 2Q1 0 3 1L13 7Q14.5 8 13 9L3 15Q1 16 1 14Z" />
              </svg>
              Choose phrase
            </button>
            {hasRecording && <SourceButton key={item.clip} index={item.clip} volume={volume} />}
          </div>
        </section>
      </div>
      <div className="course-extras">
        {imported && <button onClick={() => open('section')}>{course.title} ↗</button>}
        {lead.map((part, i) =>
          i !== 0 && i !== 2 ? (
            <button key={part.id} onClick={() => choose(part)}>
              {part.title} ↗
            </button>
          ) : null,
        )}
        {hasRecording && <button onClick={() => open('recording')}>Recording ↗</button>}
        {!clip && (
          <>
            <button onClick={() => open('section')}>Practice settings</button>
            {course === soloCourse ? (
              <button
                onClick={() => choose(item.stage === 1 ? lead[0] : item.stage === 2 ? lead[2] : soloCourse)}
              >
                {item.step === 'join' ? 'Practice both bars' : 'Practice this phrase alone'}
              </button>
            ) : (
              <button onClick={demo}>Hear selection with band</button>
            )}
          </>
        )}
      </div>
    </>
  );
}

const headings: Record<Panel, string> = {
  recording: 'Recording',
  songs: 'Course',
  import: 'Import a score',
  section: 'Practice',
  mix: 'Sound',
  input: 'Guitar input',
  setup: 'Audio & tuner',
  history: 'History',
};

function AmpMonitor({ compact = false }: { compact?: boolean }) {
  const { ampSettings, updateAmpSettings, isListening, asioStatus, inputRoute } = useAudioEngineControl();
  if (!isListening) return <WebOutput />;
  return (
    <div className="amp-monitor">
      <details className="output-choices" open={!compact}>
        <summary>Speaker and headphone outputs</summary>
        <WebOutput />
        {inputRoute === 'interface' && asioStatus.asioConnected && <WindowsOutput />}
      </details>
      <label>
        Amp monitor
        <input
          type="checkbox"
          role="switch"
          checked={ampSettings.enabled}
          onChange={(e) => void updateAmpSettings({ enabled: e.target.checked })}
        />
      </label>
      {ampSettings.enabled ? (
        <label>
          Amp level
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(ampSettings.volume * 100)}
            onChange={(e) => void updateAmpSettings({ volume: +e.target.value / 100 })}
          />
          <output>{Math.round(ampSettings.volume * 100)}</output>
        </label>
      ) : (
        <small>Use headphones to hear your guitar as you play.</small>
      )}
    </div>
  );
}

export function SpectraPanels(props: Props) {
  const { panel, open, mix, update } = props;
  const audio = useAudioEngineControl();
  const [waiting, setWaiting] = useState(false);
  const [outputVersion, changeOutput] = useState(0);
  const wide = panel === 'setup' || panel === 'history';
  return (
    <Sheet
      title={props.soundCheck && panel === 'input' ? 'Sound check' : headings[panel]}
      close={() => open(null)}
      wide={wide}
      roadmap={panel === 'songs'}
      key={panel}
    >
      {panel === 'recording' && <LocalTrack {...props} />}
      {panel === 'songs' && <CoursePath {...props} />}
      {panel === 'section' && <Sections {...props} />}
      {panel === 'import' && <Importer {...props} />}
      {panel === 'mix' && (
        <div className="sp-options">
          <div className="sp-row">
            <button onClick={() => open('input')}>Guitar · {audio.isListening ? 'On' : 'Off'} ↗</button>
            {!props.lockedCourse && <button onClick={() => open('section')}>Practice settings ↗</button>}
          </div>
          <AmpMonitor />
          <label>
            Groove
            <select
              disabled={props.lockedCourse}
              value={mix.groove}
              onChange={(e) => update({ ...mix, groove: e.target.value as BandMix['groove'] })}
            >
              {GROOVE_STYLE_META.map((s) => (
                <option value={s.id} key={s.id}>
                  {s.shortLabel}
                </option>
              ))}
            </select>
          </label>
          <label>
            Lead tone
            <select
              value={mix.tone}
              onChange={(e) => update({ ...mix, tone: e.target.value as BandMix['tone'] })}
            >
              <option value="clean">Clean</option>
              <option value="drive">Overdrive</option>
            </select>
          </label>
          {(['lead', 'drums', 'bass', 'rhythm', 'cue'] as const).map((key, i) => (
            <label key={key}>
              {['Lead', 'Drums', 'Bass', 'Rhythm guitar', 'Cues'][i]}
              <input
                type="range"
                min={0}
                max={100}
                value={Math.round(mix[key] * 100)}
                onChange={(e) => update({ ...mix, [key]: +e.target.value / 100 })}
              />
              <output>{Math.round(mix[key] * 100)}</output>
            </label>
          ))}
          <p>
            Levels update on upcoming beats. Tone and groove change next round.{' '}
            <a href="/band/LICENSE.txt" target="_blank" rel="noreferrer">
              Sample credits
            </a>
          </p>
          <button onClick={() => open('setup')}>Devices, amp & tuner</button>
        </div>
      )}
      {panel === 'input' && (
        <div
          className="sp-options check-options"
          onChangeCapture={(e) => {
            if (e.target instanceof HTMLSelectElement) changeOutput((v) => v + 1);
          }}
        >
          <InputRoute busy={waiting} />
          <AmpMonitor compact={!!props.soundCheck} />
          {(audio.inputRoute === 'mic' || audio.asioStatus.asioConnected) && (
            <button
              className={audio.isListening ? '' : 'sp-primary'}
              disabled={waiting}
              onClick={async () => {
                if (audio.isListening) {
                  if (audio.ampSettings.enabled) await audio.updateAmpSettings({ enabled: false });
                  audio.stop();
                  return;
                }
                setWaiting(true);
                try {
                  await audio.start();
                } finally {
                  setWaiting(false);
                }
              }}
            >
              {waiting ? 'Connecting…' : audio.isListening ? 'Disconnect input' : 'Enable guitar input'}
            </button>
          )}
          {audio.error && <p role="alert">{audio.error}</p>}
          {props.soundCheck ? (
            <SoundCheck key={outputVersion} actions={props.soundCheck} />
          ) : (
            <>
              <p>
                In Notes, play at your pace after two clicks. In Groove, count four and come in on the kick.
              </p>
              <button className={audio.isListening ? 'sp-primary' : ''} onClick={() => open(null)}>
                {audio.isListening ? 'Back to practice' : 'Continue without evaluation'}
              </button>
            </>
          )}
          <button onClick={() => open('setup')}>Devices, amp & tuner</button>
        </div>
      )}
      {wide && <div className="studio-tools">{panel === 'setup' ? <Setup /> : <HistoryView />}</div>}
    </Sheet>
  );
}
