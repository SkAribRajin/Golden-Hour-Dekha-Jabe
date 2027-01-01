import type { FreezeView } from '../../../backend/src/portal/shapes.ts';
import { useMinutesUntil } from '../api/queries.ts';
import { time } from '../lib/format.ts';

const SOON_MINUTES = 10;

/** Permanent, or temporary with the time that is left. */
export function FreezeEnd({ freeze, runId }: { freeze: FreezeView; runId: number | undefined }) {
  const left = useMinutesUntil(runId, freeze.expiresAt);
  if (freeze.kind === 'PERMANENT') return <>Permanent</>;
  if (freeze.status !== 'ACTIVE' || !freeze.expiresAt) return <>Temporary</>;
  return (
    <>Temporary, ends {time(freeze.expiresAt)}{left !== null && left >= 0 && <span className={left <= SOON_MINUTES ? 'font-medium text-urgent' : ''}> ({left} min left)</span>}</>
  );
}
