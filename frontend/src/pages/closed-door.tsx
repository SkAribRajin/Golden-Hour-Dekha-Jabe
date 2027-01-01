import type { Person } from '../../../backend/src/portal/shapes.ts';
import { useSignOut } from '../api/session.ts';
import { Button } from '../components/controls.tsx';
import { bankName } from '../lib/banks.ts';
import { EntryLayout } from './entry-layout.tsx';

const TEXT: Record<Exclude<Person['access'], 'OPEN'>, { title: string; body: (bank: string) => string }> = {
  PENDING: {
    title: 'Waiting for approval',
    body: (bank) => `We received your request for ${bank}. The Golden Hour team checks every officer. This page opens by itself when you are approved.`,
  },
  REJECTED: {
    title: 'Your request was refused',
    body: (bank) => `The Golden Hour team did not approve this account for ${bank}. If you think this is a mistake, contact them.`,
  },
  SUSPENDED: {
    title: 'Your bank\'s portal is suspended',
    body: (bank) => `${bank} can't see its cases here until the Golden Hour team restores the portal.`,
  },
};

/** What an officer sees when they are signed in but may not enter. */
export function ClosedDoor({ person, access }: { person: Person; access: Exclude<Person['access'], 'OPEN'> }) {
  const signOut = useSignOut();
  const { title, body } = TEXT[access];
  return (
    <EntryLayout>
      <div role="status">
        <h1 className="text-3xl">{title}</h1>
        <p className="mt-3 text-muted">{body(bankName(person.bank))}</p>
      </div>
      <p className="mt-6 border-l-2 border-clio pl-4">No case waits for this. Clio keeps working on every case, also for {bankName(person.bank)}.</p>
      <dl className="mt-8 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-t border-line pt-5">
        <dt className="text-muted">Name</dt><dd>{person.name}</dd>
        <dt className="text-muted">Email</dt><dd className="break-all">{person.email}</dd>
        <dt className="text-muted">Bank</dt><dd>{bankName(person.bank)}</dd>
      </dl>
      <Button look="quiet" className="mt-8 self-start" onClick={() => signOut.mutate()}>Sign out</Button>
    </EntryLayout>
  );
}
