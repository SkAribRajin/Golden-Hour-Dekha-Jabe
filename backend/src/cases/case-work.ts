import { bankName } from '../banks.ts';
import type { Advice, UsedAdvice } from '../investigation/officer-advice.ts';
import type { CorrectionStore } from '../store/correction-store.ts';
import type { ActionRunner, CaseRef, Trouble } from '../actions/action-runner.ts';
import type { AiClient } from '../ai/ai-client.ts';
import type { CityClient } from '../city/client.ts';
import type { ActionBody, ActionResult, CallerAnswer, Info } from '../city/records.ts';
import type { CustomerMessage } from '../city/types.ts';
import type { DocumentLibrary } from '../documents/library.ts';
import type { RuleCards } from '../documents/rule-cards.ts';
import type { Reading } from '../investigation/read-message.ts';
import type { RunContext } from '../runs/run-context.ts';
import type { CaseStore, Step } from '../store/case-store.ts';
import type { FreezeStore } from '../store/freeze-store.ts';

export interface Tools {
  corrections: CorrectionStore;
  cases: CaseStore;
  freezes: FreezeStore;
  actions: ActionRunner;
  city: CityClient;
  ai: AiClient;
  library: DocumentLibrary;
  rules: RuleCards;
}

/** One case being worked on: who wrote, what they want, and the city's case where we act. */
export class CaseWork {
  readonly tools: Tools;
  readonly context: RunContext;
  readonly target: CaseRef;
  readonly message: CustomerMessage;
  readonly reading: Reading;
  /** Set once the case is being closed, so it is never closed twice. */
  closing: Promise<void> | null = null;

  constructor(tools: Tools, context: RunContext, target: CaseRef, message: CustomerMessage, reading: Reading) {
    this.tools = tools;
    this.context = context;
    this.target = target;
    this.message = message;
    this.reading = reading;
  }

  /** Opens the case at the city, or finds the one we opened before a restart. */
  static async open(tools: Tools, context: RunContext, caseId: number, message: CustomerMessage, reading: Reading): Promise<CaseWork> {
    let cityCaseId = await tools.cases.cityCaseId(caseId);
    if (!cityCaseId) {
      cityCaseId = await tools.city.openCase(context.run.cityRunId, [message.id]);
      await tools.cases.saveCityCaseId(caseId, cityCaseId);
      context.news.notify();
    }
    return new CaseWork(tools, context, { id: caseId, cityCaseId }, message, reading);
  }

  get runId(): number {
    return this.context.run.id;
  }

  step(step: Step): Promise<void> {
    console.log(`Run ${this.context.run.cityRunId}, case ${this.target.id}: [${step.actor}] ${step.title}`);
    return this.tools.cases.addStep(this.runId, this.message.id, { cityTime: this.context.clock.now().toISOString(), ...step });
  }

  /** Shows which officer corrections were weighed, once for each. */
  async recordAdvice(advice: Advice[], used: UsedAdvice = []): Promise<void> {
    for (const { id, bank, alike, officerSays, why } of advice) {
      const answer = used.find((item) => item.id === id);
      const title = answer?.changedTheDecision ? `Used officer correction ${id}` : `Weighed officer correction ${id}`;
      if (!answer || (await this.tools.cases.hasStep(this.runId, this.message.id, title))) continue;
      await this.step({
        actor: 'AI', title, result: answer.how, evidence: [id],
        reason: `An officer of ${bankName(bank)} said about a similar case: it should be ${officerSays}, because "${why}". Similar: ${alike}`,
      });
    }
  }

  act<T extends ActionResult>(name: string, body: ActionBody): Promise<T> {
    const onTrouble = ({ title, reason, next }: Trouble) => this.step({ actor: 'CITY', title, reason, result: next, failed: true });
    return this.tools.actions.perform<T>(this.context, { ...this.target, onTrouble }, name, body);
  }

  /** Asks the caller for one thing. Waits for a late answer too, and returns `null` when there is none. */
  async ask(info: Info, reason: string): Promise<CallerAnswer | null> {
    const name = `ask ${info}`;
    const isNew = (await this.tools.actions.history(this.target.id, name)).length === 0;
    const answerTitle = `Caller's answer: ${info}`;
    if (isNew) await this.step({ actor: 'CODE', title: `Asked the caller: ${info}`, result: 'Waiting for the answer', reason });
    const first = await this.act<CallerAnswer>(name, { type: 'ASK_CALLER', info, message_id: this.message.id });
    const answer = first.status === 'LATER' ? await this.lateAnswer(info) : first;
    const found = answer?.status === 'AVAILABLE' ? answer : null;
    if (!(await this.tools.cases.hasStep(this.runId, this.message.id, answerTitle))) {
      const text = info === 'ONE_TIME_CODE' ? 'Sent a code (not kept in our records)' : found?.text || 'Sent a file';
      await this.step({
        actor: 'CITY', title: answerTitle, result: found ? text : 'The caller does not have it',
        evidence: [found?.evidence_id, ...(found?.attachments ?? []).map((file) => file.id)].filter((id) => id !== undefined),
      });
    }
    return found;
  }

  private async lateAnswer(info: Info): Promise<CallerAnswer | null> {
    while (this.context.clock.minutesLeft() > 0) {
      const answer = await this.tools.cases.callerUpdate(this.runId, this.message.id, info);
      if (answer) return answer;
      await this.context.news.wait(this.context.clock.realMs(5));
    }
    return null;
  }
}
