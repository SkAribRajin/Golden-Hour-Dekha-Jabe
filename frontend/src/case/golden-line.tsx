import type { CaseView } from '../../../backend/src/portal/shapes.ts';
import { count, minutesBetween, time } from '../lib/format.ts';

interface Moment { label: string; at: string; color: string }

/** Were we faster than the thieves? One line from the theft to the freeze, or to the cash. */
export function GoldenLine({ golden }: { golden: CaseView['golden'] }) {
  const moments = [
    { label: 'Theft', at: golden.theftAt, color: 'var(--color-text)' },
    { label: 'Customer wrote', at: golden.reportedAt, color: 'var(--color-clio)' },
    { label: 'First freeze', at: golden.firstFreezeAt, color: 'var(--color-frozen)' },
    { label: 'First cash-out', at: golden.cashAt, color: 'var(--color-urgent)' },
  ].filter((moment): moment is Moment => moment.at !== null).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  if (moments.length < 2) return null;
  const start = moments[0]!;
  const total = Math.max(1, minutesBetween(start.at, moments.at(-1)!.at));
  return (
    <div>
      <p className="mb-4 text-lg">{sentenceFor(golden)}</p>
      <div className="relative mx-2 h-3" aria-hidden>
        <div className="absolute inset-x-0 top-1/2 h-px bg-muted" />
        {moments.map((moment) => (
          <span key={moment.label} className="absolute top-1/2 size-3 -translate-1/2 rotate-45" style={{ left: `${(minutesBetween(start.at, moment.at) / total) * 100}%`, background: moment.color }} />
        ))}
      </div>
      <ol className="mt-3 flex flex-wrap gap-x-10 gap-y-2">
        {moments.map((moment) => (
          <li key={moment.label}>
            <span className="mr-2 inline-block size-2 rotate-45" style={{ background: moment.color }} aria-hidden />
            <span className="font-medium">{moment.label}</span>
            <span className="ml-4 block font-mono text-sm text-muted">{time(moment.at)}{moment !== start && `, +${minutesBetween(start.at, moment.at)} min`}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function sentenceFor({ reportedAt, firstFreezeAt, cashAt }: CaseView['golden']): string {
  if (!firstFreezeAt) return cashAt ? 'The money was taken as cash, and nothing was frozen.' : 'Nothing was frozen in this case.';
  const answer = reportedAt ? `The first freeze came ${count(minutesBetween(reportedAt, firstFreezeAt), 'city minute')} after the customer wrote` : 'Money was frozen';
  if (!cashAt) return `${answer}, and no cash-out was seen.`;
  return Date.parse(firstFreezeAt) < Date.parse(cashAt) ? `${answer}, before the first cash-out.` : `${answer}, but some money was already cash.`;
}
