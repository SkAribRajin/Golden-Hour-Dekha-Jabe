import clio from '../assets/clio-full.jpg';
import { BANKS } from '../lib/banks.ts';

const CENTRE = 300;
const BARS = [
  { distance: 268, width: 210 },
  { distance: 236, width: 150 },
  { distance: 206, width: 90 },
];

/** The five banks as one ring around Clio: no bank can follow the money alone. */
export function BankRing() {
  return (
    <svg viewBox="0 0 600 600" className="h-full w-full" role="img" aria-label="Clio in the middle of a ring made of the five banks">
      <defs>
        <pattern id="dots" width="5" height="5" patternUnits="userSpaceOnUse">
          <rect width="3" height="1.6" fill="var(--color-text)" opacity="0.62" />
        </pattern>
        <radialGradient id="fade" r="0.5">
          <stop offset="0.72" stopColor="#fff" />
          <stop offset="1" stopColor="#000" />
        </radialGradient>
        <mask id="round"><circle cx={CENTRE} cy={CENTRE} r="186" fill="url(#fade)" /></mask>
      </defs>
      <g className="animate-turn">
        {BANKS.map((bank, index) => (
          <g key={bank.id} transform={`rotate(${index * 72} ${CENTRE} ${CENTRE})`}>
            {BARS.map(({ distance, width }) => (
              <rect key={distance} x={CENTRE - width / 2} y={CENTRE - distance} width={width} height="20" rx="4" fill="url(#dots)" />
            ))}
          </g>
        ))}
      </g>
      <image href={clio} x="114" y="76" width="372" height="496" mask="url(#round)" />
    </svg>
  );
}
