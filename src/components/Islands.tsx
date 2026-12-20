import { useState, useEffect, useRef } from 'react';
import { courseInfo } from '../data/catalog';
import { PASS_PERCENT } from '../audio/earSession';
import { type SongBook, serializeSongBook } from '../importers/songBook';
import { progress, standardBook, type Island, type Step } from '../data/songPath';
import './islands.css';

function download(book: SongBook, xml = false) {
  const link = document.createElement('a');
  link.download = book.id + (xml ? '.musicxml' : '.json');
  link.href = URL.createObjectURL(
    new Blob([xml ? book.xml : serializeSongBook(book)], {
      type: xml ? 'application/xml' : 'application/json',
    }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
}
export type MapProps = {
  imported: boolean;
  book: SongBook;
  islands: Island[];
  start: (s: Step) => void;
  importBook: (b: SongBook) => void;
};
// Positions are a percentage of the route width, shared by the buttons and their connectors.
const offsets = [0, 1, 0.55, -0.6, -1, -0.3].map((shift) => shift * 13);
const offset = (index: number) => offsets[index % offsets.length];

function Trail({ index, cleared }: { index: number; cleared: boolean }) {
  const delta = offset(index + 1) - offset(index);
  return (
    <svg
      className={cleared ? 'trail trail-complete' : 'trail'}
      width="100%"
      height="100%"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      aria-hidden="true"
      fill="none"
    >
      <path d={`M0 0 C0 50 ${delta} 50 ${delta} 100`} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Islands({ imported, book, islands, start, importBook }: MapProps) {
  const { done, next, diamond, count, total } = progress(islands);
  const entry = courseInfo(book);
  const [selected, select] = useState<Island | null>(null);
  const [error, setError] = useState('');
  return (
    <div className="archipelago">
      <section className="song-summary">
        <div className="home-kicker">
          {entry.kind} · {count} / {total}
        </div>
        <h1>{book.title}</h1>
        <p>{book.artist}</p>
        <div className="route-progress" aria-label={count + ' of ' + total + ' complete'}>
          {islands.map((i) => (
            <span key={i.id}>
              <b style={{ width: (100 * i.stages.filter(done).length) / i.stages.length + '%' }} />
            </span>
          ))}
        </div>
        <details className="course-files">
          <summary>Course files</summary>
          <div className="exports">
            <button onClick={() => download(book)}>Export course ↓</button>
            <button onClick={() => download(book, true)}>MusicXML ↓</button>
            {imported && (
              <button
                onClick={() => {
                  try {
                    importBook(standardBook);
                  } catch {
                    setError('Local storage unavailable.');
                  }
                }}
              >
                Remove import
              </button>
            )}
          </div>
        </details>
        {error && <small role="alert">{error}</small>}
      </section>
      <section className="island-route" aria-label="Course islands">
        <ol>
          {islands.map((item, i) => {
            const current = i === next?.index;
            const cleared = item.stages.every(done);
            const perfect = cleared && diamond(item.stages[item.stages.length - 1]);
            const locked = !current && !cleared;
            return (
              <li key={item.id} style={{ left: offset(i) + '%' }}>
                {i < islands.length - 1 && <Trail index={i} cleared={cleared} />}
                <button
                  aria-current={current ? 'step' : undefined}
                  disabled={locked}
                  data-rank={perfect ? 'diamond' : cleared ? 'complete' : undefined}
                  onClick={() => select(item)}
                >
                  <span className="land">
                    <img className="island-icon" src={item.artwork} alt="" />
                    {cleared && <b>{perfect ? '◆' : '✓'}</b>}
                  </span>
                  <span className="island-name">
                    <small>
                      {String(i + 1).padStart(2, '0')}
                      {current
                        ? ' · Up next'
                        : perfect
                          ? ' · Diamond'
                          : cleared
                            ? ' · Complete'
                            : ' · Locked'}
                    </small>
                    {item.name}
                    <span className="trail-progress">
                      {item.stages.map((s) => (
                        <i key={s.id} className={diamond(s) ? 'diamond' : done(s) ? 'done' : ''} />
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      {selected && <IslandPrompt island={selected} done={done} start={start} close={() => select(null)} />}
    </div>
  );
}

function IslandPrompt({
  island,
  done,
  start,
  close,
}: {
  island: Island;
  done: (s: Step) => boolean;
  start: MapProps['start'];
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const next = island.stages.find((s) => !done(s));
  const finalStage = island.stages[island.stages.length - 1];
  const action = !next ? 'Practice' : next === island.stages[0] ? 'Start' : 'Resume';
  return (
    <dialog className="island-panel" ref={dialog} aria-labelledby="island-prompt-title" onCancel={close}>
      <button className="dismiss" aria-label="Close" onClick={close}>
        ×
      </button>
      <img src={island.artwork} alt="" />
      <div className="home-kicker">
        {island.scale} · {finalStage.course.tempoBpm} BPM
      </div>
      <h2 id="island-prompt-title">{island.name}</h2>
      <p>{island.description}</p>
      {!next && <p>Play the full phrase again. Reach {PASS_PERCENT}% to pass or 100% for a diamond.</p>}
      <button
        className="home-play"
        onClick={() => {
          close();
          start(next ?? finalStage);
        }}
      >
        {action}
        <span aria-hidden>→</span>
      </button>
    </dialog>
  );
}
