import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, type ReactNode } from 'react';
import { time } from '../lib/format.ts';
import { Loading } from './loading.tsx';

export function PageHead({ title, children, aside }: { title: string; children?: ReactNode; aside?: ReactNode }) {
  useEffect(() => { document.title = `${title} | Golden Hour`; }, [title]);
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl leading-tight">{title}</h1>
        {children && <div className="mt-1.5 max-w-[70ch] text-muted">{children}</div>}
      </div>
      {aside}
    </header>
  );
}

export function Section({ title, aside, children, id }: { title: string; aside?: ReactNode; children: ReactNode; id?: string }) {
  return (
    <section className="border-t border-line pt-4" id={id}>
      <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl">{title}</h2>
        {aside && <div className="text-sm text-muted">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="border border-dashed border-line px-6 py-10 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <p className="mx-auto mt-1 max-w-[56ch] text-muted">{children}</p>}
    </div>
  );
}

/** Loading, failed, and "still showing older data" look the same on every page. */
export function Loaded<T>({ query, size = 'page', children }: { query: UseQueryResult<T>; size?: 'page' | 'part'; children: (data: T) => ReactNode }) {
  const { data, error, dataUpdatedAt } = query;
  if (data === undefined) {
    return error
      ? <div role="alert"><Empty title="This could not be opened">{error.message}</Empty></div>
      : <Loading size={size} />;
  }
  return (
    <>
      {error && <p role="status" className="mb-4 border-l-4 border-unsure bg-unsure/10 px-4 py-2">Reconnecting. Last updated at {time(new Date(dataUpdatedAt).toISOString())}.</p>}
      {children(data)}
    </>
  );
}
