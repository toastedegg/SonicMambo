import { useMemo, useCallback, useEffect, useRef, useState } from 'react';
import { useAudioEngineControl } from '../context/AudioEngineContext';
import { initialMix, type BandMix } from '../audio/arrangement';
import { GuitarConfirm, InputPulse, SignalReminder } from './InputPulse';
import { EarSession, PASS_PERCENT, type View } from '../audio/earSession';
import { readInputMethod, type InputMethod } from '../audio/inputPreference';
import { SampleBand } from '../audio/sampleBand';
import { clips, RecordingDeck, recordingAvailable, type ClipChoice } from '../audio/recordingDeck';
import type { GuitarCourse } from '../data/guitarCourses';
import type { openGuitarScore } from '../importers/guitarScore';
import { readCalibration } from '../utils/calibrationStorage';
import { readCourseProgress, recordCourseAttempt } from '../utils/courseProgress';
import { savePracticeSession } from '../storage/db';
import { StudyScore } from './StudyScore';
import { resolveBook } from '../data/catalog';
import { PathHome, Wordmark } from './PathHome';
import { PhraseGuide } from './PhraseGuide';
import { GuitarScope } from './GuitarScope';
import {
  buildPath,
  loadImports,
  storeBook,
  restoredLesson,
  labels as lessonNames,
  type Step,
} from '../data/songPath';
import type { SongBook } from '../importers/songBook';
import { SpectraPanels, type Panel, type Region } from './SpectraPanels';
import { soloCourse, stageProgress, stages, titles } from '../data/leadCourse';
import './spectra.css';

const params = new URLSearchParams(location.search);
const route = params.get('view');
function urlIsLesson(search = new URLSearchParams(location.search)) {
  return search.get('view') === 'stage' && search.has('book');
}
const firstSong =
  titles.find((c) => params.get('course') === c.id || params.get('course') === String(c.order)) ?? titles[0];
const whole = (course: GuitarCourse): Region => ({ first: 1, last: course.totalBars, mode: 'learn' });
const ready = (bar: number): View => ({ phase: 'ready', bar, last: bar, beat: -1, round: 0, message: '' });
function initialView() {
  if (firstSong !== soloCourse) return ready(1);
  const stage = stages[stageProgress().next];
  return { ...ready(stage.first), round: stage.round, stage: stage.stage, stages: stage.stages };
}
const two = (n: number) => String(n).padStart(2, '0');
const labels: Record<View['phase'], string> = {
  ready: 'Listen',
  loading: 'Loading',
  call: 'Listen',
  find: 'Your turn',
  handoff: 'Ready',
  matched: 'Got it',
  answer: 'Your\nturn',
  count: 'Get\nready',
  recall: 'Your\nturn',
  review: 'Listen',
  done: 'Again?',
  paused: 'Paused',
};
const symbols = {
  arrow: <path d="m5 9 7 7 7-7" />,
  score: (
    <>
      <path d="M3 5h17M3 9h11M3 13h7M3 17h5M17 10v8l3-1M17 10l4 3" />
      <ellipse
        cx="14.5"
        cy="18.6"
        rx="3.2"
        ry="2.3"
        fill="currentColor"
        stroke="none"
        transform="rotate(-15 14.5 18.6)"
      />
    </>
  ),
  minus: <path d="M4 12h16" />,
  plus: <path d="M4 12h16M12 4v16" />,
  replay: <path d="M4 10a8.35 8.35 0 1 1 1.55 7M4 4v6h6" />,
  play: <path d="M6 4.6Q6 2.6 7.9 3.7L20 10.9Q21.7 12 20 13.1L7.9 20.3Q6 21.4 6 19.4Z" />,
  pause: (
    <>
      <rect x="5.3" y="4" width="5" height="16" rx="1.15" />
      <rect x="13.7" y="4" width="5" height="16" rx="1.15" />
    </>
  ),
  mix: (
    <>
      <path d="M3.5 5.2h3m4.2 0h9.8m-17 6.8h10m4.3 0h2.7m-17 6.8h4m4.2 0h8.8" />
      <circle cx="8.6" cy="5.2" r="2.1" />
      <circle cx="15.6" cy="12" r="2.1" />
      <circle cx="9.6" cy="18.8" r="2.1" />
    </>
  ),
};
function Icon({ name }: { name: keyof typeof symbols }) {
  return (
    <svg viewBox="0 0 24 24" className={'s-ico ' + name} aria-hidden="true">
      {symbols[name]}
    </svg>
  );
}

