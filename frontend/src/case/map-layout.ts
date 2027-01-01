import type { MapMove, MapStop } from '../../../backend/src/portal/shapes.ts';

export const BOX = { width: 216, height: 104 };
const GAP = { x: 156, y: 24 };

export interface PlacedStop extends MapStop { x: number; y: number }
/** All payments between the same two accounts, drawn as one line. */
export interface Flow { from: PlacedStop; to: PlacedStop; amount: number; payments: number; firstAt: string }

/**
 * Puts each account in a column by how many hops it is from the victim. Cash always comes last.
 * The places come from all moves, so nothing jumps in a replay that shows only some of them.
 */
export function placeStops(stops: MapStop[], allMoves: MapMove[], shownMoves: MapMove[]): { placed: PlacedStop[]; flows: Flow[]; width: number; height: number } {
  const columns = groupByHops(stops, allMoves);
  const tallest = Math.max(...columns.map((column) => column.length));
  const height = tallest * (BOX.height + GAP.y) - GAP.y;
  const placed = columns.flatMap((column, hops) => {
    const top = (height - (column.length * (BOX.height + GAP.y) - GAP.y)) / 2;
    return column.map((stop, row): PlacedStop => ({ ...stop, x: hops * (BOX.width + GAP.x), y: top + row * (BOX.height + GAP.y) }));
  });
  return { placed, flows: mergeMoves(placed, shownMoves), width: columns.length * (BOX.width + GAP.x) - GAP.x, height };
}

function groupByHops(stops: MapStop[], moves: MapMove[]): MapStop[][] {
  const hops = new Map<string, number>();
  let edge = stops.filter((stop) => stop.role === 'VICTIM').map((stop) => stop.key);
  if (edge.length === 0 && moves[0]) edge = [moves[0].from];
  for (let distance = 0; edge.length > 0; distance++) {
    for (const key of edge) hops.set(key, distance);
    edge = [...new Set(moves.filter((move) => edge.includes(move.from) && !hops.has(move.to)).map((move) => move.to))];
  }
  const accounts = stops.filter((stop) => stop.role !== 'CASH');
  const last = Math.max(0, ...accounts.map((stop) => hops.get(stop.key) ?? 0));
  const columns = Array.from({ length: last + 1 }, (_, distance) => accounts.filter((stop) => (hops.get(stop.key) ?? 0) === distance));
  const cash = stops.filter((stop) => stop.role === 'CASH');
  return [...columns, cash].filter((column) => column.length > 0);
}

function mergeMoves(placed: PlacedStop[], moves: MapMove[]): Flow[] {
  const flows = new Map<string, Flow>();
  for (const move of moves) {
    const known = flows.get(`${move.from}>${move.to}`);
    if (known) {
      known.amount += move.amount;
      known.payments++;
      if (Date.parse(move.at) < Date.parse(known.firstAt)) known.firstAt = move.at;
      continue;
    }
    const from = placed.find((stop) => stop.key === move.from);
    const to = placed.find((stop) => stop.key === move.to);
    if (from && to) flows.set(`${move.from}>${move.to}`, { from, to, amount: move.amount, payments: 1, firstAt: move.at });
  }
  return [...flows.values()];
}
