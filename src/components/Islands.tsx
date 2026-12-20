import { useState, useEffect, useRef } from 'react';
import { courseInfo } from '../data/catalog';
import { type SongBook, serializeSongBook } from '../importers/songBook';
import { labels, progress, standardBook, type Island, type Step } from '../data/songPath';
import lessonArt from '../../art/lessons.json';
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
const goals = {
  notes: 'Take your time',
  groove: 'Play with the band',
  finale: 'Play from memory',
};

export function Islands({ imported, book, islands, start, importBook }: MapProps) {
  const { chapters, next, count, total } = progress(islands);
  const entry = courseInfo(book);
  const current = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Reopen a long course at the next playable island.
    const node = current.current;
    if (node && node.getBoundingClientRect().bottom > window.innerHeight) {
      node.scrollIntoView({ block: 'center' });
    }
  }, []);
  const [error, setError] = useState('');
  return (
    <div className="archipelago">
      <section className="song-summary">
        <div className="home-kicker">
          {entry.kind} · {count} / {total} islands
        </div>
        <h1>{book.title}</h1>
        <p>{book.artist}</p>
        <div
          className="route-progress"
          role="progressbar"
          aria-label="Islands complete"
          aria-valuenow={count}
          aria-valuemin={0}
          aria-valuemax={total}
        >
          {chapters.map(({ phrase, lessons }) => (
            <span key={phrase.id}>
              {lessons.map(({ key, complete }) => (
                <b key={key} className={complete ? 'done' : ''} />
              ))}
            </span>
          ))}
        </div>
        {next ? (
          <>
            <button className="path-next" onClick={() => start(next.entry)}>
              <span className="home-kicker">Up next</span>
              <span>
                {islands[next.entry.index].name} · {labels[next.lesson]} <b aria-hidden>↗</b>
              </span>
            </button>
            <p className="phrase-tip">{islands[next.entry.index].description}</p>
          </>
        ) : (
          <p className="course-clear">✓ Course complete</p>
        )}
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
        {chapters.map(({ phrase, lessons }, i) => (
          <section className="phrase-path" key={phrase.id} aria-labelledby={'phrase-' + i}>
            <div className="phrase-heading">
              <div>
                <span className="home-kicker">
                  Phrase {String(i + 1).padStart(2, '0')} · {phrase.scale}
                </span>
                <h2 id={'phrase-' + i}>{phrase.name}</h2>
              </div>
              <img src={phrase.artwork} alt="" />
            </div>
            {i === next?.entry.index && <p className="phrase-tip">{phrase.description}</p>}
            <ol>
              {lessons.map((island) => {
                const active = island === next;
                const { lesson, complete, diamond, entry, steps, completedSteps } = island;
                const rank = complete ? (diamond ? 'diamond' : 'complete') : active ? 'current' : 'locked';
                const action = complete
                  ? 'Practice'
                  : !active
                    ? 'Locked'
                    : completedSteps
                      ? 'Resume'
                      : 'Start';
                return (
                  <li key={island.key} data-rank={rank}>
                    <button
                      ref={active ? current : undefined}
                      aria-current={active ? 'step' : undefined}
                      disabled={rank === 'locked'}
                      aria-label={
                        action +
                        ' ' +
                        phrase.name +
                        ' · ' +
                        labels[lesson] +
                        (diamond ? ' · Diamond' : complete ? ' · Complete' : '')
                      }
                      onClick={() => start(entry)}
                    >
                      <span className="land">
                        <img src={lessonArt[lesson]} alt="" />
                        {complete && <b>{diamond ? '◆' : '✓'}</b>}
                      </span>
                      <span className="island-name">
                        {labels[lesson]}
                        <small>
                          {complete
                            ? diamond
                              ? 'Diamond · Practice'
                              : 'Complete · Practice'
                            : active && completedSteps
                              ? entry.name
                              : goals[lesson]}
                        </small>
                        {steps.length > 1 && active && (
                          <span className="trail-progress" aria-hidden>
                            {steps.map((step, index) => (
                              <i key={step.id} className={index < completedSteps ? 'done' : ''} />
                            ))}
                          </span>
                        )}
                      </span>
                      {active && (
                        <span className="path-action">
                          {action} <b>→</b>
                        </span>
                      )}
                      {rank === 'locked' && (
                        <svg
                          className="path-lock"
                          viewBox="0 0 20 22"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          aria-hidden
                        >
                          <rect x="2" y="9" width="16" height="11" rx="3" />
                          <path d="M5 9V6a5 5 0 0 1 10 0v3" />
                        </svg>
                      )}
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        ))}
      </section>
    </div>
  );
}
