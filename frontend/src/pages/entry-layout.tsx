import type { CSSProperties, ReactNode } from 'react';
import { BankRing } from '../components/bank-ring.tsx';

/** The page around sign in, sign up and waiting. */
export function EntryLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_440px]">
      <section className="relative hidden flex-col overflow-hidden p-8 lg:flex">
        <p className="relative font-display text-xl leading-none font-bold">Clio the careful cat presents</p>
        <div className="absolute top-1/2 left-1/2 aspect-square h-[min(86vh,62vw)] -translate-x-1/2 -translate-y-[54%]"><BankRing /></div>
        <div className="animate-rise relative mt-auto">
          <p className="font-display text-[clamp(2.25rem,4.6vw,4.5rem)] leading-[0.98] font-bold [text-shadow:0_0_28px_var(--color-ink)]">
            Golden Hour<br /><span className="block text-right">Dekha Jabe</span>
          </p>
        </div>
      </section>
      <main className="flex flex-col justify-center border-line bg-panel px-6 py-10 sm:px-10 lg:border-l">
        <div className="mb-10 font-display font-bold lg:hidden">
          <p className="text-sm text-muted">Clio the careful cat presents</p>
          <p className="mt-1 text-xl leading-tight">Golden Hour Dekha Jabe</p>
        </div>
        <div className="animate-rise flex flex-col" style={{ '--i': 2 } as CSSProperties}>{children}</div>
      </main>
    </div>
  );
}