function MusicStand({
  course,
  bar,
  select,
  play,
}: {
  course: GuitarCourse;
  bar: number;
  select?: (n: number) => void;
  play: () => void;
}) {
  const [page, setPage] = useState(bar);
  const [compact, setCompact] = useState(innerWidth <= 760);
  useEffect(() => {
    const resize = () => setCompact(innerWidth <= 760);
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, []);
  useEffect(() => setPage(bar), [bar]);
  const width = compact ? 1 : 2;
  const size = width * 2;
  const first = 1 + Math.floor((page - 1) / size) * size;
  return (
    <div className={course.totalBars === 1 ? 'stand single' : 'stand'}>
      <div className="pages">
        {course.totalBars > 1 ? (
          <>
            <button disabled={first === 1} aria-label="Previous bars" onClick={() => setPage(first - size)}>
              ←
            </button>
            <span>
              Bars {first}–{Math.min(course.totalBars, first + size - 1)}
            </span>
            <button
              disabled={first + size > course.totalBars}
              aria-label="Next bars"
              onClick={() => setPage(first + size)}
            >
              →
            </button>
          </>
        ) : (
          <span>Bar 1</span>
        )}
        <button onClick={play}>Hear selection</button>
      </div>
      <div className="score-paper">
        {[first, first + width]
          .filter((n) => n <= course.totalBars)
          .map((n) => (
            <div className="score-line" key={n}>
              <StudyScore
                course={course}
                startBar={n}
                count={Math.min(width, course.totalBars - n + 1)}
                onSelectBar={select}
              />
            </div>
          ))}
      </div>
    </div>
  );
}

export function Spectra() {
  const audio = useAudioEngineControl();
  const { subscribeFrames } = audio;
  const [page, setPage] = useState<'home' | 'catalog' | 'category' | 'roadmap' | 'stage'>(() =>
    route === 'stage' && params.has('book')
      ? 'roadmap'
      : params.has('course') || params.has('recording')
        ? 'stage'
        : route === 'roadmap' || route === 'catalog' || route === 'category'
          ? route
          : !route || ['home', 'setup', 'history', 'library', 'practice'].includes(route)
            ? 'home'
            : 'stage',
  );
  const home = page !== 'stage';
  const [imports, setImports] = useState(loadImports);
  const [category, setCategory] = useState(params.get('category') ?? 'Blues');
  const [book, setBook] = useState(() => resolveBook(params, imports));
  function navigate(to: typeof page, target?: SongBook, group?: string, stage?: Step | 'practice') {
    if (page === to && !target) return;
    if (target) {
      setBook(target);
      setStep(null);
    }
    const url = new URL(location.href);
    for (const key of ['view', 'course', 'recording', 'category', 'island']) url.searchParams.delete(key);
    if (to !== 'home') url.searchParams.set('view', stage === 'practice' ? 'practice' : to);
    if (to === 'category' && group) {
      setCategory(group);
      url.searchParams.set('category', group);
    }
    if (to === 'roadmap' || (to === 'stage' && stage)) {
      url.searchParams.set('book', (target ?? book).id);
    } else url.searchParams.delete('book');
    if (stage && stage !== 'practice') {
      url.searchParams.set('island', book.islands[stage.index].id + '.' + stage.lesson);
    }
    if (url.href !== location.href) {
      if (to === 'roadmap' && urlIsLesson()) history.replaceState({ page: to }, '', url);
      else history.pushState({ page: to, fromMap: page === 'roadmap' }, '', url);
    }
    setPage(to);
    window.scrollTo(0, 0);
  }
  const islands = useMemo(() => buildPath(book), [book]);
  const [step, setStep] = useState<Step | null>(null);
  const [practice, setPractice] = useState<Step | null>(null);
  const [pendingLesson, setPendingLesson] = useState<Step | null>(() =>
    urlIsLesson(params) ? (restoredLesson(islands, params.get('island')) ?? null) : null,
  );
  const [checkedInput, setCheckedInput] = useState(false);
  const [preferredInput, preferInput] = useState<InputMethod | null>(null);
  function importBook(next: SongBook) {
    storeBook(next, book);
    const refreshed = loadImports();
    setImports(refreshed);
    setStep(null);
    setPanel(null);
    cancel();
    setScore(false);
    setClip(null);
    chooseCourse(refreshed.find((item) => item.id === next.id) ?? next);
  }
  const [course, setCourse] = useState(firstSong);
  const [hasRecording, available] = useState(false);
  const [clip, setClip] = useState<ClipChoice | null>(null);
  const [volume, adjust] = useState(0.8);
  const deck = useRef<RecordingDeck | null>(null);
  const [region, setRegion] = useState(whole(firstSong));
  const [mix, setMix] = useState(initialMix(firstSong.defaultGroove));
  const [bpm, setBpm] = useState(firstSong.tempoBpm);
  const [panel, setPanel] = useState<Panel | null>(
    pendingLesson
      ? 'input'
      : route === 'setup' || route === 'history'
        ? route
        : route === 'library' || route === 'practice'
          ? 'songs'
          : null,
  );
  const [score, setScore] = useState(route === 'staff' || route === 'detail');
  const [find, setFind] = useState(true);
  const [imported, save] = useState<ReturnType<typeof openGuitarScore> | null>(null);
  const [view, show] = useState<View>(initialView);
  const [warning, warn] = useState('');
  const [status, statusText] = useState('');
  const band = useRef<SampleBand | null>(null);
  const session = useRef<EarSession | null>(null);
  const token = useRef(0);
  const settings = useRef({ mix, bpm });
  settings.current = { mix, bpm };
  const running = !['ready', 'paused', 'done', 'matched'].includes(view.phase);
  const playingBack = useRef(false);
  const cancel = useCallback(() => {
    token.current++;
    deck.current?.stop();
    band.current?.cancelLoad();
    session.current?.stop();
    session.current = null;
    statusText('');
  }, []);
  useEffect(() => {
    const back = () => {
      cancel();
      setPanel(null);
      setScore(false);
      setClip(null);
      setPendingLesson(null);
      preferInput(null);
      const query = new URLSearchParams(location.search);
      setStep(null);
      setPractice(null);
      const name = query.get('view') === 'stage' && query.has('book') ? 'roadmap' : query.get('view');
      setCategory(query.get('category') ?? 'Blues');
      if (name === 'practice') setPanel('songs');
      if (name === 'roadmap' || name === 'practice') {
        const target = resolveBook(query, imports);
        setBook(target);
        if (urlIsLesson(query)) {
          const requested = restoredLesson(buildPath(target), query.get('island'));
          if (requested) {
            setPendingLesson(requested);
            setPanel('input');
          }
        }
      }
      setPage(
        name === 'roadmap' || name === 'catalog' || name === 'category'
          ? name
          : name === 'stage' || query.has('course') || query.has('recording')
            ? 'stage'
            : 'home',
      );
      show((previous) => ({
        ...previous,
        phase: 'ready',
        beat: -1,
        message: '',
        active: undefined,
        marks: '',
      }));
    };
    window.addEventListener('popstate', back);
    return () => window.removeEventListener('popstate', back);
  }, [cancel, imports]);
  function pause() {
    cancel();
    show({ ...view, phase: 'paused', beat: -1, message: '' });
  }
  useEffect(() => {
    const unsub = subscribeFrames((frame, tuning) => session.current?.receive(frame, tuning));
    let alive = true;
    const generation = token.current;
    void recordingAvailable().then((ok) => {
      if (!alive) return;
      available(ok);
      if (ok && params.has('recording') && token.current <= generation + 1) {
        setClip({
          index: Math.max(0, Math.min(clips.length - 1, Number(params.get('recording')) || 0)) | 0,
          mode: 'trade',
        });
        setScore(false);
      }
    });
    return () => {
      alive = false;
      unsub();
      cancel();
      band.current?.dispose();
      band.current = null;
      deck.current?.dispose();
      deck.current = null;
    };
  }, [subscribeFrames, cancel]);
  useEffect(() => {
    cancel();
    show((prev) => ({ ...prev, phase: 'ready', message: '', beat: -1, marks: '', active: undefined }));
  }, [audio.isListening, cancel]);
  useEffect(() => {
    setCheckedInput(false);
  }, [audio.isListening, audio.inputRoute, audio.selectedDeviceId, audio.channelSelection]);
  // Losing capture pauses playback. Changing route requires a new confirmation.
  useEffect(() => {
    if (step && page === 'stage' && !audio.isListening) {
      setPendingLesson(step);
      setPanel('input');
    }
  }, [step, page, audio.isListening]);
  function open(p: Panel | null) {
    if (p && p !== 'mix' && running) pause();
    if (pendingLesson && panel === 'setup' && !p) {
      setPanel('input');
      return;
    }
    if (p === 'setup') preferInput(null);
    if (p !== 'input' && p !== 'setup') {
      setPendingLesson(null);
      if (pendingLesson && page === 'roadmap' && urlIsLesson()) {
        const url = new URL(location.href);
        url.searchParams.set('view', 'roadmap');
        url.searchParams.delete('island');
        history.replaceState({ page: 'roadmap' }, '', url);
      }
    }
    setPanel(p);
  }
  function choose(song: GuitarCourse) {
    cancel();
    setStep(null);
    setPractice(null);
    setClip(null);
    setCourse(song);
    setScore(false);
    setRegion(whole(song));
    setBpm(song.tempoBpm);
    setMix({ ...mix, groove: song.defaultGroove, tone: initialMix(song.defaultGroove).tone });
    show(ready(1));
    warn('');
    setPanel('section');
  }
  async function playClip(choice: ClipChoice, reference = false) {
    if (!reference) {
      setStep(null);
      setPractice(null);
      navigate('stage');
    }
    cancel();
    const id = token.current;
    playingBack.current = true;
    warn('');
    setScore(false);
    setPanel(null);
    if (!reference) setClip(choice);
    show({ ...ready(1), phase: 'loading' });
    try {
      const player = (deck.current ??= new RecordingDeck());
      await player.play(choice, volume, (next) => {
        if (id !== token.current) return;
        if (reference && next.phase === 'done') {
          show({ ...ready(1), message: 'Press play to practice at course tempo.' });
        } else show(reference ? { ...next, message: 'Original recording · full band' } : next);
      });
    } catch {
      if (id === token.current) {
        show(ready(1));
        warn('Couldn’t open the local M4A. Check the file and browser audio support.');
      }
    }
  }
  function practicePhrase(item: Step) {
    choose(item.course);
    setPractice(item);
    const range: Region = { ...whole(item.course), mode: 'practice' };
    setRegion(range);
    settings.current = { mix: initialMix(item.course.defaultGroove), bpm: item.course.tempoBpm };
    setMix(settings.current.mix);
    void start(range, 0, false, false, item.course, null);
  }
  function chooseCourse(target: SongBook) {
    navigate('roadmap', target);
  }
  function enterIsland(item: Step) {
    // Only a deliberate map action can reconnect a saved input without a prompt.
    setCheckedInput(false);
    preferInput(readInputMethod());
    setPendingLesson(item);
    open('input');
  }
  function requestLesson(item: Step): void {
    if (checkedInput && audio.isListening) return playStep(item);
    setPendingLesson(item);
    open('input');
  }

  function playStep(item: Step): void {
    if (!audio.isListening) return requestLesson(item);
    setPendingLesson(null);
    preferInput(null);
    choose(item.course);
    const lessonMix = initialMix(item.course.defaultGroove);
    settings.current = { mix: lessonMix, bpm: item.course.tempoBpm };
    setMix(lessonMix);
    const range: Region = { ...whole(item.course), mode: 'repeat' };
    setStep(item);
    setRegion(range);
    void start(range, 0, false, false, item.course, item);
  }
  async function start(
    selection = region,
    round = 0,
    hunt = find,
    replay = false,
    song = course,
    selected: Step | null = step,
  ) {
    if (selected && !audio.isListening) return requestLesson(selected);
    const lesson = selection.mode === 'demo' ? null : selected;
    if (selection.mode === 'find' && !audio.isListening) {
      open('input');
      return;
    }
    cancel();
    const id = token.current;
    navigate(
      'stage',
      undefined,
      undefined,
      selected ?? (selection.mode === 'practice' ? 'practice' : undefined),
    );
    playingBack.current = selection.mode === 'demo';
    warn('');
    setPanel(null);
    const sound = (band.current ??= new SampleBand());
    show({ ...ready(selection.first), phase: 'loading', round });
    try {
      const listen = selection.mode !== 'backing' && (!lesson || lesson.lesson === 'notes');
      const backing = await sound.prepare(song, listen);
      if (id !== token.current) return;
      const player = new EarSession(sound, {
        backing,
        course: song,
        ...selection,
        round,
        find: hunt,
        replay,
        lesson: lesson?.lesson,
        matched: () => {
          if (lesson && audio.isListening && id === token.current)
            recordCourseAttempt(readCourseProgress(), { courseId: lesson.id, accuracy: 1, mode: 'echo' });
        },
        input: audio.isListening && selection.mode !== 'practice',
        latency: Math.max(
          -180,
          Math.min(320, (readCalibration()?.extraLatencyMs || 0) + audio.audioLatencyMs * 0.5),
        ),
        settings: () => settings.current,
        show: (next) => {
          if (id === token.current) {
            if (next.phase === 'done' || next.phase === 'matched' || player.tempo === settings.current.bpm)
              statusText('');
            show(next);
          }
        },
        result: (phrase, r, tempo, complete, clearedStage) => {
          const accuracy = r.hits / r.notes.length;
          if (lesson) {
            if (complete && id === token.current)
              recordCourseAttempt(readCourseProgress(), { courseId: lesson.id, accuracy, mode: 'echo' });
          } else if (
            selection.first === 1 &&
            selection.last === song.totalBars &&
            !song.id.startsWith('xml-')
          ) {
            if (clearedStage && song === soloCourse) {
              recordCourseAttempt(readCourseProgress(), {
                courseId: stages[clearedStage - 1].id,
                mode: 'echo',
                accuracy,
              });
            }
            if (complete)
              recordCourseAttempt(readCourseProgress(), { courseId: song.id, mode: 'echo', accuracy });
          }
          const durationSec = (phrase.beats * 60) / tempo;
          const offsets = r.notes.flatMap((n) => (n.timingOffsetMs == null ? [] : [n.timingOffsetMs]));
          const cents = r.notes.flatMap((n) => (n.meanCents == null ? [] : [n.meanCents]));
          const mean = (a: number[]) =>
            a.length ? Math.round(a.reduce((s, n) => s + n, 0) / a.length) : null;
          void savePracticeSession({
            id: 'ear-' + Date.now(),
            mode: 'course',
            title: song.title + ' · ' + phrase.first + '–' + phrase.last,
            startedAtIso: new Date(Date.now() - durationSec * 1000).toISOString(),
            durationSec: Math.round(durationSec),
            tempoBpm: tempo,
            hits: r.hits,
            misses: r.notes.length - r.hits,
            accuracy,
            noteResults: r.notes,
            meanTimingOffsetMs: mean(offsets),
            meanCentsError: mean(cents),
            notesSummary: r.text,
          }).catch(() => warn('History is unavailable on this device.'));
        },
      });
      session.current = player;
      player.startPlaying();
    } catch (e) {
      if (id !== token.current) return;
      cancel();
      show(ready(selection.first));
      warn((e as Error).message);
    }
  }
  function select(r: Region, play: boolean, hunt: boolean) {
    navigate('stage');
    setStep(null);
    setFind(hunt);
    cancel();
    setRegion(r);
    if (r.mode !== 'demo') setScore(false);
    setPanel(null);
    show(ready(r.first));
    if (play) void start(r, 0, hunt, false, course, null);
  }
  function demo() {
    void start({ ...region, mode: 'demo' });
  }
  function toggle() {
    if (running) {
      pause();
      return;
    }
    if (step && !checkedInput) return requestLesson(step);
    if (step && completed && !score) return confirmNext();
    if (clip) void playClip(clip);
    else if (score) demo();
    else
      void start(
        region,
        view.phase === 'ready' || (view.phase === 'paused' && !playingBack.current) ? view.round : 0,
      );
  }
  function replay() {
    if (step && !checkedInput) return requestLesson(step);
    if (clip) void playClip(clip);
    else if (score || region.mode === 'demo') demo();
    else if (region.mode === 'backing') void start({ ...region, mode: 'repeat' });
    else void start(region, view.phase === 'done' ? 0 : view.round, find, true);
  }
  function update(next: BandMix) {
    setMix(next);
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        home ||
        panel ||
        e.repeat ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.target instanceof HTMLInputElement ||
        e.defaultPrevented
      )
        return;
      if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
        e.preventDefault();
        toggle();
      }
      if (e.key.toLowerCase() === 'r') replay();
      if (!score && e.key.toLowerCase() === 'h') session.current?.hearTarget();
      if (e.key === 'Escape' && running) pause();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const input = audio.isListening;
  const ending = ['matched', 'done', 'paused'].includes(view.phase);
  const completed = view.phase === 'matched';
  const island = step ? islands[step.index] : null;
  // A guided island can contain several exercises, but never crosses into the next island.
  const exercises = island?.stages.filter((item) => item.lesson === step?.lesson) ?? [];
  const stepNumber = step ? exercises.findIndex((item) => item.id === step.id) + 1 : 0;
  const following = completed && stepNumber ? exercises[stepNumber] : undefined;
  function confirmNext() {
    if (!step) void start(region, view.round, false);
    else if (following) requestLesson(following);
    else replay();
  }
  function recheck() {
    setCheckedInput(false);
    if (step && !home) setPendingLesson(step);
    open('input');
  }
  function backToMap() {
    cancel();
    if (step && history.state?.fromMap) history.back();
    else navigate(step ? 'roadmap' : 'home');
    setStep(null);
    setPractice(null);
    setScore(false);
    show(ready(region.first));
  }
  const free = step?.lesson === 'notes';
  const focused = step ?? practice;
  const reference = hasRecording ? focused?.reference : undefined;
  const performanceStep = step?.lesson === 'finale';
  const instructions = free
    ? 'Match each note at your own pace.'
    : step
      ? `Count four, then start on beat one. Reach ${PASS_PERCENT}% to pass.`
      : '';
  const songTitle = clip ? 'Omnipotent Youth Society · 狗尿馆' : course.title;
  return (
    <main className="spectra">
      {home ? (
        <PathHome
          page={page}
          navigate={navigate}
          imports={imports}
          category={category}
          imported={imports.includes(book)}
          open={open}
          chooseCourse={chooseCourse}
          key={book.id}
          book={book}
          islands={islands}
          start={enterIsland}
          importBook={importBook}
        />
      ) : (
        <div className={'instrument' + (score ? ' reading' : '')}>
          <header className="sm-head">
            <button
              className="back-path"
              aria-label={step ? 'Back to learning path' : 'Back home'}
              title={step ? 'Exit to course' : 'Back home'}
              onClick={backToMap}
            >
              {focused ? <span className="exit-step" aria-hidden="true">×</span> : <Wordmark />}
            </button>
            {step && island ? (
              <div className="lesson-progress">
                <progress
                  aria-label="Lesson progress"
                  max={exercises.length}
                  value={
                    stepNumber -
                    (completed ? 0 : ['answer', 'recall', 'find', 'review'].includes(view.phase) ? 0.5 : 1)
                  }
                />
                <span>
                  {stepNumber} / {exercises.length}
                </span>
              </div>
            ) : (
              <div className="song">
                <span>{songTitle}</span>
              </div>
            )}
            <div className="stage-tools">
              <InputPulse compact open={() => open('input')} />
              {clip ? (
                <button className="scorekey" onClick={() => open('recording')}>
                  Sections
                </button>
              ) : (
                <button className="scorekey" onClick={() => setScore(!score)} aria-pressed={score}>
                  <Icon name="score" />
                  {score ? 'By ear' : 'Score'}
                </button>
              )}
            </div>
          </header>
          {input && !score && (
            <div className="practice-trace" aria-hidden="true">
              <GuitarScope />
            </div>
          )}
          {score ? (
            <MusicStand
              key={course.id}
              course={course}
              bar={view.bar}
              play={demo}
              select={
                focused
                  ? undefined
                  : (n) => {
                      pause();
                      setStep(null);
                      setRegion({ first: n, last: n, mode: 'repeat' });
                      setPanel('section');
                    }
              }
            />
          ) : (
            <div className="ear">
              <div className="eyeline">
                {practice && <span>Play along · Full phrase</span>}
                {step && (
                  <span>
                    {step.name} · {lessonNames[step.lesson]}
                    {view.attempt ? ` · Take ${view.attempt}/3` : ''}
                  </span>
                )}
                {clip ? (
                  <span>{clips[clip.index].name}</span>
                ) : focused ? null : view.stage && view.stages ? (
                  <span>
                    Stage {two(view.stage)} <span className="index">/ {two(view.stages)}</span>
                    {view.step === 'recall'
                      ? ' · Memory'
                      : view.step === 'cue'
                        ? ' · First note'
                        : view.step === 'join'
                          ? ' · Together'
                          : ''}
                  </span>
                ) : (
                  <span>
                    {view.phase === 'recall' ? 'Memory' : running && playingBack.current ? 'Bar' : 'Phrase'}{' '}
                    {two(view.bar)} <span className="index">/ {two(course.totalBars)}</span>
                  </span>
                )}
              </div>
              <h1 aria-live="polite" className={'call ' + view.phase}>
                <span>
                  {step && view.phase === 'count'
                    ? String(view.beat + 1)
                    : step && view.score !== undefined
                      ? view.score + '%'
                      : step && view.phase === 'review'
                        ? 'Checking'
                        : labels[view.phase].replace('\n', ' ')}
                </span>
              </h1>
              {performanceStep && <div className="performance-mode">{island?.scale} · From memory</div>}
              {!clip && !performanceStep && region.mode !== 'backing' && (
                <PhraseGuide
                  course={course}
                  region={region}
                  view={view}
                  listen={() => session.current?.hearTarget()}
                />
              )}
              <div className="aside">
                {completed ? (
                  <div className="cleared">
                    <span>{view.score === 100 ? '◆ Diamond · Perfect take' : view.message}</span>
                    {step && !following ? (
                      <span>Island complete · Use × to return to the map</span>
                    ) : (
                      <>
                        <button onClick={confirmNext}>
                          {following ? lessonNames[following.lesson] + ' · ' + following.name : 'Play in time'} →
                        </button>
                        {step && !panel && input && <GuitarConfirm confirm={confirmNext} />}
                      </>
                    )}
                  </div>
                ) : clip ? (
                  <span>Full mix · self-check</span>
                ) : step && ['count', 'paused', 'ready'].includes(view.phase) && input ? (
                  <span>{instructions}</span>
                ) : practice && !view.message ? (
                  <span>
                    {view.phase === 'answer'
                      ? 'Stay with the band'
                      : 'Listen, then play after the two clicks.'}
                  </span>
                ) : view.message ? (
                  <span role="status">{view.message}</span>
                ) : (
                  (!running || (!input && !playingBack.current)) && (
                    <button className="connect" onClick={() => open('input')}>
                      <i className={input ? 'connected' : ''} />
                      {input
                        ? `Input on · Amp ${audio.ampSettings.enabled ? 'on' : 'off'}`
                        : running
                          ? 'Input off · Connect'
                          : 'Connect guitar'}
                    </button>
                  )
                )}
              </div>
            </div>
          )}
          <footer className="sm-foot">
            <div className="transport">
              <button className="clay" aria-label="Replay phrase" title="Replay phrase (R)" onClick={replay}>
                <Icon name="replay" />
              </button>
              <button
                className="clay primary"
                aria-label={
                  running ? 'Pause' : score ? 'Hear selection' : following ? 'Continue' : 'Play'
                }
                title={running ? 'Pause' : 'Play'}
                onClick={toggle}
              >
                <Icon name={running ? 'pause' : 'play'} />
              </button>
              <button
                className="clay"
                aria-label="Sound settings"
                title="Sound settings"
                onClick={() => open(clip ? 'recording' : 'mix')}
              >
                <Icon name="mix" />
              </button>
            </div>
            {clip ? (
              <>
                <button className="clip-mode" onClick={() => open('recording')}>
                  {clip.mode === 'trade' ? 'Listen & answer' : clip.mode === 'loop' ? 'Loop' : 'Listen once'}{' '}
                  <Icon name="arrow" />
                </button>
                <div className="meter">{(clips[clip.index].to - clips[clip.index].from).toFixed(1)} s</div>
              </>
            ) : (
              <>
                {focused ? (
                  <div className="tempo">
                    {reference !== undefined && (
                      <button onClick={() => void playClip({ index: reference, mode: 'listen' }, true)}>
                        Hear original
                      </button>
                    )}
                  </div>
                ) : (
                  <Tempo
                    bpm={bpm}
                    onChange={(value) => {
                      setBpm(value);
                      if (running) statusText('Tempo changes next round');
                    }}
                  />
                )}
                {free ? (
                  <div className="meter">Free time</div>
                ) : (
                  <div className="meter" aria-label="Four beats per bar">
                    <span>4/4</span>
                    {[0, 1, 2, 3].map((n) => (
                      <i key={n} className={view.beat === n && !ending ? 'lit' : ''} />
                    ))}
                  </div>
                )}
              </>
            )}
          </footer>
          {(warning || status) && (
            <div className="sound-note" role="status">
              {warning || status}
            </div>
          )}
        </div>
      )}
      {input && !panel && <SignalReminder recheck={recheck} />}
      {panel && (
        <SpectraPanels
          panel={panel}
          lockedCourse={!!focused && !home}
          soundCheck={
            pendingLesson
              ? {
                  preferred: preferredInput,
                  context: islands[pendingLesson.index].name + ' · ' + lessonNames[pendingLesson.lesson],
                  label: 'Start ' + lessonNames[pendingLesson.lesson],
                  start: () => {
                    if (!audio.isListening) return;
                    setCheckedInput(true);
                    playStep(pendingLesson);
                  },
                }
              : undefined
          }
          importBook={importBook}
          open={open}
          course={course}
          imported={imported}
          save={save}
          hasRecording={hasRecording}
          clip={clip}
          playClip={playClip}
          volume={volume}
          adjust={(n) => {
            adjust(n);
            if (deck.current) deck.current.volume = n;
          }}
          choose={choose}
          phrases={islands}
          practice={practicePhrase}
          region={region}
          select={select}
          mix={mix}
          update={update}
          find={find}
        />
      )}
    </main>
  );
}

function Tempo({ bpm, onChange }: { bpm: number; onChange: (n: number) => void }) {
  return (
    <div className="tempo">
      <button disabled={bpm <= 40} onClick={() => onChange(Math.max(40, bpm - 2))} aria-label="Slow down">
        <Icon name="minus" />
      </button>
      <span className="rate">
        {bpm} <small>BPM</small>
      </span>
      <button disabled={bpm >= 200} onClick={() => onChange(Math.min(200, bpm + 2))} aria-label="Speed up">
        <Icon name="plus" />
      </button>
    </div>
  );
}
