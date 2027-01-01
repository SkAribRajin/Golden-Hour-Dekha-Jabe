import { useState } from 'react';
import type { BankRow, BankStatus, Officer } from '../../../../backend/src/portal/shapes.ts';
import { useBanks, useDecideOfficer, usePortalLog, useSetBankAccess } from '../../api/queries.ts';
import { Button, FormError } from '../../components/controls.tsx';
import { Dialog } from '../../components/dialog.tsx';
import { Loaded, PageHead, Section } from '../../components/page.tsx';
import { Tag } from '../../components/tag.tsx';
import { bankName } from '../../lib/banks.ts';
import { count, dateTime } from '../../lib/format.ts';
import type { Tone } from '../../lib/words.ts';

const STATUS: Record<BankStatus, { word: string; tone: Tone }> = {
  ACTIVE: { word: 'Portal open', tone: 'plain' },
  PENDING: { word: 'Waiting for approval', tone: 'unsure' },
  SUSPENDED: { word: 'Suspended', tone: 'urgent' },
  NOT_SUBSCRIBED: { word: 'Not signed up', tone: 'plain' },
};

export function BanksPage() {
  return (
    <>
      <PageHead title="Banks">Approve officers, and open or close a bank's portal. Clio handles every bank's cases, whatever its status here.</PageHead>
      <Loaded query={useBanks()}>
        {(banks) => (
          <div className="space-y-10">
            <Requests officers={banks.flatMap((bank) => bank.officers).filter((officer) => officer.status === 'PENDING')} />
            <Section title="All banks"><ul>{banks.map((bank) => <Bank key={bank.bank} bank={bank} />)}</ul></Section>
            <Decided officers={banks.flatMap((bank) => bank.officers).filter((officer) => officer.status !== 'PENDING')} />
            <Log />
          </div>
        )}
      </Loaded>
    </>
  );
}

function Requests({ officers }: { officers: Officer[] }) {
  const decide = useDecideOfficer();
  if (officers.length === 0) return null;
  return (
    <Section title="Waiting for your approval" aside={count(officers.length, 'officer')}>
      <ul className="divide-y divide-line">
        {officers.map((officer) => (
          <li key={officer.id} className="flex flex-wrap items-center justify-between gap-4 border-l-4 border-unsure bg-unsure/10 px-4 py-3">
            <div><p className="font-medium">{officer.name}, {bankName(officer.bank)}</p><p className="text-sm break-all text-muted">{officer.email}</p></div>
            <div className="flex gap-2">
              <Button look="quiet" disabled={decide.isPending} onClick={() => decide.mutate({ id: officer.id, status: 'REJECTED' })}>Refuse</Button>
              <Button disabled={decide.isPending} onClick={() => decide.mutate({ id: officer.id, status: 'ACTIVE' })}>Approve</Button>
            </div>
          </li>
        ))}
      </ul>
      <FormError error={decide.error} />
    </Section>
  );
}

/** A decision about an officer can always be changed. */
function Decided({ officers }: { officers: Officer[] }) {
  if (officers.length === 0) return null;
  return <Section title="Officers"><ul className="divide-y divide-line">{officers.map((officer) => <DecidedOfficer key={officer.id} officer={officer} />)}</ul></Section>;
}

function DecidedOfficer({ officer }: { officer: Officer }) {
  const [isAsking, setAsking] = useState(false);
  const isActive = officer.status === 'ACTIVE';
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0">
      <div className="min-w-0"><p>{officer.name}, {bankName(officer.bank)}</p><p className="text-sm break-all text-muted">{officer.email}</p></div>
      <div className="flex items-center gap-3">
        <Tag tone={isActive ? 'plain' : 'urgent'}>{isActive ? 'Approved' : 'No access'}</Tag>
        <Button look="quiet" onClick={() => setAsking(true)}>{isActive ? 'Remove access' : 'Give access'}</Button>
      </div>
      {isAsking && <OfficerDialog officer={officer} onClose={() => setAsking(false)} />}
    </li>
  );
}

