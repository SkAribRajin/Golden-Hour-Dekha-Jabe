import { MODELS_BY_CARE, type Care, type Model, type Provider } from './models.ts';
import type { ProviderError } from './providers.ts';

export interface Slot {
  model: Model;
  key: string;
  /** For records. The key itself is never shown. */
  keyNumber: number;
}

const MINUTE = 60_000;
/** An overload usually passes quickly, and a minute is more than six city minutes. */
const OVERLOAD_REST = 10_000;

/** Chooses which model and key to use next, and rests the ones that failed. */
export class ModelPool {
  private readonly keys: Record<Provider, string[]>;
  private readonly restingUntil = new Map<string, number>();
  private readonly lastUsed = new Map<string, number>();
  private uses = 0;

  constructor(keys: Record<Provider, string[]>) {
    this.keys = keys;
  }

  /** The best model that is not resting, with the key that has waited longest. */
  next(care: Care, needsFiles: boolean, now = Date.now()): Slot | null {
    for (const model of MODELS_BY_CARE[care]) {
      if ((needsFiles && !model.readsFiles) || (this.restingUntil.get(model.name) ?? 0) > now) continue;
      const ready = this.keys[model.provider]
        .map((key, index) => ({ model, key, keyNumber: index + 1 }))
        .filter((slot) => (this.restingUntil.get(slotName(slot)) ?? 0) <= now)
        .sort((a, b) => (this.lastUsed.get(slotName(a)) ?? 0) - (this.lastUsed.get(slotName(b)) ?? 0));
      if (ready[0]) {
        this.lastUsed.set(slotName(ready[0]), ++this.uses);
        return ready[0];
      }
    }
    return null;
  }

  rest(slot: Slot, error: ProviderError, now = Date.now()): void {
    this.restingUntil.set(isModelTrouble(error) ? slot.model.name : slotName(slot), now + restTime(error));
  }
}

function slotName(slot: Slot): string {
  return `${slot.model.name}#${slot.keyNumber}`;
}

/** A slow or overloaded model is just as slow with another key. */
function isModelTrouble(error: ProviderError): boolean {
  return error.status === null || error.status >= 500;
}

function restTime(error: ProviderError): number {
  if (error.dailyLimit || error.status === 401 || error.status === 403) return 60 * MINUTE;
  return error.status !== null && error.status >= 500 ? OVERLOAD_REST : MINUTE;
}
