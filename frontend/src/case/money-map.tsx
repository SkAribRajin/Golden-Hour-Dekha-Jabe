import { Banknote, CircleHelp, Landmark, ShieldCheck, Snowflake, TriangleAlert, UserRound, type LucideIcon } from 'lucide-react';
import { useEffect, useRef } from 'react';
import type { MapMove, MapStop } from '../../../backend/src/portal/shapes.ts';
import { bankName } from '../lib/banks.ts';
import { taka, time } from '../lib/format.ts';
import { hasMotion } from '../lib/motion.ts';
import { role } from '../lib/words.ts';
import { BOX, placeStops, type Flow, type PlacedStop } from './map-layout.ts';

/** Each colour means the same as on the rest of the page: red is stolen money, blue is frozen, yellow is unsure. */
const COLOR: Record<string, string> = { urgent: 'var(--color-urgent)', unsure: 'var(--color-unsure)', frozen: 'var(--color-frozen)', cash: 'var(--color-tab)', plain: 'var(--color-muted)' };
const ICON: Record<MapStop['role'], LucideIcon> = {
  VICTIM: UserRound, HOLDS_STOLEN_MONEY: TriangleAlert, HONEST: ShieldCheck, UNSURE: CircleHelp, CASH: Banknote, NOT_JUDGED: Landmark,
};
const THICKEST = 16;
const MARGIN = 10;
const HEADING = 34;
/** Room under the accounts for a payment that goes back to an earlier account. */
const RETURN_SPACE = 48;
const DOTS = 2;
const DOT_MS = 2_800;

/** Draws the stolen money from the victim to where it stopped, bank by bank. Accounts that `moves` has not reached yet are faint. */
export function MoneyMap({ stops, moves, allMoves }: { stops: MapStop[]; moves: MapMove[]; allMoves: MapMove[] }) {
  const { placed, flows, width, height } = placeStops(stops, allMoves, moves);
  const most = Math.max(...allMoves.map((move) => move.amount), ...flows.map((flow) => flow.amount));
  const hasReturn = placeStops(stops, allMoves, allMoves).flows.some(goesBack);
  const isReached = (stop: PlacedStop) => stop.role === 'VICTIM' || flows.some((flow) => flow.from.key === stop.key || flow.to.key === stop.key);
  const hasPassedOn = (stop: PlacedStop) => stop.role === 'HOLDS_STOLEN_MONEY' && stop.stillThere === 0 && stop.frozen === 0 && flows.some((flow) => flow.from.key === stop.key);
  const size = { width: width + MARGIN * 2, height: height + HEADING + MARGIN * 2 + (hasReturn ? RETURN_SPACE : 0) };
  return (
    <>
      <div className="map-ground cut overflow-x-auto p-4 sm:p-6" tabIndex={0} role="group" aria-label="Money map. The same payments are listed below it.">
        <svg viewBox={`${-MARGIN} ${-MARGIN - HEADING} ${size.width} ${size.height}`} style={{ width: size.width, minWidth: size.width * 0.8, maxWidth: '100%' }} className="mx-auto h-auto" aria-hidden>
          <defs>
            <pattern id="frozen" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="8" height="8" fill="var(--color-frozen)" /><rect width="3" height="8" fill="var(--color-ink)" opacity="0.28" />
            </pattern>
            {Object.entries(COLOR).map(([name, color]) => (
              <marker key={name} id={`arrow-${name}`} viewBox="0 0 8 8" refX="7" refY="4" markerWidth="13" markerHeight="13" markerUnits="userSpaceOnUse" orient="auto"><path d="M0 0 8 4 0 8 2 4z" fill={color} /></marker>
            ))}
          </defs>
          {headingsOf(placed).map(({ x, words }) => <text key={x} x={x + BOX.width / 2} y={-HEADING + 14} textAnchor="middle" fontSize="13" fill="var(--color-muted)">{words}</text>)}
          {flows.map((flow) => <FlowLine key={keyOf(flow)} flow={flow} thickness={Math.max(3, (flow.amount / most) * THICKEST)} />)}
          {placed.map((stop) => <Stop key={stop.key} stop={stop} isReached={isReached(stop)} hasPassedOn={hasPassedOn(stop)} />)}
          {flows.map((flow) => <FlowLabel key={keyOf(flow)} flow={flow} />)}
        </svg>
      </div>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-8 gap-y-3">
        <details>
          <summary className="w-fit text-sm text-muted hover:text-text">The same as a list</summary>
          <ol className="mt-2 space-y-1">
            {moves.map((move) => <li key={`${move.ref}-${move.from}-${move.to}`}><span className="font-mono text-sm text-muted">{time(move.at)}</span> {taka(move.amount)} from {nameOf(stops, move.from)} to {nameOf(stops, move.to)}</li>)}
            {stops.filter((stop) => stop.frozen > 0).map((stop) => <li key={stop.key} className="text-frozen">{taka(stop.frozen)} is frozen in {nameOf(stops, stop.key)}</li>)}
          </ol>
        </details>
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted" aria-label="What the colours mean">
          {[['Stolen money', 'bg-urgent'], ['Frozen by a bank', 'bg-frozen'], ['Not clear yet', 'bg-unsure']].map(([words, color]) => <li key={words} className="flex items-center gap-2"><span className={`h-1 w-5 ${color}`} aria-hidden />{words}</li>)}
          <li>A thicker line means more money</li>
        </ul>
      </div>
    </>
  );
}

