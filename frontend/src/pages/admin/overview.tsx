import type { CSSProperties, ReactNode } from 'react';
import { Link } from 'react-router';
import { useCases, useFailures, useOverview } from '../../api/queries.ts';
import { MoneyBar } from '../../case/money-bar.tsx';
import { AttentionTags } from '../../components/attention.tsx';
import { CaseLink } from '../../components/links.tsx';
import { Loaded, PageHead, Section } from '../../components/page.tsx';
import { dollars } from '../../lib/format.ts';

export function OverviewPage() {
  return (
    <>
      <PageHead title="Overview">What Golden Hour is doing for all five banks, one run at a time.</PageHead>
      <Loaded query={useOverview()}>
        {(overview) => (
          <div className="space-y-8">
            <ul className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3 lg:grid-cols-6">
              <Figure index={0} to="/admin/cases" label="Cases" value={overview.cases} />
              <Figure index={1} to="/admin/cases" label="Still open" value={overview.openCases} />
              <Figure index={2} to="/admin/cases" label="Urgent" value={overview.urgent} isBad={overview.urgent > 0} />
              <Figure index={3} to="/admin/questions" label="Questions" value={overview.questions} />
              <Figure index={4} to="/admin/failures" label="Failed steps" value={overview.failures} isBad={overview.failures > 0} />
              <Figure index={5} to="/admin/cost" label="AI cost" value={dollars(overview.costUsd)} />
            </ul>
            <Section title="Stolen money, all cases together" aside={overview.run && `Run ${overview.run.name}`}><MoneyBar money={overview.money} /></Section>
            <div className="grid gap-8 lg:grid-cols-2"><NeedsAttention /><LatestFailures /></div>
          </div>
        )}
      </Loaded>
    </>
  );
}

function Figure({ index, to, label, value, isBad = false }: { index: number; to: string; label: string; value: ReactNode; isBad?: boolean }) {
  return (
    <li className="animate-rise bg-ink" style={{ '--i': index } as CSSProperties}>
      <Link to={to} className="press flex h-full flex-col-reverse justify-end px-4 py-3 hover:bg-panel">
        <span className="text-sm text-muted">{label}</span>
        <span className={`font-display text-3xl font-semibold tabular-nums ${isBad ? 'text-urgent' : ''}`}>{value}</span>
      </Link>
    </li>
  );
}

function NeedsAttention() {
  return (
    <Section title="Needs attention">
      <Loaded size="part" query={useCases()}>
        {(cases) => {
          const waiting = cases.filter((row) => row.attention.length > 0).slice(0, 6);
          if (waiting.length === 0) return <p className="text-muted">Nothing is urgent or unsure.</p>;
          return <ul className="space-y-4">{waiting.map((row) => (
            <li key={row.id}>
              <p className="flex flex-wrap items-center gap-2"><CaseLink id={row.id}>{row.headline}</CaseLink><AttentionTags items={row.attention} /></p>
              <p className="text-sm text-muted">{row.attention[0]!.why}</p>
            </li>
          ))}</ul>;
        }}
      </Loaded>
    </Section>
  );
}

function LatestFailures() {
  return (
    <Section title="Latest failures" aside={<Link to="/admin/failures" className="underline underline-offset-4">See all</Link>}>
      <Loaded size="part" query={useFailures()}>
        {(failures) => (failures.length === 0 ? <p className="text-muted">Nothing failed.</p> : (
          <ul className="space-y-4">{failures.slice(0, 5).map((failure, index) => (
            <li key={`${failure.at}-${index}`}><p>{failure.what}</p><p className="text-sm text-muted">Then: {failure.next}</p></li>
          ))}</ul>
        ))}
      </Loaded>
    </Section>
  );
}
