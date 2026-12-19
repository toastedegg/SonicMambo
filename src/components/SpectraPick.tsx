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

export function SpectraPick() {
  const paper = useRef<HTMLDivElement>(null);
  useEffect(() => {
    paper.current!.style.backgroundImage = grain();
  }, []);
  return (
    <>
      <div className="field" aria-hidden="true">
        <div className="pick-shell">
          <img width="1080" height="1200" src="/spectra-pick.webp" alt="" draggable="false" />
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
