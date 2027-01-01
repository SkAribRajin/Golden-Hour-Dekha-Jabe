import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useActivity } from '../../api/queries.ts';
import { ClioFace } from '../../components/clio.tsx';
import { Select } from '../../components/controls.tsx';
import { CaseLink } from '../../components/links.tsx';
import { Empty, Loaded, PageHead } from '../../components/page.tsx';
import { Tag } from '../../components/tag.tsx';
import { BANKS, bankName } from '../../lib/banks.ts';
import { time } from '../../lib/format.ts';
import { plain } from '../../lib/words.ts';

const ACTORS = { AI: 'Clio', CODE: 'Our code', CITY: 'Bank or caller' };

export function ActivityPage() {
  const [bank, setBank] = useState('');
  const [actor, setActor] = useState('');
  const [failedOnly, setFailedOnly] = useState(false);
  const activity = useActivity({ ...(bank && { bank }), ...(actor && { actor }), ...(failedOnly && { failed: '1' }) });
  return (
    <>
      <PageHead title="Activity">The newest steps across all banks. Times are city times in Dhaka.</PageHead>
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select aria-label="Bank" value={bank} onChange={(event) => setBank(event.target.value)} className="sm:w-52">
          <option value="">Every bank</option>{BANKS.map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
        </Select>
        <Select aria-label="Who acted" value={actor} onChange={(event) => setActor(event.target.value)} className="sm:w-52">
          <option value="">Everyone</option>{Object.entries(ACTORS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </Select>
        <label className="flex items-center gap-2"><input type="checkbox" checked={failedOnly} onChange={(event) => setFailedOnly(event.target.checked)} className="size-4 accent-clio" /> Only failed</label>
      </div>
      <Loaded query={activity}>
        {(rows) => (rows.length === 0 ? <Empty title="No activity here yet">New steps appear by themselves.</Empty> : (
          <ul className="border-t border-line">
            {rows.map((row) => (
              <li key={row.id} className="grid grid-cols-[3rem_1fr] gap-x-3 border-b border-line py-3 md:grid-cols-[3rem_1fr_11rem]">
                <span className="pt-0.5 font-mono text-sm text-muted">{row.at ? time(row.at) : 'after'}</span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2">
                    {row.actor === 'AI' && <ClioFace size={22} />}<strong className="font-semibold">{plain(row.title)}</strong>
                    {row.failed && <Tag tone="urgent" icon={<TriangleAlert size={14} aria-hidden />}>Failed</Tag>}
                  </p>
                  <p className="line-clamp-2 max-w-[90ch] break-words text-muted">{plain(row.result)}</p>
                </div>
                <p className="col-start-2 text-sm text-muted md:col-start-3">{bankName(row.bank)}<br />{row.caseId ? <CaseLink id={row.caseId} /> : 'Question'}, {row.run}</p>
              </li>
            ))}
          </ul>
        ))}
      </Loaded>
    </>
  );
}
