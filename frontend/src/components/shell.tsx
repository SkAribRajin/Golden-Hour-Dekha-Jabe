import { LogOut } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigationType } from 'react-router';
import type { Person } from '../../../backend/src/portal/shapes.ts';
import { useSignOut } from '../api/session.ts';
import { AreaContext, type Area, type RunChoice } from '../lib/area.tsx';
import { bankName } from '../lib/banks.ts';
import { ErrorBoundary } from './error-boundary.tsx';
import { RunClock } from './run-clock.tsx';
import { Wordmark } from './wordmark.tsx';

const PAGES: Record<Area['name'], { path: string; label: string }[]> = {
  admin: [
    { path: 'overview', label: 'Overview' }, { path: 'banks', label: 'Banks' }, { path: 'cases', label: 'Cases' }, { path: 'activity', label: 'Activity' },
    { path: 'failures', label: 'Failures' }, { path: 'cost', label: 'AI cost' }, { path: 'documents', label: 'Documents' },
  ],
  bank: [
    { path: 'cases', label: 'Cases' }, { path: 'freezes', label: 'Freezes' }, { path: 'questions', label: 'Questions' },
    { path: 'notices', label: 'Notices' }, { path: 'documents', label: 'Documents' },
  ],
};

/** The frame around every page after sign-in. */
export function Shell({ person, children }: { person: Person; children: ReactNode }) {
  const [runChoice, chooseRun] = useState<RunChoice>('newest');
  const signOut = useSignOut();
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  // A new page starts at the top. Going back keeps the place where you were.
  useEffect(() => { if (navigation !== 'POP') window.scrollTo(0, 0); }, [pathname, navigation]);
  const name = person.role === 'ADMIN' ? 'admin' : 'bank';
  const area = useMemo(() => ({ name, person, runChoice, chooseRun }) as const, [name, person, runChoice]);
  return (
    <AreaContext value={area}>
      <header className="sticky top-0 z-10 border-b border-line bg-ink">
        <div className="mx-auto flex max-w-[1400px] flex-wrap items-center gap-x-6 gap-y-3 px-4 pt-3 sm:px-6">
          <Wordmark />
          <span className="text-muted">{name === 'admin' ? 'Admin panel' : bankName(person.bank)}</span>
          <div className="order-last w-full sm:order-none sm:ml-auto sm:w-auto"><RunClock /></div>
          <span className="ml-auto max-w-40 truncate text-sm text-muted sm:ml-0" title={person.email}>{person.name}</span>
          <button type="button" onClick={() => signOut.mutate()} className="flex items-center gap-1.5 text-sm hover:text-clio"><LogOut size={16} aria-hidden /> Sign out</button>
        </div>
        <nav aria-label="Main" className="mx-auto mt-1 flex max-w-[1400px] gap-1 overflow-x-auto px-2 sm:px-4">
          {PAGES[name].map(({ path, label }) => (
            <NavLink key={path} to={`/${name}/${path}`}
              className={({ isActive }) => `border-b-2 px-2 py-2.5 font-medium whitespace-nowrap sm:px-3 ${isActive ? 'border-text text-text' : 'border-transparent text-muted hover:text-text'}`}>
              {label}
            </NavLink>
          ))}
        </nav>
      </header>
      <main className="mx-auto max-w-[1400px] px-4 py-8 sm:px-6"><ErrorBoundary key={pathname}>{children}</ErrorBoundary></main>
    </AreaContext>
  );
}
