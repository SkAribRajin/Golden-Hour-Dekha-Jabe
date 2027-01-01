import { Search } from 'lucide-react';
import { useState } from 'react';
import type { CaseRow } from '../../../backend/src/portal/shapes.ts';
import { useCases, useIsRunOver } from '../api/queries.ts';
import { AttentionTags } from '../components/attention.tsx';
import { ClioFace } from '../components/clio.tsx';
import { CaseLink } from '../components/links.tsx';
import { Empty, Loaded, PageHead } from '../components/page.tsx';
import { Tag } from '../components/tag.tsx';
import { useArea } from '../lib/area.tsx';
import { count, dollars, taka, time } from '../lib/format.ts';
import { useGlider } from '../lib/motion.ts';
import { outcome } from '../lib/words.ts';

const FILTERS: { name: string; keep: (row: CaseRow) => boolean }[] = [
  { name: 'All', keep: () => true },
  { name: 'Needs action', keep: (row) => row.attention.some((item) => item.kind !== 'UNSURE') },
  { name: 'Unsure', keep: (row) => row.attention.some((item) => item.kind === 'UNSURE') },
  { name: 'Open', keep: (row) => row.status === 'OPEN' },
  { name: 'Closed', keep: (row) => row.status === 'CLOSED' },
];

export function CaseList() {
  const cases = useCases();
  const { name } = useArea();
  return (
    <>
      <PageHead title="Cases">{name === 'bank' ? 'Every case that involves your bank. Clio handles them without waiting for anyone.' : 'Every case, across all banks.'}</PageHead>
      <Loaded query={cases}>{(rows) => <CaseTable rows={rows} />}</Loaded>
    </>
  );
}

function CaseTable({ rows }: { rows: CaseRow[] }) {
  const [filter, setFilter] = useState(FILTERS[0]!);
  const [words, setWords] = useState('');
  const { name } = useArea();
  const { group, glider } = useGlider<HTMLDivElement>(rows.length > 0 ? filter.name : '');
  if (rows.length === 0) return <Empty title="No cases in this run yet">They appear here by themselves. To see earlier work, choose another run at the top.</Empty>;
  const shown = rows.filter((row) => filter.keep(row) && matches(row, words)).sort(byNeed);
  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div ref={group} className="relative flex flex-wrap gap-1" role="group" aria-label="Show">
          <span ref={glider} hidden aria-hidden className="cut-sm pointer-events-none absolute origin-top-left bg-text" />
          {FILTERS.map((option) => (
            <button key={option.name} type="button" aria-pressed={option === filter} onClick={() => setFilter(option)}
              className={`press cut-sm relative px-3 py-1.5 font-medium ${option === filter ? 'text-ink' : 'text-muted hover:bg-raised hover:text-text'}`}>
              {option.name} <span className="font-mono text-sm">{rows.filter(option.keep).length}</span>
            </button>
          ))}
        </div>
        <label className="flex items-center gap-2 border border-line bg-panel px-3 focus-within:border-clio">
          <Search size={16} className="text-muted" aria-hidden />
          <input type="search" value={words} onChange={(event) => setWords(event.target.value)} placeholder="Case, customer or account" aria-label="Search cases" className="w-56 bg-transparent py-2 outline-none" />
        </label>
      </div>
      {shown.length === 0 ? <Empty title="No case matches" /> : (
        <table className="w-full text-left">
          <thead className="border-y border-line text-sm text-muted">
            <tr>
              <th className="py-2 pr-4 font-medium">What happened</th>
              <th className="py-2 pr-4 font-medium">Result</th>
              <th className="hidden py-2 pr-4 text-right font-medium sm:table-cell">Stolen</th>
              <th className="hidden py-2 pr-4 text-right font-medium sm:table-cell">{name === 'bank' ? 'Frozen with you' : 'Frozen'}</th>
              <th className="hidden py-2 pr-4 text-right font-medium lg:table-cell">AI cost</th>
              <th className="hidden py-2 text-right font-medium md:table-cell">Last change</th>
            </tr>
          </thead>
          <tbody>{shown.map((row) => <Row key={row.id} row={row} />)}</tbody>
        </table>
      )}
      <p className="mt-3 text-sm text-muted">{count(shown.length, 'case')} shown. Times are city times in Dhaka.</p>
    </>
  );
}

function Row({ row }: { row: CaseRow }) {
  const { name } = useArea();
  const { word, tone } = outcome(row.outcome, useIsRunOver(row.runId));
  const frozen = name === 'bank' ? row.frozenHere : row.money.frozen;
  const needsAction = row.attention.some((item) => item.kind !== 'UNSURE');
  const first = row.attention[0];
  return (
    <tr className={`border-b border-line align-top hover:bg-panel ${needsAction ? 'bg-urgent/5' : ''}`}>
      <td className={`border-l-4 py-3 pr-4 pl-3 ${needsAction ? 'border-l-urgent' : first ? 'border-l-unsure' : 'border-l-transparent'}`}>
        <div className="flex flex-wrap items-center gap-2 font-medium"><CaseLink id={row.id}>{row.headline}</CaseLink><AttentionTags items={row.attention} /></div>
        {first && <p className="mt-1 max-w-[72ch] text-sm">{first.why}</p>}
        <p className="mt-1 font-mono text-xs text-muted">Case {row.id}{row.cityCaseId && `, city ${row.cityCaseId}`}, {row.run}, {row.banks.join(' + ')}</p>
      </td>
      <td className="py-3 pr-4"><span className="flex items-center gap-2">{row.outcome && <ClioFace size={26} />}<Tag tone={tone}>{word}</Tag></span></td>
      <td className="hidden py-3 pr-4 text-right font-mono whitespace-nowrap sm:table-cell">{row.money.stolen ? taka(row.money.stolen) : '-'}</td>
      <td className="hidden py-3 pr-4 text-right font-mono whitespace-nowrap text-frozen sm:table-cell">{frozen ? taka(frozen) : '-'}</td>
      <td className="hidden py-3 pr-4 text-right font-mono lg:table-cell">{dollars(row.costUsd)}</td>
      <td className="hidden py-3 text-right font-mono md:table-cell">{time(row.lastChange)}</td>
    </tr>
  );
}

/** Urgent first, then unsure, then open, then the newest. */
function byNeed(a: CaseRow, b: CaseRow): number {
  return need(b) - need(a) || b.runId - a.runId || b.id - a.id;
}

function need(row: CaseRow): number {
  if (row.attention.some((item) => item.kind === 'URGENT')) return 4;
  if (row.attention.some((item) => item.kind === 'NEEDS_PERSON')) return 3;
  if (row.attention.length > 0) return 2;
  return row.status === 'OPEN' ? 1 : 0;
}

function matches(row: CaseRow, words: string): boolean {
  const text = [row.id, row.cityCaseId, row.headline, row.run, ...row.ownAccounts].join(' ').toLowerCase();
  return words.toLowerCase().split(/\s+/).every((word) => text.includes(word));
}
