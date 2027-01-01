import { useState } from 'react';
import type { CaseView, MapStop } from '../../../backend/src/portal/shapes.ts';
import { ClioFace } from '../components/clio.tsx';
import { Section } from '../components/page.tsx';
import { Tag } from '../components/tag.tsx';
import { bankName } from '../lib/banks.ts';
import { count } from '../lib/format.ts';
import { hasMotion } from '../lib/motion.ts';
import { role, verdict } from '../lib/words.ts';
import { Corrections } from './corrections.tsx';

/** The answer first: what the AI decided, why, and what it was unsure about. */
export function Verdict({ view }: { view: CaseView }) {
  if (!view.verdict) {
    return (
      <div className="flex items-center gap-4 bg-panel p-5 cut">
        <ClioFace size={56} />
        <p>{view.status === 'OPEN' ? 'Clio has not decided yet. The steps below show what is known so far.' : 'This case closed without a separate verdict from Clio. The steps below show why.'}</p>
      </div>
    );
  }
  return (
    <section aria-label="Clio's decision" className="animate-rise flex items-start gap-4 bg-panel p-5 cut sm:gap-5">
      <ClioFace size={72} />
      <div className="min-w-0">
        <p className="text-sm text-muted">Clio's decision</p>
        <h2 className={`text-2xl ${view.verdict === 'UNSURE' ? 'text-unsure' : 'text-clio'}`}>{verdict(view.verdict)}</h2>
        <p className="mt-1 max-w-[90ch]">{view.reason}</p>
        {view.unsure.length > 0 && <p className="mt-2 max-w-[90ch] border-l-4 border-unsure pl-3"><strong className="text-unsure">Unsure about: </strong>{view.unsure.join('. ')}</p>}
      </div>
    </section>
  );
}

/** Each account Clio judged, and the facts behind it. */
export function Reasons({ view }: { view: CaseView }) {
  const [fact, setFact] = useState<string | null>(null);
  const judged = view.stops.filter((stop) => stop.confidence !== null);
  const showFact = (id: string) => {
    setFact(id);
    document.getElementById(`fact-${id}`)?.scrollIntoView({ block: 'nearest', behavior: hasMotion() ? 'smooth' : 'auto' });
  };
  if (!view.verdict) return null;
  return (
    <Section title="Why Clio decided this">
      {judged.length > 0 && <ul className="divide-y divide-line">{judged.map((stop) => <Account key={stop.key} stop={stop} onFact={showFact} />)}</ul>}
      <Facts view={view} active={fact} />
      <Corrections view={view} />
    </Section>
  );
}

function Account({ stop, onFact }: { stop: MapStop; onFact: (id: string) => void }) {
  const { word, tone } = role(stop.role);
  return (
    <li className="flex gap-3 py-3 first:pt-0">
      <ClioFace size={36} />
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono">{stop.id}</span>
          <span className="text-muted">{bankName(stop.bank)}</span>
          <Tag tone={tone}>{word}</Tag>
          <span className="text-sm text-muted">{stop.confidence}% sure, by the AI's own estimate</span>
        </div>
        <p className="mt-1 max-w-[80ch]">{stop.reason ?? `${bankName(stop.bank)} can see the reason. It rests on that bank's private records.`}</p>
        {stop.facts.length > 0 && (
          <p className="mt-1.5 flex flex-wrap items-center gap-1.5 text-sm text-muted">
            Because of
            {stop.facts.map((id) => <button key={id} type="button" onClick={() => onFact(id)} aria-label={`Show fact ${id}`} className="press bg-raised px-2 py-0.5 font-mono text-text hover:bg-line">{id}</button>)}
          </p>
        )}
      </div>
    </li>
  );
}

function Facts({ view, active }: { view: CaseView; active: string | null }) {
  if (view.facts.length === 0 && view.hiddenFacts === 0) return null;
  return (
    <div className="mt-5">
      <h3 className="text-lg">Facts from the bank records</h3>
      <p className="text-sm text-muted">Our code wrote these. Clio may only decide from them, and every fact Clio cites is checked.</p>
      <ol className="mt-3 max-h-80 overflow-y-auto border border-line" tabIndex={0} aria-label="Facts">
        {view.facts.map((fact) => (
          <li key={fact.id} id={`fact-${fact.id}`} aria-current={fact.id === active || undefined}
            className={`grid grid-cols-[2.75rem_1fr] gap-2 border-b border-line px-3 py-2 last:border-b-0 sm:grid-cols-[2.75rem_5.5rem_1fr] ${fact.id === active ? 'bg-clio/15' : ''}`}>
            <span className="font-mono text-sm text-clio">{fact.id}</span>
            <span className="font-mono text-sm text-muted">{fact.about}</span>
            <span className="col-span-2 sm:col-span-1">{fact.text}</span>
          </li>
        ))}
      </ol>
      {view.hiddenFacts > 0 && <p className="mt-2 text-sm text-muted">{count(view.hiddenFacts, 'more fact')} about accounts at other banks. Only those banks can read them.</p>}
    </div>
  );
}
