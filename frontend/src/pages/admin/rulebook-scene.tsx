import type { CSSProperties, ReactNode } from 'react';
import { taka } from '../../lib/format.ts';
import type { Scene } from './rulebook-slides.ts';

const order = (index: number) => ({ '--i': index }) as CSSProperties;
const CLIO = 'var(--color-clio)';
const FROZEN = 'var(--color-frozen)';
const LINE = 'var(--color-line)';

/** A small moving picture of one rule. The words beside it say the same, so nobody needs the picture. */
export function RuleScene({ scene }: { scene: Scene }) {
  return <svg viewBox="0 0 480 300" className="scene h-auto w-full" aria-hidden fill="none" fontSize="15" fontWeight="600">{draw(scene)}</svg>;
}

function draw(scene: Scene): ReactNode {
  switch (scene.name) {
    case 'proof': return <><Papers items={scene.items} /><Snow x={398} y={150} delay={scene.items.length} /></>;
    case 'release': return <><Papers items={scene.items} /><Lock /></>;
    case 'limit': return <Limit amount={scene.amount} above={scene.above} />;
    case 'split': return <Split amount={scene.amount} />;
    case 'once': return <Once />;
    case 'clock': return <Clock words={scene.words} />;
    case 'night': return <Night from={scene.from} to={scene.to} />;
  }
}

function Papers({ items }: { items: string[] }) {
  const top = 150 - items.length * 37;
  return (
    <>
      {items.map((item, index) => (
        <g key={item} transform={`translate(24 ${top + index * 74})`}>
          <g className="scene-in" style={order(index)}>
            <path d="M0 0H238V46L226 58H0Z" fill="var(--color-raised)" stroke={LINE} />
            <text x="54" y="35" fill="var(--color-text)">{item}</text>
          </g>
          <g className="scene-pop" style={order(index)}><circle cx="28" cy="29" r="13" fill={CLIO} /><path d="M22 29.5 26.5 34 35 24.5" stroke="var(--color-ink)" strokeWidth="3" /></g>
        </g>
      ))}
      <path className="scene-pop" style={order(items.length)} d="M280 150H322M312 140 323 150 312 160" stroke="var(--color-muted)" strokeWidth="3" />
    </>
  );
}

function Snow({ x, y, delay }: { x: number; y: number; delay: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <g className="scene-pop" style={order(delay + 1)}>
        <circle r="54" fill={FROZEN} fillOpacity="0.14" stroke={FROZEN} strokeWidth="2" />
        {[0, 60, 120].map((turn) => <path key={turn} transform={`rotate(${turn})`} d="M0-34V34M-9-26 0-17 9-26M-9 26 0 17 9 26" stroke={FROZEN} strokeWidth="4" strokeLinecap="round" />)}
      </g>
    </g>
  );
}

function Lock() {
  return (
    <g stroke={CLIO} strokeWidth="5">
      <path className="scene-lift" d="M376 138V112A24 24 0 0 1 424 112V138" />
      <rect x="360" y="138" width="80" height="62" rx="4" fill="var(--color-raised)" /><circle cx="400" cy="169" r="6" fill={CLIO} />
    </g>
  );
}

function Limit({ amount, above }: { amount: number; above: string }) {
  return (
    <>
      <rect x="24" y="138" width="432" height="34" fill="var(--color-raised)" />
      <rect className="scene-grow" x="24" y="138" width="400" height="34" fill="var(--color-unsure)" opacity="0.55" />
      <rect className="scene-grow" x="24" y="138" width="236" height="34" fill={CLIO} />
      <path d="M260 96V196" stroke="var(--color-text)" strokeWidth="3" strokeDasharray="6 5" />
      <text x="260" y="82" textAnchor="middle" fontSize="22" fill="var(--color-text)">{taka(amount)}</text>
      <text x="142" y="224" textAnchor="middle" fill={CLIO}>Goes straight on</text>
      <g className="scene-stamp"><rect x="284" y="204" width="160" height="40" fill="var(--color-raised)" stroke="var(--color-unsure)" strokeWidth="2" /><text x="364" y="229" textAnchor="middle" fill="var(--color-unsure)">{above}</text></g>
    </>
  );
}