function OfficerDialog({ officer, onClose }: { officer: Officer; onClose: () => void }) {
  const decide = useDecideOfficer();
  const isRemoving = officer.status === 'ACTIVE';
  const bank = bankName(officer.bank);
  return (
    <Dialog title={isRemoving ? `Remove ${officer.name}'s access?` : `Give ${officer.name} access?`} onClose={onClose}>
      <p>{isRemoving
        ? `They are locked out at once, also if they are signed in now. Other officers of ${bank} keep their access, and Clio keeps working on its cases.`
        : `They can see ${bank}'s cases as soon as its portal is open.`}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button look={isRemoving ? 'danger' : 'main'} disabled={decide.isPending}
          onClick={() => decide.mutate({ id: officer.id, status: isRemoving ? 'REJECTED' : 'ACTIVE' }, { onSuccess: onClose })}>
          {isRemoving ? 'Remove now' : 'Give access now'}
        </Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
      <div className="mt-4"><FormError error={decide.error} /></div>
    </Dialog>
  );
}

function Bank({ bank }: { bank: BankRow }) {
  const [isAsking, setAsking] = useState(false);
  const { word, tone } = STATUS[bank.status];
  const approved = bank.officers.filter((officer) => officer.status === 'ACTIVE').length;
  return (
    <li className="grid gap-x-6 gap-y-2 border-b border-line py-4 first:pt-0 md:grid-cols-[1.3fr_1fr_1.4fr_9rem] md:items-center">
      <div>
        <p className="font-display text-lg font-semibold">{bankName(bank.bank)}</p>
        <p className="text-sm text-muted">{bank.connected ? 'Shares full records in the newest run' : 'Not connected in the newest run: basic facts only'}</p>
      </div>
      <div><Tag tone={tone}>{word}</Tag></div>
      <div className="text-sm">
        <p>{count(bank.openCases, 'open case')}, {count(bank.activeFreezes, 'active freeze')}</p>
        <p className="text-muted">{approved ? count(approved, 'approved officer') : 'No approved officer'}</p>
      </div>
      <div className="md:text-right">
        {bank.status === 'ACTIVE' && <Button look="quiet" onClick={() => setAsking(true)}>Suspend</Button>}
        {bank.status === 'SUSPENDED' && <Button onClick={() => setAsking(true)}>Restore</Button>}
      </div>
      {isAsking && <AccessDialog bank={bank} onClose={() => setAsking(false)} />}
    </li>
  );
}

function AccessDialog({ bank, onClose }: { bank: BankRow; onClose: () => void }) {
  const setAccess = useSetBankAccess();
  const isSuspending = bank.status === 'ACTIVE';
  const name = bankName(bank.bank);
  return (
    <Dialog title={isSuspending ? `Suspend ${name}?` : `Restore ${name}?`} onClose={onClose}>
      <p>{isSuspending
        ? `Its officers lose access at once, also those who are signed in now. Only the portal closes: Clio keeps working on ${name}'s cases and freezes.`
        : 'Its approved officers can open the portal again at once.'}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Button look={isSuspending ? 'danger' : 'main'} disabled={setAccess.isPending}
          onClick={() => setAccess.mutate({ bank: bank.bank, status: isSuspending ? 'SUSPENDED' : 'ACTIVE' }, { onSuccess: onClose })}>
          {isSuspending ? 'Suspend the portal' : 'Restore the portal'}
        </Button>
        <Button look="quiet" onClick={onClose}>Cancel</Button>
      </div>
      <div className="mt-4"><FormError error={setAccess.error} /></div>
    </Dialog>
  );
}

function Log() {
  return (
    <Section title="Who did what" aside="Real time, Dhaka">
      <Loaded size="part" query={usePortalLog()}>
        {(entries) => (entries.length === 0 ? <p className="text-muted">Nobody was approved or suspended yet.</p> : (
          <ul className="space-y-1.5">{entries.slice(0, 15).map((entry) => (
            <li key={entry.at + entry.target} className="flex flex-wrap gap-x-4"><span className="font-mono text-sm text-muted">{dateTime(entry.at)}</span><span className="break-all">{entry.actor} {entry.action} {entry.target}</span></li>
          ))}</ul>
        ))}
      </Loaded>
    </Section>
  );
}
