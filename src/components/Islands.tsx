import { useState } from 'react';
import { PASS_PERCENT } from '../audio/earSession';
import { type SongBook, serializeSongBook } from '../importers/songBook';
import { labels, progress, standardBook, type Island, type Step } from '../data/songPath';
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

export function Islands({ book, islands, start, importBook }: MapProps) {
  const { done, next, gold, count, total } = progress(islands);
  // Resolve the current step from the latest book, including when an edited copy is re-imported.
  const [selectedId, select] = useState<string>();
  const selection =
    islands.flatMap((item) => item.stages).find((step) => step.id === selectedId) ??
    next ??
    islands[0].stages[0];
  const island = islands[selection.index];
  const [error, setError] = useState('');
  const lesson = selection.lesson;
  const instructions =
    lesson === 'notes'
      ? 'Listen for two clicks. Match the notes at your pace.'
      : lesson === 'groove'
        ? 'Count four. Come in on the kick and play with the boxes.'
        : `Play from memory on beat one. Reach ${PASS_PERCENT}% to pass and 100% for gold.`;
  const move = (i: Island) => select((i.stages.find((s) => !done(s)) ?? i.stages[0]).id);
  return (
    <div className="archipelago">
      <section className="song-summary">
        <div className="home-kicker">
          Song course · {count} / {total}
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
        <div className="exports">
          <button onClick={() => download(book)}>Export course ↓</button>
          <button onClick={() => download(book, true)}>MusicXML ↓</button>
          {book !== standardBook && (
            <button
              onClick={() => {
                try {
                  importBook(standardBook);
                } catch {
                  setError('Local storage unavailable.');
                }
              }}
            >
              Restore song
            </button>
          )}
        </div>
        {error && <small role="alert">{error}</small>}
      </section>
      <section className="island-route" aria-label="Song islands">
        <ol>
          {islands.map((item, i) => {
            const current = i === selection.index;
            const cleared = item.stages.every(done);
            return (
              <li key={item.id} style={{ left: offset(i) + '%' }}>
                {i < islands.length - 1 && <Trail index={i} cleared={cleared} />}
                <button aria-pressed={current} onClick={() => move(item)}>
                  <span className="land">
                    <img className="island-icon" src={item.artwork} alt="" />
                    {cleared && <b>{gold(item.stages[item.stages.length - 1]) ? '★' : '✓'}</b>}
                  </span>
                  <span className="island-name">
                    <small>
                      {String(i + 1).padStart(2, '0')}
                      {i === next?.index ? ' · Up next' : cleared ? ' · Complete' : ''}
                    </small>
                    {item.name}
                    <span className="trail-progress">
                      {item.stages.map((s) => (
                        <i key={s.id} className={gold(s) ? 'gold' : done(s) ? 'done' : ''} />
                      ))}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </section>
      <section className="island-panel" aria-label="Island lessons">
        <div className="home-kicker">
          Island {String(selection.index + 1).padStart(2, '0')} · {island.scale}
        </div>
        <h2>{island.name}</h2>
        <p>{island.description}</p>
        <div className="steps">
          {island.stages.map((s, i) => (
            <button key={s.id} aria-pressed={selection === s} onClick={() => select(s.id)}>
              <span>{gold(s) ? '★' : done(s) ? '✓' : i + 1}</span>
              {labels[s.lesson]}
              {island.parts.length > 1 && s.lesson !== 'finale' && <> · {s.name}</>}
            </button>
          ))}
        </div>
        <div aria-live="polite" className="step-hint">
          {instructions}
        </div>
        <button className="home-play" onClick={() => start(selection)}>
          {done(selection) ? 'Replay ' : selection === next && count ? 'Continue · ' : 'Start '}
          {labels[lesson]} <span aria-hidden="true">→</span>
        </button>
      </section>
    </div>
  );
}