function keyOf(flow: Flow): string {
  return `${flow.from.key}-${flow.to.key}`;
}

/** What each column stands for, from the victim to the cash machine. */
function headingsOf(placed: PlacedStop[]): { x: number; words: string }[] {
  const columns = [...new Set(placed.map((stop) => stop.x))].sort((a, b) => a - b);
  return columns.map((x, index) => {
    const { role: first } = placed.find((stop) => stop.x === x)!;
    return { x, words: first === 'CASH' ? 'Out of the banks' : index === 0 ? 'Where it was stolen' : `Stop ${index}` };
  });
}

/** What the money at this stop is now. Blue wins: frozen money is safe, whoever owns the account. */
function colorOf(stop: MapStop): string {
  if (stop.frozen > 0) return 'frozen';
  if (stop.role === 'CASH') return 'cash';
  const { tone } = role(stop.role);
  return tone in COLOR ? tone : 'plain';
}

function Stop({ stop, isReached, hasPassedOn }: { stop: PlacedStop; isReached: boolean; hasPassedOn: boolean }) {
  const isCash = stop.role === 'CASH';
  const name = colorOf(stop);
  const color = COLOR[name];
  const Icon = stop.frozen > 0 ? Snowflake : ICON[stop.role];
  const bottom = stop.frozen > 0 ? `${taka(stop.frozen)} frozen` : isCash ? taka(stop.received) : hasPassedOn ? 'Passed it on' : role(stop.role).word;
  const outline = `M0 0H${BOX.width}V${BOX.height - 14}L${BOX.width - 14} ${BOX.height}H0Z`;
  const inner = BOX.width - 32;
  const hasBar = stop.received > 0 && !hasPassedOn && (stop.frozen > 0 || stop.role === 'HOLDS_STOLEN_MONEY');
  return (
    <g transform={`translate(${stop.x} ${stop.y})`} opacity={isReached ? 1 : 0.28} className="fade">
      <path d={outline} fill="var(--color-raised)" />
      <path d={outline} fill={color} fillOpacity={name === 'plain' ? 0 : 0.1} stroke={name === 'plain' ? 'var(--color-line)' : color} strokeWidth={stop.frozen > 0 ? 2 : 1.25} />
      <rect x="16" y="16" width="36" height="36" rx="3" fill={color} fillOpacity="0.18" />
      <Icon x={24} y={24} width={20} height={20} color={color} />
      <text x="62" y="29" fontSize="12.5" fill="var(--color-muted)">{isCash ? 'No bank can hold it' : stop.bank ? bankName(stop.bank) : 'Bank not known'}</text>
      <text x="62" y="49" fontSize="17" fontWeight="600" fill="var(--color-text)" className="font-mono">{isCash ? 'Cash' : stop.id.startsWith('UNKNOWN-') ? 'Not known' : stop.id}</text>
      <text x="16" y={hasBar ? 74 : 80} fontSize="14" fontWeight="600" fill={name === 'plain' ? 'var(--color-text)' : color}>{bottom}</text>
      {hasBar && (
        <>
          <rect x="16" y="83" width={inner} height="7" fill="var(--color-urgent)" opacity="0.35" />
          <rect x="16" y="83" width={inner * Math.min(1, stop.frozen / stop.received)} height="7" fill="url(#frozen)" />
        </>
      )}
    </g>
  );
}

