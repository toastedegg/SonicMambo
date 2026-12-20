import { useMemo } from 'react';
import { catalog } from '../data/catalog';
import { buildPath, progress } from '../data/songPath';
import type { SongBook } from '../importers/songBook';
import './catalog.css';

type Props = {
  category?: string;
  browse: (name: string) => void;
  imports: SongBook[];
  choose: (book: SongBook) => void;
  upload: () => void;
};

function CourseCard({
  kind,
  book,
  icon,
  choose,
}: {
  kind: string;
  book: SongBook;
  icon: string;
  choose: Props['choose'];
}) {
  const islands = useMemo(() => buildPath(book), [book]);
  const { count, total } = progress(islands);
  return (
    <button className="catalog-card" onClick={() => choose(book)}>
      <span className="home-kicker">{kind}</span>
      <img src={icon} alt="" />
      <strong>{book.title}</strong>
      <span>{kind === 'Song course' ? book.artist : book.islands[0].scale}</span>
      <progress max={total} value={count} aria-label="Course progress" />
      <span>
        {count} / {total} islands <b aria-hidden>→</b>
      </span>
    </button>
  );
}
export function Catalog({ category, browse, imports, choose, upload }: Props) {
  const courses = catalog(imports);
  const categories = Array.from(new Set(courses.map((item) => item.category)));
  const visible = courses.filter((item) => item.category === category);
  return (
    <section className="course-catalog">
      <div className="home-kicker">{category ? 'Course catalog' : 'Learn by ear'}</div>
      <h1>{category ?? 'Explore courses'}</h1>
      <div className="catalog-cards">
        {category
          ? visible.map((item) => <CourseCard key={item.book.id} {...item} choose={choose} />)
          : categories.map((name) => {
              const items = courses.filter((item) => item.category === name);
              return (
                <button key={name} className="catalog-card category" onClick={() => browse(name)}>
                  <span className="home-kicker">
                    Style · {items.length} {items.length === 1 ? 'course' : 'courses'}
                  </span>
                  <img alt="" src={items[0].icon} />
                  <strong>{name}</strong>
                  <span>
                    {Array.from(new Set(items.map((item) => item.kind))).join(' · ')} <b aria-hidden>→</b>
                  </span>
                </button>
              );
            })}
        {category && !visible.length && <p>No courses in this category yet.</p>}
        {!category && (
          <button className="catalog-card upload-course" onClick={upload}>
            <span aria-hidden>＋</span>Import a course
          </button>
        )}
      </div>
    </section>
  );
}
