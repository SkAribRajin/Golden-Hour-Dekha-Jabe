import { Snowflake } from 'lucide-react';
import type { FreezeView } from '../../../backend/src/portal/shapes.ts';
import { Tag } from './tag.tsx';

export function FreezeTag({ status }: { status: FreezeView['status'] }) {
  if (status === 'ACTIVE') return <Tag tone="frozen" icon={<Snowflake size={14} aria-hidden />}>Frozen</Tag>;
  if (status === 'UNDER_REVIEW') return <Tag tone="urgent">Must be confirmed again</Tag>;
  return <Tag>{status === 'LAPSED' ? 'Ended by itself' : 'Released'}</Tag>;
}
