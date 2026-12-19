// A bundle of light traces for the course cover. Only the listening cue appears during play.
export function PhraseLight({ stage }: { stage: number }) {
  const curves = [
    [0, -8, -68, 56, 19, -16, 8, 0],
    [0, 6, 21, -18, -46, 58, -16, 0],
    [0, -53, 39, -9, -28, 54, -6, 0],
  ][stage - 1];
  return (
    <svg aria-hidden="true" className="phrase-light" viewBox="0 -95 420 190" fill="none">
      <defs>
        <linearGradient id="spectral-silk">
          <stop stopColor="#6679fa" stopOpacity="0" />
          <stop offset=".18" stopColor="#737ffe" />
          <stop offset=".29" stopColor="#9ae5ff" />
          <stop offset=".38" stopColor="#c8ffdf" />
          <stop offset=".46" stopColor="#fff4c3" />
          <stop offset=".53" stopColor="#fba7b5" />
          <stop offset=".64" stopColor="#e999ff" />
          <stop offset=".79" stopColor="#ab9bff" />
          <stop offset="1" stopColor="#4361fc" stopOpacity="0" />
        </linearGradient>
      </defs>
      <g stroke="url(#spectral-silk)" strokeWidth=".9">
        {Array.from({ length: 54 }, (_, i) => {
          const u = i / 53;
          const y = curves.map((a, j) =>
            Math.round(
              a * Math.cos(2.3 * u) +
                Math.sin((Math.PI * j) / 7) * (24 * Math.sin(u * 3.8 + j * 1.6) + 14 * (u - 0.5)),
            ),
          );
          const x = (j: number) => 60 * j + 15 * Math.sin((j * Math.PI) / 7) * (2 * u - 1);
          const d = y
            .slice(1)
            .map((to, j) => {
              const mid = (x(j) + x(j + 1)) / 2;
              return 'C' + mid + ' ' + y[j] + ' ' + mid + ' ' + to + ' ' + x(j + 1) + ' ' + to;
            })
            .join('');
          return <path key={i} d={'M0 0' + d} opacity={i % 9 === 0 ? 0.95 : 0.25 + 0.24 * Math.cos(u * 5)} />;
        })}
      </g>
    </svg>
  );
}
