import type { MapMove, MapStop } from '../../../backend/src/portal/shapes.ts';
import { bankName } from '../lib/banks.ts';
import { taka, time } from '../lib/format.ts';
import { role } from '../lib/words.ts';
import { BOX, placeStops, type Flow, type PlacedStop } from './map-layout.ts';

const EDGE: Record<string, string> = { urgent: 'var(--color-urgent)', unsure: 'var(--color-unsure)', plain: 'var(--color-muted)' };
const THICKEST = 12;
const MARGIN = 6;
/** Room under the accounts for a payment that goes back to an earlier account. */
const RETURN_SPACE = 48;

/** Draws the stolen money from the victim to where it stopped, bank by bank. Accounts that `moves` has not reached yet are faint. */
export function MoneyMap({ stops, moves, allMoves }: { stops: MapStop[]; moves: MapMove[]; allMoves: MapMove[] }) {
  const { placed, flows, width, height } = placeStops(stops, allMoves, moves);
  const most = Math.max(...allMoves.map((move) => move.amount), ...flows.map((flow) => flow.amount));
  const hasReturn = placeStops(stops, allMoves, allMoves).flows.some(goesBack);
  const isReached = (stop: PlacedStop) => stop.role === 'VICTIM' || flows.some((flow) => flow.from.key === stop.key || flow.to.key === stop.key);
  const size = { width: width + MARGIN * 2, height: height + MARGIN * 2 + (hasReturn ? RETURN_SPACE : 0) };
  return (
    <>
      <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Money map. The same payments are listed below it.">
        <svg viewBox={`${-MARGIN} ${-MARGIN} ${size.width} ${size.height}`} style={{ width: size.width, minWidth: size.width * 0.8, maxWidth: '100%' }} className="mx-auto h-auto" aria-hidden>
          <defs>
            <pattern id="frozen" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="var(--color-frozen)" /><rect width="3" height="8" fill="var(--color-ink)" opacity="0.28" />
            </pattern>
            <marker id="arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8z" fill="var(--color-text)" /></marker>
          </defs>
          {flows.map((flow) => <FlowLine key={`${flow.from.key}-${flow.to.key}`} flow={flow} thickness={Math.max(2, (flow.amount / most) * THICKEST)} />)}
          {placed.map((stop) => <Stop key={stop.key} stop={stop} isReached={isReached(stop)} />)}
          {flows.map((flow) => <FlowLabel key={`${flow.from.key}-${flow.to.key}`} flow={flow} />)}
        </svg>
      </div>
      <details className="mt-3">
        <summary className="w-fit text-sm text-muted hover:text-text">The same as a list</summary>
        <ol className="mt-2 space-y-1">
          {moves.map((move) => <li key={`${move.ref}-${move.from}-${move.to}`}><span className="font-mono text-sm text-muted">{time(move.at)}</span> {taka(move.amount)} from {nameOf(stops, move.from)} to {nameOf(stops, move.to)}</li>)}
          {stops.filter((stop) => stop.frozen > 0).map((stop) => <li key={stop.key} className="text-frozen">{taka(stop.frozen)} is frozen in {nameOf(stops, stop.key)}</li>)}
        </ol>
      </details>
    </>
  );
}

