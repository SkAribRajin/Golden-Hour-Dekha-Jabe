import type { CaseView, MapMove, MapStop, Role, StepView } from '../../../backend/src/portal/shapes.ts';

const JUDGED = /^(Decision|Judged again): /;
const FROZE = / froze the money$/;

/** Every moment in which something happened, in order. All times come from the records. */
export function momentsOf({ moves, steps }: CaseView): string[] {
  const times = [...moves.map((move) => move.at), ...steps.flatMap((step) => (step.at ? [step.at] : []))].map((at) => Date.parse(at));
  return [...new Set(times)].sort((a, b) => a - b).map((at) => new Date(at).toISOString());
}

/** The case as it stood at one moment: money that had moved, roles that were judged, and freezes that were made. */
export function caseAt({ moves, steps, stops }: CaseView, moment: string): { moves: MapMove[]; stops: MapStop[]; step: StepView | null } {
  const isPast = (at: string | null) => at !== null && Date.parse(at) <= Date.parse(moment);
  const past = steps.filter((step) => isPast(step.at)).sort((a, b) => Date.parse(a.at!) - Date.parse(b.at!) || a.id - b.id);
  const judged = past.findLast((step) => JUDGED.test(step.title));
  const freezes = past.filter((step) => FROZE.test(step.title));
  return {
    moves: moves.filter((move) => isPast(move.at)),
    step: past.at(-1) ?? null,
    stops: stops.map((stop) => ({
      ...stop,
      role: stop.role === 'VICTIM' || stop.role === 'CASH' ? stop.role : roleIn(judged?.result ?? '', stop.id),
      received: moves.filter((move) => move.to === stop.key && isPast(move.at)).reduce((sum, move) => sum + move.amount, 0),
      frozen: freezes.reduce((sum, step) => sum + amountIn(step.result, stop.id), 0),
    })),
  };
}

/** A judging step lists each account, such as "NB-4471: HOLDS_STOLEN_MONEY (90% sure)". */
function roleIn(result: string, accountId: string): Role {
  const part = result.split('; ').find((text) => text.startsWith(`${accountId}: `));
  return (['HOLDS_STOLEN_MONEY', 'HONEST', 'UNSURE'] as const).find((role) => part?.includes(role)) ?? 'NOT_JUDGED';
}

/** A freeze step starts like "50000 Tk in NB-4471, temporary". */
function amountIn(result: string, accountId: string): number {
  const [, amount, account] = /^(\d+) Tk in ([^,]+)/.exec(result) ?? [];
  return account === accountId ? Number(amount) : 0;
}
