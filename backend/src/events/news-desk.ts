import type { ActionRunner } from '../actions/action-runner.ts';
import type { CallerAnswer, CityDocument } from '../city/records.ts';
import type { CityEvent } from '../city/types.ts';
import type { DocumentLibrary } from '../documents/library.ts';
import type { RuleCards } from '../documents/rule-cards.ts';
import type { RunContexts } from '../runs/run-context.ts';
import type { CaseStore } from '../store/case-store.ts';
import type { Run } from '../store/event-store.ts';
import type { FreezeStore } from '../store/freeze-store.ts';

interface Parts {
  actions: ActionRunner;
  cases: CaseStore;
  freezes: FreezeStore;
  library: DocumentLibrary;
  rules: RuleCards;
  contexts: RunContexts;
}

/** Saves news from the city, then wakes the cases that may be waiting for it. */
export class NewsDesk {
  private readonly parts: Parts;

  constructor(parts: Parts) {
    this.parts = parts;
  }

  async receive(run: Run, event: CityEvent): Promise<void> {
    await this.save(run, event);
    this.parts.contexts.notify(run.id);
  }

  private async save(run: Run, event: CityEvent): Promise<void> {
    const { actions, cases, freezes, library, rules } = this.parts;
    switch (event.kind) {
      case 'ACTION_RESULT':
        return actions.saveResult(run.id, event.action_id, event.result);
      case 'CALLER_UPDATE':
        return cases.saveCallerUpdate(run.id, event.message_id, String(event.info), { ...(event as unknown as CallerAnswer), status: 'AVAILABLE' });
      case 'FREEZE_LAPSED':
        return freezes.setStatus(run.id, [event.freeze_id], 'LAPSED');
      case 'RULE_CHANGE': {
        await library.replaceDuringRun(run.id, event.withdrawn, event.document as CityDocument);
        await freezes.setStatus(run.id, (event.freezes_under_review as string[] | undefined) ?? [], 'UNDER_REVIEW');
        // Read the new rule now, so that no case has to wait for it. A failure here is tried again when a case needs it.
        void rules.forBank(String(event.bank), run.id, new Date(event.at)).catch(() => undefined);
        return;
      }
    }
  }
}
