import type { ReactNode } from 'react';
import type { Tone } from '../lib/words.ts';

const LOOK: Record<Tone, string> = {
  urgent: 'bg-urgent/15 text-urgent',
  unsure: 'bg-unsure/15 text-unsure',
  frozen: 'bg-frozen/15 text-frozen',
  clio: 'bg-clio/15 text-clio',
  plain: 'bg-raised text-text',
};

export function Tag({ tone = 'plain', icon, children }: { tone?: Tone; icon?: ReactNode; children: ReactNode }) {
  return <span className={`cut-sm inline-flex items-center gap-1.5 px-2 py-0.5 text-sm font-medium whitespace-nowrap ${LOOK[tone]}`}>{icon}{children}</span>;
}
