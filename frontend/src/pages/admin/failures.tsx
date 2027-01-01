import { useFailures } from '../../api/queries.ts';
import { ClioFace } from '../../components/clio.tsx';
import { CaseLink } from '../../components/links.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { Tag } from '../../components/tag.tsx';
import { dateTime } from '../../lib/format.ts';
import { plain } from '../../lib/words.ts';

const KINDS = { STEP: 'Step', MESSAGE: 'Message', AI: 'AI model' };

export function FailuresPage() {
  return (
    <>
      <PageHead title="Failures">What went wrong, and what the system did next. Times are real times in Dhaka.</PageHead>
      <Loaded query={useFailures()}>
        {(failures) => (failures.length === 0 ? <Empty title="Nothing failed in this run">Bank outages, refused freezes and wrong AI answers would be listed here.</Empty> : (
          <ul className="border-t border-line">
            {failures.map((failure, index) => (
              <li key={`${failure.at}-${index}`} className="grid gap-x-6 gap-y-1 border-b border-line py-4 lg:grid-cols-[9rem_1fr_1fr]">
                <div className="flex items-center gap-3 text-sm lg:block">
                  <p className="font-mono text-muted">{dateTime(failure.at)}</p>
                  <p>{failure.caseId ? <CaseLink id={failure.caseId} /> : 'No case'}{failure.run && `, ${failure.run}`}</p>
                </div>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">{failure.kind === 'AI' && <ClioFace size={26} />}<strong className="font-semibold">{plain(failure.what)}</strong><Tag tone={failure.kind === 'MESSAGE' ? 'urgent' : 'plain'}>{KINDS[failure.kind]}</Tag></p>
                  <p className="break-words text-muted">{plain(failure.why)}</p>
                </div>
                <p className="border-l-2 border-clio pl-3"><span className="block text-sm text-clio">What happened next</span>{plain(failure.next)}</p>
              </li>
            ))}
          </ul>
        ))}
      </Loaded>
    </>
  );
}
