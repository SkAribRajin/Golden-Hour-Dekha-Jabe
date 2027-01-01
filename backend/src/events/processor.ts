import { CityError, type CityClient } from '../city/client.ts';
import { cityEventSchema, type CityEvent, type CustomerMessage } from '../city/types.ts';
import type { EventStore, Run } from '../store/event-store.ts';

const RETRY_DELAY_MS = 3_000;
const CHECK_FOR_MISSED_MS = 15_000;

/** The part that answers customers. It works on its own, so a slow case never holds up later events. */
export interface MessageDesk {
  receive(run: Run, message: CustomerMessage): Promise<void>;
  resume(run: Run): Promise<void>;
}

/** The part that saves results, rule changes and other news for the cases. */
export interface News {
  receive(run: Run, event: CityEvent): Promise<void>;
}

/** Works through the saved events of each run, in order, after the city has had its 200. */
export class EventProcessor {
  private readonly store: EventStore;
  private readonly city: CityClient;
  private readonly desk: MessageDesk;
  private readonly news: News;
  private readonly busy = new Map<number, { again: boolean }>();

  constructor(store: EventStore, city: CityClient, desk: MessageDesk, news: News) {
    this.store = store;
    this.city = city;
    this.desk = desk;
    this.news = news;
  }

  /** Starts work on a run, or tells work already in progress to look again when it finishes. */
  wake(run: Run): void {
    const current = this.busy.get(run.id);
    if (current) {
      current.again = true;
      return;
    }
    const state = { again: false };
    this.busy.set(run.id, state);
    void this.drain(run, state);
  }

  /** After a restart: fetch the events we missed, then continue where we stopped. */
  async recover(): Promise<void> {
    for (const run of await this.store.unfinishedRuns()) {
      if (run.status !== 'ENDED') await this.fetchMissedEvents(run);
      await this.desk.resume(run);
      this.wake(run);
    }
  }

  /** An event can also get lost without a restart, or the city can be out of reach during one. So we keep comparing with its list. Returns a way to stop. */
  keepCatchingUp(everyMs = CHECK_FOR_MISSED_MS): () => void {
    let isStopped = false;
    const check = async () => {
      try {
        const active = (await this.store.unfinishedRuns()).filter((run) => run.status !== 'ENDED');
        await Promise.all(active.map(async (run) => {
          if ((await this.fetchMissedEvents(run)) > 0) this.wake(run);
        }));
      } catch (error) {
        console.error(`Could not check for missed events: ${describe(error)}`);
      }
      if (!isStopped) setTimeout(check, everyMs).unref();
    };
    setTimeout(check, everyMs).unref();
    return () => { isStopped = true; };
  }

  /** Returns how many events we did not have yet. */
  private async fetchMissedEvents(run: Run): Promise<number> {
    try {
      const after = await this.store.lastUnbrokenNumber(run.id);
      const missed = await this.city.readInbox(run.cityRunId, after);
      for (const event of missed) {
        const parsed = cityEventSchema.safeParse(event);
        // One event we don't understand must not hide the ones after it.
        if (parsed.success) await this.store.save(parsed.data);
        else console.error(`Run ${run.cityRunId}: skipped an event we don't understand`);
      }
      if (missed.length > 0) console.log(`Run ${run.cityRunId}: fetched ${missed.length} events from the city's list`);
      return missed.length;
    } catch (error) {
      // A new Test Runner container no longer knows old runs, so they can never continue.
      if (error instanceof CityError && error.status === 404) await this.store.markEnded(run.id);
      console.error(`Run ${run.cityRunId}: could not catch up: ${describe(error)}`);
      return 0;
    }
  }

  private async drain(run: Run, state: { again: boolean }): Promise<void> {
    try {
      do {
        state.again = false;
        for (let event = await this.store.nextWaiting(run.id); event; event = await this.store.nextWaiting(run.id)) {
          await this.handle(run, event);
          await this.store.markProcessed(run.id, event.n);
        }
      } while (state.again);
      this.busy.delete(run.id);
    } catch (error) {
      console.error(`Run ${run.cityRunId}: will try again: ${describe(error)}`);
      setTimeout(() => {
        this.busy.delete(run.id);
        this.wake(run);
      }, RETRY_DELAY_MS).unref();
    }
  }

  private async handle(run: Run, event: CityEvent): Promise<void> {
    switch (event.kind) {
      case 'BANK_JOINED':
        return this.connectBank(run, event.bank, event.token);
      case 'MESSAGE':
        return this.desk.receive(run, event);
      case 'RUN_STARTED':
        return this.store.markStarted(run.id, event.ends_at, event.seconds_per_minute);
      case 'RUN_ENDED':
        return this.store.markEnded(run.id);
      default:
        return this.news.receive(run, event);
    }
  }

  private async connectBank(run: Run, bank: string, token: string): Promise<void> {
    try {
      await this.city.connectBank(run.cityRunId, bank, token);
      console.log(`Run ${run.cityRunId}: ${bank} connected`);
    } catch (error) {
      // A refusal will not change, and one bank must not block the others.
      if (!(error instanceof CityError) || error.status >= 500 || error.status === 429) throw error;
      console.error(`Run ${run.cityRunId}: ${bank} refused the connection: ${describe(error)}`);
    }
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