/** A line that takes the colour of the place it reaches. Small lights on it show which way the money went. */
function FlowLine({ flow, thickness }: { flow: Flow; thickness: number }) {
  const curve = curveOf(flow);
  const [start, c1, c2, end] = curve;
  const path = `M${start.x} ${start.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${end.x} ${end.y}`;
  const name = colorOf(flow.to);
  const fill = `flow-${keyOf(flow)}`;
  const lights = useRef<SVGGElement>(null);
  useEffect(() => {
    if (!hasMotion()) return;
    const steps = 16;
    const way = Array.from({ length: steps + 1 }, (_, i) => {
      const { x, y } = pointOn(curve, i / steps);
      return { transform: `translate(${x}px, ${y}px)`, opacity: i === 0 || i === steps ? 0 : 1 };
    });
    const running = [...lights.current!.children].map((light, i) => light.animate(way, { duration: DOT_MS, iterations: Infinity, delay: (-i * DOT_MS) / DOTS }));
    return () => running.forEach((one) => one.cancel());
    // The path holds every number of the curve.
  }, [path]);
  return (
    <g className="animate-appear" fill="none">
      <linearGradient id={fill} gradientUnits="userSpaceOnUse" x1={start.x} y1={start.y} x2={end.x} y2={end.y}>
        <stop offset="0" stopColor={flow.from.role === 'VICTIM' ? 'var(--color-text)' : 'var(--color-urgent)'} stopOpacity="0.35" /><stop offset="1" stopColor={COLOR[name]} stopOpacity="0.85" />
      </linearGradient>
      <path d={path} stroke={`url(#${fill})`} strokeWidth={thickness + 12} opacity="0.14" />
      <path d={path} stroke={`url(#${fill})`} strokeWidth={thickness} markerEnd={`url(#arrow-${name})`} />
      <g ref={lights}>{Array.from({ length: DOTS }, (_, i) => <circle key={i} r="3" fill="#fff" opacity="0" />)}</g>
    </g>
  );
}

/** Lines that go up carry their label earlier than lines that go down, so crossing lines keep their labels apart. */
function FlowLabel({ flow }: { flow: Flow }) {
  const { x, y } = pointOn(curveOf(flow), flow.to.y < flow.from.y ? 0.36 : flow.to.y > flow.from.y ? 0.62 : 0.48);
  return (
    <g transform={`translate(${x} ${y})`} textAnchor="middle" className="animate-appear font-mono">
      <rect x="-50" y="-20" width="100" height="40" rx="3" fill="var(--color-ink)" stroke="var(--color-line)" />
      <text y="-3" fontSize="13.5" fontWeight="600" fill="var(--color-text)">{taka(flow.amount)}</text>
      <text y="12" fontSize="11" fill="var(--color-muted)">{time(flow.firstAt)}{flow.payments > 1 && `, ${flow.payments} times`}</text>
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
