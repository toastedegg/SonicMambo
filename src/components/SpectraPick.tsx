import { useEffect, useRef } from 'react';

function grain() {
  const c = document.createElement('canvas');
  c.width = c.height = 230;
  const g = c.getContext('2d')!,
    bits = g.createImageData(230, 230);
  let seed = 72648;
  const rand = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let n = 0; n < bits.data.length; n += 4) {
    const light = 128 + (rand() + rand() + rand() - 1.5) * 99;
    bits.data[n] = light;
    bits.data[n + 1] = light;
    bits.data[n + 2] = light;
    bits.data[n + 3] = 255;
  }
  g.putImageData(bits, 0, 0);
  return 'url("' + c.toDataURL() + '")';
}
export function SpectraPick({ level }: { level: () => number }) {
  const shell = useRef<HTMLDivElement>(null);
  const paper = useRef<HTMLDivElement>(null);
  const signal = useRef(level);
  signal.current = level;

  useEffect(() => {
    const pick = shell.current!;
    paper.current!.style.backgroundImage = grain();
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    let raf = 0,
      previous = 0,
      amount = 0,
      phase = 0;
    function tick(time: number) {
      if (time - previous > 30) {
        previous = time;
        const value = signal.current();
        amount += (value - amount) * (value > amount ? 0.32 : 0.12);
        if (amount > 0.001) {
          phase += amount * 0.083;
          pick.style.setProperty('--tilt', amount * 3 * Math.sin(phase) + 'deg');
          pick.style.setProperty('--lift', -3.6 * amount + '%');
          pick.style.setProperty('--sheen', String(0.1 + amount * 0.65));
          pick.style.setProperty('--scatter', 3.0 * amount * Math.sin(phase * 0.74) + '%');
          pick.style.setProperty('--reflection', 50 + 48 * Math.sin(phase * 0.74) + '%');
        } else if (amount > 0) {
          amount = 0;
          pick.removeAttribute('style');
        }
      }
      raf = requestAnimationFrame(tick);
    }
    function change() {
      cancelAnimationFrame(raf);
      pick.removeAttribute('style');
      if (!motion.matches) raf = requestAnimationFrame(tick);
    }
    change();
    motion.addEventListener('change', change);
    return () => {
      motion.removeEventListener('change', change);
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <>
      <div className="field" aria-hidden="true">
        <div className="pick-shell" ref={shell}>
          <img width="1080" height="1200" src="/spectra-pick.webp" alt="" draggable="false" />
          <svg className="pick-inlay" viewBox="17.5 37 64 64">
            <path
              fillRule="evenodd"
              d="M49.5 37a32 32 0 1 1 0 64a32 32 0 1 1 0-64Z M29 84L34 54H40L49.5 68L59 54H65L70 84H60L58.5 71L49.5 83L40.5 71L39 84Z"
            />
          </svg>
          <i className="prism" />
          <i className="reflection" />
          <i className="glint first" />
          <i className="glint second" />
        </div>
      </div>
      <div className="grain" ref={paper} aria-hidden="true" />
    </>
  );
}