function Stop({ stop, isReached }: { stop: PlacedStop; isReached: boolean }) {
  const { word, tone } = role(stop.role);
  const isCash = stop.role === 'CASH';
  const bottom = stop.frozen > 0 ? `${taka(stop.frozen)} frozen` : isCash ? taka(stop.received) : word;
  return (
    <g transform={`translate(${stop.x} ${stop.y})`} opacity={isReached ? 1 : 0.3} className="transition-opacity duration-300">
      <path d={`M0 0H${BOX.width}V${BOX.height - 12}L${BOX.width - 12} ${BOX.height}H0Z`} fill="var(--color-panel)" stroke={stop.frozen ? 'var(--color-frozen)' : 'var(--color-line)'} strokeWidth={stop.frozen ? 2 : 1} />
      <rect width="5" height={BOX.height} fill={EDGE[tone] ?? EDGE.plain} />
      <text x="16" y="21" fontSize="12.5" fill="var(--color-muted)">{isCash ? 'Out of the banks' : stop.bank ? bankName(stop.bank) : 'Bank not known'}</text>
      <text x="16" y="43" fontSize="16" fontWeight="600" fill="var(--color-text)" className="font-mono">{isCash ? 'Cash' : stop.id.startsWith('UNKNOWN-') ? 'Not known' : stop.id}</text>
      {stop.frozen > 0 && <rect x="16" y="56" width="14" height="14" fill="url(#frozen)" />}
      <text x={stop.frozen > 0 ? 37 : 16} y="68" fontSize="13.5" fontWeight="600" fill={stop.frozen ? 'var(--color-frozen)' : EDGE[tone] ?? EDGE.plain}>{bottom}</text>
    </g>
  );
}

function FlowLine({ flow, thickness }: { flow: Flow; thickness: number }) {
  const [start, c1, c2, end] = curveOf(flow);
  return (
    <path d={`M${start.x} ${start.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`} fill="none" strokeWidth={thickness} markerEnd="url(#arrow)"
      stroke={flow.to.role === 'CASH' ? 'var(--color-tab)' : 'var(--color-muted)'} strokeOpacity="0.55" />
  );
}

/** Lines that go up carry their label earlier than lines that go down, so crossing lines keep their labels apart. */
function FlowLabel({ flow }: { flow: Flow }) {
  const { x, y } = pointOn(curveOf(flow), flow.to.y < flow.from.y ? 0.36 : flow.to.y > flow.from.y ? 0.62 : 0.48);
  return (
    <g transform={`translate(${x} ${y})`} textAnchor="middle" className="font-mono">
      <rect x="-44" y="-17" width="88" height="33" fill="var(--color-ink)" opacity="0.88" />
      <text y="-3" fontSize="12.5" fontWeight="600" fill="var(--color-text)">{taka(flow.amount)}</text>
      <text y="11" fontSize="11" fill="var(--color-muted)">{time(flow.firstAt)}{flow.payments > 1 && `, ${flow.payments} times`}</text>
    </g>
  );
}

interface Point { x: number; y: number }
type Curve = [Point, Point, Point, Point];

function goesBack({ from, to }: Flow): boolean {
  return to.x <= from.x;
}

function curveOf(flow: Flow): Curve {
  const { from, to } = flow;
  if (goesBack(flow)) {
    const start = { x: from.x + BOX.width / 2, y: from.y + BOX.height };
    const end = { x: to.x + BOX.width / 3, y: to.y + BOX.height };
    const low = Math.max(start.y, end.y) + RETURN_SPACE;
    return [start, { x: start.x, y: low }, { x: end.x, y: low }, end];
  }
  const start = { x: from.x + BOX.width, y: from.y + BOX.height / 2 };
  const end = { x: to.x, y: to.y + BOX.height / 2 };
  const middle = (start.x + end.x) / 2;
  return [start, { x: middle, y: start.y }, { x: middle, y: end.y }, end];
}

function pointOn([a, b, c, d]: Curve, t: number): Point {
  const mix = (key: keyof Point) => (1 - t) ** 3 * a[key] + 3 * (1 - t) ** 2 * t * b[key] + 3 * (1 - t) * t ** 2 * c[key] + t ** 3 * d[key];
  return { x: mix('x'), y: mix('y') };
}

function nameOf(stops: MapStop[], key: string): string {
  const stop = stops.find((other) => other.key === key);
  if (!stop) return 'not known';
  return stop.role === 'CASH' ? 'cash' : `${stop.id}${stop.bank ? ` (${bankName(stop.bank)})` : ''}`;
}
