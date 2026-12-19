import { useState } from 'react';
import { stages, stageProgress } from '../data/leadCourse';
import { SpectraPick } from './SpectraPick';
import type { Panel } from './SpectraPanels';
import './pathHome.css';

export function Wordmark() {
  return (
    <span className="sm-brand">
      <svg className="sm-logo" viewBox="0 0 100 100" aria-hidden="true">
        <use href="/favicon.svg#mambo-foil" />
      </svg>
      <span>Sonic Mambo</span>
    </span>
  );
}

type Props = {
  connected: boolean;
  roadmap: boolean;
  navigate: (map: boolean) => void;
  open: (panel: Panel) => void;
  start: (round: number) => void;
};

export function PathHome({ connected, open, start, roadmap, navigate }: Props) {
  const [{ cleared, next, finished }] = useState(stageProgress);
  const [selected, select] = useState(next);
  const step = stages[selected];
  const count = cleared.filter(Boolean).length;
  const action = cleared[selected]
    ? 'Play again'
    : selected === next && count > 0
      ? 'Continue'
      : 'Start stage';
  return (
    <div className="path-home">
      <header>
        <button aria-label="Sonic Mambo home" onClick={() => navigate(false)}>
          <Wordmark />
        </button>
        <nav aria-label="Guitar practice">
          <button aria-current={roadmap ? 'page' : undefined} onClick={() => navigate(!roadmap)}>
            {roadmap ? 'Home' : 'Course'}
          </button>
          <button onClick={() => open('songs')}>Library</button>
          <button onClick={() => open('history')}>History</button>
          <button className="home-input" onClick={() => open('input')}>
            <i className={connected ? 'connected' : ''} />
            {connected ? 'Input on' : 'Connect guitar'}
          </button>
        </nav>
      </header>
      {!roadmap ? (
        <div className="lobby">
          <div className="lobby-intro">
            <div className="home-kicker">Guitar practice</div>
            <h1>
              Play by <em>ear.</em>
            </h1>
            <p>Listen to a riff. Find it on your guitar. Bring it back from memory.</p>
            <button className="home-play" onClick={() => navigate(true)}>
              {count && !finished ? 'Continue course' : 'Explore course'}
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <path d="M2 10h15m-7-7 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
          </div>
          <div className="home-art">
            <SpectraPick />
          </div>
          <div className="instruments">
            <button onClick={() => open('songs')}>
              <svg viewBox="0 0 24 24">
                <path d="M3 4v16M8 4v16m5-16 5 16M15 4l5 16" />
              </svg>
              <span>
                Practice library<small>Choose a phrase or loop</small>
              </span>
            </button>
            <button onClick={() => open('import')}>
              <svg viewBox="0 0 24 24">
                <path d="M12 15V3m-5 5 5-5 5 5M3 15v5h18v-5" />
              </svg>
              <span>
                Bring a score<small>Import MusicXML</small>
              </span>
            </button>
            <button onClick={() => open('setup')}>
              <svg viewBox="0 0 24 24">
                <path d="M3 17a10 10 0 0 1 18 0M12 17l4-8M12 6V4M6 9 4 7m14 2 2-2" />
                <circle cx="12" cy="17" r="2" />
              </svg>
              <span>
                Guitar setup<small>Tuner, input and amp</small>
              </span>
            </button>
          </div>
        </div>
      ) : (
        <div className="home-body">
          <section className="home-road" aria-label="Learning path">
            <h1>Learn by ear</h1>
            <p>Listen to a phrase, echo it on guitar, then play it from memory.</p>
            <div className="home-progress">
              <span>Lead guitar</span>
              <span>{finished ? 'Complete' : count + ' of ' + stages.length + ' complete'}</span>
            </div>
            <ol>
              {stages.map((item, i) => (
                <li key={item.id}>
                  <button aria-pressed={i === selected} onClick={() => select(i)}>
                    <span className="home-stop">{cleared[i] ? '✓' : String(i + 1).padStart(2, '0')}</span>
                    <span>
                      {item.name}
                      <small>
                        {cleared[i] ? 'Completed' : ['First phrase', 'Second phrase', 'Full passage'][i]}
                      </small>
                    </span>
                    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
                      <path d="M6 3l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  </button>
                </li>
              ))}
            </ol>
            <button className="home-import" onClick={() => open('songs')}>
              More practice options ↗
            </button>
          </section>
          <section className="home-current" aria-label="Selected stage">
            <div className="home-art">
              <SpectraPick />
            </div>
            <div aria-live="polite" className="home-caption">
              <div className="home-kicker">
                {selected === next && !finished ? 'Up next' : 'Stage'} <span> / </span> 0{step.stage}
              </div>
              <h2>{step.name}</h2>
              <p>{step.hint}</p>
            </div>
            <button className="home-play" onClick={() => start(step.round)}>
              {action}
              <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
                <path d="M2 10h15m-7-7 7 7-7 7" fill="none" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
          </section>
        </div>
      )}
    </div>
  );
}
