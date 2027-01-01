import type { Money } from '../../../backend/src/portal/shapes.ts';
import { taka } from '../lib/format.ts';

const PARTS = [
  { key: 'frozen', label: 'Frozen', bar: 'bg-frozen', text: 'text-frozen', note: 'held by a bank' },
  { key: 'cash', label: 'Taken as cash', bar: 'bg-tab', text: 'text-urgent', note: 'gone' },
  { key: 'open', label: 'Not frozen', bar: 'bg-muted', text: 'text-text', note: 'not held and not seen as cash' },
] as const;

/** Where the stolen money is now. The three parts always add up to the total. */
export function MoneyBar({ money }: { money: Money }) {
  if (money.stolen === 0) return <p className="text-muted">No stolen payment was found in the bank records, so there is no money to follow.</p>;
  return (
    <div>
      <div className="flex h-5 gap-0.5" aria-hidden>
        {PARTS.map(({ key, bar }) => money[key] > 0 && <div key={key} className={bar} style={{ width: `${(money[key] / money.stolen) * 100}%` }} />)}
      </div>
      <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        <div><dt className="text-sm text-muted">Reported stolen</dt><dd className="font-display text-2xl font-semibold tabular-nums">{taka(money.stolen)}</dd></div>
        {PARTS.map(({ key, label, text, note }) => (
          <div key={key}>
            <dt className="text-sm text-muted">{label}</dt>
            <dd className={`font-display text-2xl font-semibold tabular-nums ${money[key] ? text : 'text-muted'}`}>{taka(money[key])}</dd>
            <dd className="text-xs text-muted">{note}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
