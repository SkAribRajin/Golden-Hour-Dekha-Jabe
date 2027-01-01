import type { CostView } from '../../../../backend/src/portal/shapes.ts';
import { useCosts } from '../../api/queries.ts';
import { CaseLink } from '../../components/links.tsx';
import { Loaded, PageHead, Section } from '../../components/page.tsx';
import { Table } from '../../components/table.tsx';
import { count, dollars } from '../../lib/format.ts';

export function CostPage() {
  return (
    <>
      <PageHead title="AI cost">An estimate from the list prices. Our main models run on free plans, so this is what a paying bank would spend.</PageHead>
      <Loaded query={useCosts()}>{(costs) => <Costs costs={costs} />}</Loaded>
    </>
  );
}

function Costs({ costs }: { costs: CostView }) {
  const forCases = costs.cases.reduce((sum, row) => sum + row.cost, 0);
  const parts = [
    { label: 'All cases', cost: forCases, note: count(costs.cases.length, 'case') },
    { label: 'Questions', cost: costs.withoutCase, note: 'messages that needed no case' },
    { label: 'Preparation', cost: costs.preparation, note: 'reading the bank documents, shared by every run' },
  ];
  return (
    <div className="space-y-10">
      <div>
        <p className="font-display text-5xl font-semibold tabular-nums">{dollars(costs.total)}</p>
        <p className="mt-1 text-muted">{count(costs.calls, 'AI call')}{costs.cases.length > 0 && `, ${dollars(forCases / costs.cases.length)} for an average case`}</p>
        <dl className="mt-5 grid gap-5 sm:grid-cols-3">
          {parts.map((part) => (
            <div key={part.label} className="border-t border-line pt-3">
              <dt>{part.label}</dt><dd className="font-display text-2xl font-semibold tabular-nums">{dollars(part.cost)}</dd><dd className="text-sm text-muted">{part.note}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="grid gap-10 lg:grid-cols-2">
        <Section title="What the AI was asked to do"><Shares rows={costs.byTask} total={costs.total} /></Section>
        <Section title="Which model answered"><Shares rows={costs.byModel} total={costs.total} /></Section>
      </div>
      <Section title="Each case">
        {costs.cases.length === 0 ? <p className="text-muted">No case in this run used the AI yet.</p> : (
          <Table columns={[{ label: 'Case' }, { label: 'Run', isExtra: true }, { label: 'AI calls', isNumber: true, isExtra: true }, { label: 'Cost', isNumber: true }]}
            rows={costs.cases.map((row) => ({ key: row.id, cells: [<><CaseLink id={row.id}>{row.headline}</CaseLink> <span className="font-mono text-xs text-muted">case {row.id}</span></>, row.run, row.calls, dollars(row.cost)] }))} />
        )}
      </Section>
    </div>
  );
}

function Shares({ rows, total }: { rows: CostView['byTask']; total: number }) {
  return (
    <ul className="space-y-3">
      {rows.map((row) => (
        <li key={row.name}>
          <p className="flex justify-between gap-4"><span>{row.name} <span className="text-sm text-muted">{count(row.calls, 'call')}</span></span><span className="font-mono">{dollars(row.cost)}</span></p>
          <div className="mt-1 h-1.5 bg-raised" aria-hidden><div className="h-full bg-clio" style={{ width: `${total ? (row.cost / total) * 100 : 0}%` }} /></div>
        </li>
      ))}
    </ul>
  );
}
