import type { CityClock } from '../runs/city-clock.ts';

/** When this little is left, we stop waiting for anything and close with what we know. */
export const LAST_CHANCE_MINUTES = 2;

/**
 * Lets the work finish, but not past the last chance. An open case counts for nothing, and a slow bank or AI
 * could make us sleep through the end of the run.
 */
export async function closeInTime(clock: CityClock, working: Promise<void>, closeNow: () => Promise<void>): Promise<void> {
  let alarm: NodeJS.Timeout | undefined;
  const lastChance = new Promise<'LAST_CHANCE'>((resolve) => {
    alarm = setTimeout(() => resolve('LAST_CHANCE'), clock.realMs(clock.minutesLeft() - LAST_CHANCE_MINUTES));
  });
  // Once the alarm has gone off, nobody waits for the work any more, so its errors must not stop the server.
  working.catch(() => undefined);
  try {
    const first = await Promise.race([working, lastChance]).catch((error: Error) => {
      // A failure this late leaves no time for another try.
      if (clock.minutesLeft() > LAST_CHANCE_MINUTES) throw error;
      return 'LAST_CHANCE';
    });
    if (first === 'LAST_CHANCE') await closeNow();
  } finally {
    clearTimeout(alarm);
  }
}
