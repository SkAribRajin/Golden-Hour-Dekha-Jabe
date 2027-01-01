import type { CityClient } from '../city/client.ts';
import type { EventStore, Run } from '../store/event-store.ts';
import { CityClock } from './city-clock.ts';
import { Signal } from './signal.ts';

/** What every piece of work in one run shares. */
export interface RunContext {
  run: Run;
  clock: CityClock;
  news: Signal;
}

export class RunContexts {
  private readonly city: CityClient;
  private readonly store: EventStore;
  private readonly contexts = new Map<number, Promise<RunContext>>();
  private readonly signals = new Map<number, Signal>();

  constructor(city: CityClient, store: EventStore) {
    this.city = city;
    this.store = store;
  }

  for(run: Run): Promise<RunContext> {
    let context = this.contexts.get(run.id);
    if (!context) {
      context = this.create(run);
      this.contexts.set(run.id, context);
      context.catch(() => this.contexts.delete(run.id));
    }
    return context;
  }

  notify(runId: number): void {
    this.signalFor(runId).notify();
  }

  private async create(run: Run): Promise<RunContext> {
    const [state, secondsPerMinute] = await Promise.all([
      this.city.readRun(run.cityRunId), this.store.secondsPerMinute(run.id),
    ]);
    return { run, clock: new CityClock(state.at, state.ends_at, secondsPerMinute), news: this.signalFor(run.id) };
  }

  private signalFor(runId: number): Signal {
    let signal = this.signals.get(runId);
    if (!signal) this.signals.set(runId, signal = new Signal());
    return signal;
  }
}
