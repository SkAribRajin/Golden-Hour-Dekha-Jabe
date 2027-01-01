import { Cog, Landmark, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import type { StepView } from '../../../backend/src/portal/shapes.ts';
import { ClioFace } from '../components/clio.tsx';
import { DocumentLink } from '../components/links.tsx';
import { Tag } from '../components/tag.tsx';
import { count, time } from '../lib/format.ts';
import { plain } from '../lib/words.ts';

const ACTOR = { AI: 'Clio', CODE: 'Our code', CITY: 'Bank or caller' };

/** Every step in order. New ones appear at the end and light up for a moment. */
export function StepList({ steps }: { steps: StepView[] }) {
  const [seenAtFirst] = useState(() => new Set(steps.map((step) => step.id)));
  const inOrder = [...steps].sort((a, b) => timeOf(a) - timeOf(b) || a.id - b.id);
  return <ol>{inOrder.map((step) => <Step key={step.id} step={step} isNew={!seenAtFirst.has(step.id)} />)}</ol>;
}

/** Steps without a city time were written when the run was already over. */
function timeOf(step: StepView): number {
  return step.at ? Date.parse(step.at) : Number.MAX_SAFE_INTEGER;
}

function Step({ step, isNew }: { step: StepView; isNew: boolean }) {
  return (
    <li className={`group grid grid-cols-[3rem_2.25rem_1fr] gap-x-3 ${isNew ? 'animate-arrive' : ''}`}>
      <time dateTime={step.at ?? undefined} className="pt-1.5 text-right font-mono text-sm text-muted">{step.at ? time(step.at) : 'after'}</time>
      <div className="flex flex-col items-center">
        <ActorIcon actor={step.actor} />
        <span className="w-px grow bg-line group-last:hidden" aria-hidden />
      </div>
      <div className="min-w-0 pb-6">
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1">
          <strong className="font-semibold">{plain(step.title)}</strong>
          <span className={`text-sm ${step.actor === 'AI' ? 'text-clio' : 'text-muted'}`}>{ACTOR[step.actor]}</span>
          {step.failed && <Tag tone="urgent" icon={<TriangleAlert size={14} aria-hidden />}>Failed</Tag>}
        </p>
        <p className="mt-0.5 max-w-[80ch] break-words">{plain(step.result)}</p>
        {step.reason && <p className="mt-1 max-w-[80ch] text-muted"><span className="text-text">Why: </span>{plain(step.reason)}</p>}
        {step.documents.length > 0 && <p className="mt-1 flex flex-wrap gap-3">{step.documents.map((id) => <DocumentLink key={id} id={id} />)}</p>}
        <Evidence items={step.evidence} />
      </div>
    </li>
  );
}

function ActorIcon({ actor }: { actor: StepView['actor'] }) {
  if (actor === 'AI') return <ClioFace size={36} />;
  const Icon = actor === 'CODE' ? Cog : Landmark;
  return <span className="cut-sm grid size-9 shrink-0 place-items-center bg-raised text-muted"><Icon size={18} aria-hidden /></span>;
}

function Evidence({ items }: { items: string[] }) {
  if (items.length === 0) return null;
  return (
    <details className="mt-1.5">
      <summary className="w-fit text-sm text-muted hover:text-text">{count(items.length, 'piece')} of evidence</summary>
      <ul className="mt-1.5 space-y-1 border-l border-line pl-3 text-sm">{items.map((item) => <li key={item} className="break-words">{plain(item)}</li>)}</ul>
    </details>
  );
}
