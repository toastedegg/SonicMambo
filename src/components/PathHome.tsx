import { InputPulse } from './InputPulse';
import { Islands, type MapProps } from './Islands';
import { courseInfo } from '../data/catalog';
import { Catalog } from './Catalog';
import type { SongBook } from '../importers/songBook';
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
  chooseCourse: (book: SongBook) => void;
  page: 'home' | 'catalog' | 'category' | 'roadmap';
  navigate: (page: Props['page'], book?: SongBook, category?: string) => void;
  imports: SongBook[];
  category: string;
  open: (panel: Panel) => void;
} & MapProps;

export function PathHome({ chooseCourse, open, page, navigate, imports, category, ...props }: Props) {
  const back =
    page === 'category' ? 'catalog' : page === 'roadmap' ? 'category' : page === 'home' ? 'catalog' : 'home';
  const parent = courseInfo(props.book).category;
  return (
    <div className="path-home">
      <header>
        <button aria-label="Sonic Mambo home" onClick={() => navigate('home')}>
          <Wordmark />
        </button>
        <nav aria-label="Guitar practice">
          <button onClick={() => navigate(back, undefined, parent)}>
            {page === 'home'
              ? 'Courses'
              : back === 'catalog'
                ? 'Catalog'
                : back === 'category'
                  ? parent
                  : 'Home'}
          </button>
          <button onClick={() => open('songs')}>Library</button>
          <button onClick={() => open('history')}>History</button>
          <InputPulse open={() => open('input')} />
        </nav>
      </header>
      {page === 'category' || page === 'catalog' ? (
        <Catalog
          category={page === 'category' ? category : undefined}
          browse={(name) => navigate('category', undefined, name)}
          imports={imports}
          choose={chooseCourse}
          upload={() => open('import')}
        />
      ) : page === 'home' ? (
        <div className="lobby">
          <div className="lobby-intro">
            <div className="home-kicker">Guitar practice</div>
            <h1>
              Play by <em>ear.</em>
            </h1>
            <p>Listen to a riff. Find it on your guitar. Bring it back from memory.</p>
            <button className="home-play" onClick={() => navigate('catalog')}>
              Explore courses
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
                Bring a score<small>MusicXML or course JSON</small>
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
        <Islands {...props} />
      )}
    </div>
  );
}
