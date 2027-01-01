import { CircleHelp, Siren, UserRound } from 'lucide-react';
import type { Attention } from '../../../backend/src/portal/shapes.ts';
import type { Tone } from '../lib/words.ts';
import { ClioFace } from './clio.tsx';
import { Tag } from './tag.tsx';

export const ATTENTION: Record<Attention['kind'], { word: string; tone: Tone; Icon: typeof Siren }> = {
  URGENT: { word: 'Urgent', tone: 'urgent', Icon: Siren },
  NEEDS_PERSON: { word: 'Needs a person', tone: 'urgent', Icon: UserRound },
  UNSURE: { word: 'Unsure', tone: 'unsure', Icon: CircleHelp },
};

export function AttentionTags({ items }: { items: Attention[] }) {
  const kinds = (Object.keys(ATTENTION) as Attention['kind'][]).filter((kind) => items.some((item) => item.kind === kind));
  return kinds.map((kind) => {
    const { word, tone, Icon } = ATTENTION[kind];
    return <Tag key={kind} tone={tone} icon={<Icon size={14} aria-hidden />}>{word}</Tag>;
  });
}

/** Why a person should look, and what to check. */
export function AttentionList({ items }: { items: Attention[] }) {
  if (items.length === 0) return null;
  return (
    <ul className="space-y-2" aria-label="Needs attention">
      {items.map((item) => {
        const { word, tone, Icon } = ATTENTION[item.kind];
        const isUrgent = tone === 'urgent';
        return (
          <li key={item.kind + item.why} className={`flex gap-3 border-l-4 px-4 py-3 ${isUrgent ? 'border-urgent bg-urgent/10' : 'border-unsure bg-unsure/10'}`}>
            {item.kind === 'UNSURE' ? <ClioFace size={36} /> : <Icon size={20} className="mt-0.5 shrink-0 text-urgent" aria-hidden />}
            <div>
              <p><strong className={isUrgent ? 'text-urgent' : 'text-unsure'}>{word}.</strong> {item.why}</p>
              <p className="text-sm text-muted">Check: {item.check}</p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
