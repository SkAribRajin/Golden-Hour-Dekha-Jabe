import { Link, useParams } from 'react-router';
import type { CaseView } from '../../../backend/src/portal/shapes.ts';
import { NOT_FOUND } from '../api/client.ts';
import { useCase, useIsRunOver } from '../api/queries.ts';
import { AttentionList, AttentionTags } from '../components/attention.tsx';
import { ClioFace } from '../components/clio.tsx';
import { FreezeEnd } from '../components/freeze-end.tsx';
import { FreezeTag } from '../components/freeze-tag.tsx';
import { CaseLink, DocumentLink } from '../components/links.tsx';
import { Empty, Loaded, PageHead, Section } from '../components/page.tsx';
import { Tag } from '../components/tag.tsx';
import { useArea } from '../lib/area.tsx';
import { bankName } from '../lib/banks.ts';
import { count, dollars, taka, time } from '../lib/format.ts';
import { outcome, plain } from '../lib/words.ts';
import { Reasons, Verdict } from './decision.tsx';
import { GoldenLine } from './golden-line.tsx';
import { MoneyBar } from './money-bar.tsx';
import { MoneyStory } from './money-story.tsx';
import { StepList } from './step-list.tsx';

const CASE_NUMBER = /^[1-9]\d{0,14}$/;

export function CasePage() {
  const { id = '' } = useParams();
  const { name } = useArea();
  return (
    <>
      <Link to={`/${name}/cases`} className="mb-4 inline-block text-muted hover:text-text">← All cases</Link>
      {CASE_NUMBER.test(id) ? <OpenCase id={id} /> : <div role="alert"><Empty title="This could not be opened">{NOT_FOUND}</Empty></div>}
    </>
  );
}

function OpenCase({ id }: { id: string }) {
  return <Loaded query={useCase(id)}>{(view) => <Case key={view.id} view={view} />}</Loaded>;
}

/** From top to bottom: what happened, where the money is, what was decided and why, then every step. */
function Case({ view }: { view: CaseView }) {
  const { word, tone } = outcome(view.outcome, useIsRunOver(view.runId));
  return (
    <>
      <PageHead title={view.headline} aside={(
        <dl className="sm:text-right"><dt className="text-sm text-muted">AI cost of this case</dt><dd className="font-display text-2xl font-semibold">{dollars(view.costUsd)}</dd></dl>
      )}>
        {view.summary && <p>{view.summary}</p>}
        <p className="mt-3 flex flex-wrap items-center gap-2 text-text"><Tag tone={tone}>{word}</Tag><AttentionTags items={view.attention} />
          <span className="font-mono text-sm text-muted">Case {view.id}{view.cityCaseId && `, city ${view.cityCaseId}`}, run {view.run}</span></p>
      </PageHead>
      <div className="space-y-8">
        <AttentionList items={view.attention} />
        <Verdict view={view} />
        {view.kind === 'REPORT_THEFT' && (
          <div className="grid gap-8 lg:grid-cols-2">
            <Section title="Where the money is now"><MoneyBar money={view.money} /></Section>
            {view.golden.theftAt && <Section title="The golden hour" aside="City time, Dhaka"><GoldenLine golden={view.golden} /></Section>}
          </div>
        )}
        {view.moves.length > 0 && <Section title="Where the money went" aside="Times are city times in Dhaka"><MoneyStory view={view} /></Section>}
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-8">
            <Reasons view={view} />
            <Section title="Step by step" aside={`${count(view.steps.length, 'step')}, city time in Dhaka`}><StepList steps={view.steps} /></Section>
          </div>
          <aside className="space-y-8">
            <Messages view={view} />
            <Freezes view={view} />
            {view.linked.length > 0 && (
              <Section title="Linked cases">
                <p className="mb-2 text-sm text-muted">Money from these victims reached the same account.</p>
                <ul className="space-y-1">{view.linked.map((other, index) => <li key={other.id ?? `hidden-${index}`}>{other.id ? <CaseLink id={other.id}>{other.text}</CaseLink> : other.text}</li>)}</ul>
              </Section>
            )}
            {view.reportToBank && <Section title="Report to the bank"><p className="mb-2 flex items-center gap-2 text-sm text-clio"><ClioFace size={26} />Written by Clio</p><p>{plain(view.reportToBank)}</p></Section>}
            <Section title="Who can see this"><p className="text-sm text-muted">
              {view.banks.map(bankName).join(', ')}. Each bank sees the same story, but account details only for its own accounts, and the customer's words only if the customer wrote through it.
            </p></Section>
          </aside>
        </div>
      </div>
    </>
  );
}

function Messages({ view }: { view: CaseView }) {
  return (
    <Section title={view.messages.length > 1 ? 'Customer messages' : 'Customer message'}>
      <div className="space-y-6">
        {view.messages.map((message) => (
          <div key={message.id}>
            <p className="text-sm text-muted">{message.customer}, {time(message.at)}, through {bankName(message.bank)}</p>
            <blockquote className="mt-1.5 bg-panel px-4 py-3 whitespace-pre-wrap cut">{message.text}</blockquote>
            {message.files.length > 0 && <p className="mt-1 text-sm text-muted">{count(message.files.length, 'file')}: <span className="font-mono">{message.files.join(', ')}</span></p>}
            {message.reply && <Reply label="First reply" text={message.reply} />}
            {message.finalReply && <Reply label="Final reply" text={message.finalReply} />}
          </div>
        ))}
        {view.otherMessageBanks.length > 0 && <p className="text-muted">A customer of {view.otherMessageBanks.map(bankName).join(' and ')} wrote about this. Only that bank can read the message.</p>}
      </div>
    </Section>
  );
}

function Reply({ label, text }: { label: string; text: string }) {
  return <div className="mt-3 border-l-2 border-clio pl-3"><p className="mb-1 flex items-center gap-2 text-sm text-clio"><ClioFace size={26} />{label}</p><p className="whitespace-pre-wrap">{text}</p></div>;
}

function Freezes({ view }: { view: CaseView }) {
  return (
    <Section title="Freezes">
      {view.freezes.length === 0 ? <p className="text-muted">None in this case.</p> : (
        <ul className="space-y-3">
          {view.freezes.map((freeze) => (
            <li key={freeze.id}>
              <p className="flex flex-wrap items-center gap-2"><span className="font-display text-lg font-semibold">{taka(freeze.amount)}</span><FreezeTag status={freeze.status} /></p>
              <p className="text-sm text-muted"><span className="font-mono text-text">{freeze.account}</span> at {bankName(freeze.bank)}</p>
              <p className="text-sm"><FreezeEnd freeze={freeze} runId={view.runId} /></p>
              <p className="text-sm">Allowed by <DocumentLink id={freeze.document} /></p>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