function Split({ amount }: { amount: number }) {
  return (
    <>
      <g className="scene-in"><rect x="24" y="86" width="110" height="128" fill="var(--color-urgent)" fillOpacity="0.16" stroke="var(--color-urgent)" strokeWidth="2" /><text x="79" y="145" textAnchor="middle" fill="var(--color-text)">A larger</text><text x="79" y="166" textAnchor="middle" fill="var(--color-text)">amount</text></g>
      {[0, 1, 2].map((index) => (
        <g key={index}>
          <path d={`M138 150C190 150 190 ${70 + index * 80} 236 ${70 + index * 80}`} stroke={LINE} strokeWidth="3" />
          <g className="scene-pop" style={order(index + 1)}><rect x="240" y={42 + index * 80} width="212" height="56" fill={FROZEN} fillOpacity="0.14" stroke={FROZEN} strokeWidth="2" /><text x="346" y={75 + index * 80} textAnchor="middle" fill={FROZEN}>{index < 2 ? `${taka(amount)} at most` : 'The rest'}</text></g>
        </g>
      ))}
    </>
  );
}

function Once() {
  return (
    <>
      {['First request', 'Second request'].map((words, index) => (
        <g key={words} transform={`translate(${30 + index * 222} 92)`}>
          <g className="scene-in" style={order(index * 2)} opacity={index ? 0.55 : 1}><path d="M0 0H198V102L184 116H0Z" fill="var(--color-raised)" stroke={LINE} /><text x="18" y="32" fill="var(--color-text)">{words}</text></g>
          <g className="scene-stamp" style={order(index * 2)}>
            <circle cx="99" cy="74" r="26" stroke={index ? 'var(--color-urgent)' : CLIO} strokeWidth="4" />
            <path d={index ? 'M89 64 109 84M109 64 89 84' : 'M87 75 96 84 112 65'} stroke={index ? 'var(--color-urgent)' : CLIO} strokeWidth="5" />
          </g>
        </g>
      ))}
    </>
  );
}

function Clock({ words }: { words: string }) {
  return (
    <>
      <circle cx="240" cy="150" r="104" fill="var(--color-raised)" stroke={FROZEN} strokeWidth="4" />
      {Array.from({ length: 12 }, (_, index) => <path key={index} d="M240 58V70" stroke="var(--color-muted)" strokeWidth="3" style={{ transformBox: 'view-box', transformOrigin: '240px 150px', transform: `rotate(${index * 30}deg)` }} />)}
      <path className="scene-hand" d="M240 150V76" stroke={FROZEN} strokeWidth="5" strokeLinecap="round" />
      <circle cx="240" cy="150" r="8" fill={FROZEN} />
      <text x="240" y="288" textAnchor="middle" fontSize="24" fill="var(--color-text)">{words}</text>
    </>
  );
}

function Night({ from, to }: { from: string; to: string }) {
  return (
    <>
      {[[90, 60], [180, 36], [300, 50], [396, 84], [140, 110], [340, 120]].map(([x, y], index) => <circle key={x} className="scene-pop" style={order(index / 2)} cx={x} cy={y} r="3" fill="var(--color-text)" />)}
      <path className="scene-pop" d="M262 50A52 52 0 1 0 292 138 44 44 0 1 1 262 50Z" fill="var(--color-unsure)" />
      <rect x="40" y="214" width="400" height="10" fill="var(--color-raised)" /><rect className="scene-grow" x="110" y="214" width="260" height="10" fill={CLIO} />
      <text x="110" y="252" textAnchor="middle" fontSize="20" fill="var(--color-text)">{from}</text><text x="370" y="252" textAnchor="middle" fontSize="20" fill="var(--color-text)">{to}</text>
      <text x="240" y="196" textAnchor="middle" fill={CLIO}>Night desk</text>
    </>
  );
}
