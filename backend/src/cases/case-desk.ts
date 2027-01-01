import { AiUnavailableError, type AiClient } from '../ai/ai-client.ts';
import type { AiFile } from '../ai/providers.ts';
import type { CityClient } from '../city/client.ts';
import type { Transfer } from '../city/records.ts';
import type { CustomerMessage } from '../city/types.ts';
import { BankRecords, type AccountRecord } from '../investigation/bank-records.ts';
import { collectFacts } from '../investigation/facts.ts';
import { judgeTheft } from '../investigation/judge-theft.ts';
import { followMoney } from '../investigation/money-trail.ts';
import { readMessage, type Reading } from '../investigation/read-message.ts';
import type { CaseStore, SavedMessage, Step } from '../store/case-store.ts';
import type { Run } from '../store/event-store.ts';

const MAX_TRIES = 4;
const RETRY_DELAY_MS = 4_000;

/** Takes each customer message from "received" to "decided", and writes down every step. */
export class CaseDesk {
  private readonly store: CaseStore;
  private readonly city: CityClient;
  private readonly ai: AiClient;
  private readonly readingQueue = new Map<number, Promise<unknown>>();
  private readonly inProgress = new Set<string>();

  constructor(store: CaseStore, city: CityClient, ai: AiClient) {
    this.store = store;
    this.city = city;
    this.ai = ai;
  }

  /** Saves the message, then works on it without making later events wait. */
  async receive(run: Run, message: CustomerMessage): Promise<void> {
    await this.store.addMessage(run.id, message);
    this.start(run, { message, reading: null, caseId: null });
  }

  /** After a restart: continue the messages that were not finished. */
  async resume(run: Run): Promise<void> {
    for (const saved of await this.store.unfinishedMessages(run.id)) this.start(run, saved);
  }

  private start(run: Run, saved: SavedMessage): void {
    const name = `${run.id}/${saved.message.id}`;
    if (this.inProgress.has(name)) return;
    this.inProgress.add(name);
    void this.workWithRetries(run, saved).finally(() => this.inProgress.delete(name));
  }

  private async workWithRetries(run: Run, saved: SavedMessage): Promise<void> {
    const { message } = saved;
    for (let attempt = 1; attempt <= MAX_TRIES; attempt++) {
      try {
        await this.work(run, saved);
        await this.store.finishMessage(run.id, message.id, 'DONE');
        return;
      } catch (error) {
        console.error(`Run ${run.cityRunId}, ${message.id}: try ${attempt} failed: ${(error as Error).message}`);
        const step: Step = {
          actor: error instanceof AiUnavailableError ? 'AI' : 'CODE', title: 'Something failed',
          result: attempt < MAX_TRIES ? 'Trying again' : 'Gave up. A person must look at this message',
          reason: (error as Error).message, failed: true,
        };
        await this.store.addStep(run.id, message.id, step).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
      }
    }
    await this.store.finishMessage(run.id, message.id, 'FAILED').catch(() => undefined);
  }

  private async work(run: Run, saved: SavedMessage): Promise<void> {
    const { message } = saved;
    const records = new BankRecords(this.city, run.cityRunId);
    if (!saved.reading) Object.assign(saved, await this.oneAtATime(run.id, () => this.read(run, message, records)));
    const reading = saved.reading!;
    const joinedEarlierCase = reading.sameMatterAs !== null;
    if (reading.request === 'REPORT_THEFT' && saved.caseId !== null && !joinedEarlierCase) {
      await this.investigateTheft(run, message, reading, saved.caseId, records);
    }
  }

  /** Messages are read in order within a run, so a second caller is matched to the first caller's case. */
  private oneAtATime<T>(runId: number, job: () => Promise<T>): Promise<T> {
    const result = (this.readingQueue.get(runId) ?? Promise.resolve()).then(job);
    this.readingQueue.set(runId, result.catch(() => undefined));
    return result;
  }

  private async read(run: Run, message: CustomerMessage, records: BankRecords): Promise<{ reading: Reading; caseId: number | null }> {
    const openCases = await this.store.openCases(run.id);
    const files = await this.downloadFiles(run, message);
    const reading = await readMessage(this.ai, run.id, message, records, openCases.map(({ id, summary }) => ({ id, summary })), files);
    const samePayment = openCases.find((openCase) => openCase.payments.some((ref) => reading.reportedPayments.includes(ref)));
    if (samePayment) reading.sameMatterAs = samePayment.id;

    const caseId = reading.sameMatterAs ?? (await this.openCaseIfNeeded(run, message, reading));
    await this.store.saveReading(run.id, message.id, reading, caseId);
    await this.step(run, message, {
      actor: 'AI', title: 'Read the message', result: reading.summary,
      reason: `Request: ${reading.request}. How it happened: ${reading.method}`,
      evidence: [message.id, ...reading.reportedPayments, ...files.map((file) => file.id)], cityTime: message.at,
    });
    if (reading.sameMatterAs !== null) {
      await this.step(run, message, {
        actor: samePayment ? 'CODE' : 'AI', title: 'Linked to an earlier case', result: `Same matter as case ${reading.sameMatterAs}`,
        reason: samePayment ? 'Both messages report the same payment' : 'Same event and same victim',
      });
    }
    return { reading, caseId };
  }

  private async openCaseIfNeeded(run: Run, message: CustomerMessage, reading: Reading): Promise<number | null> {
    const needsCase = reading.request === 'REPORT_THEFT' || reading.request === 'RELEASE_FREEZE';
    if (!needsCase) return null;
    return this.store.openCase(run.id, reading.request, `${message.customer.name}: ${reading.summary}`, reading.reportedPayments);
  }

  private async investigateTheft(run: Run, message: CustomerMessage, reading: Reading, caseId: number, records: BankRecords): Promise<void> {
    const stolen = (await Promise.all(reading.reportedPayments.map((ref) => records.transfer(ref)))).filter((t) => t !== null);
    if (stolen.length === 0) {
      await this.step(run, message, {
        actor: 'CODE', title: 'No payment to follow', result: 'The report does not point to a payment we can find', reason: reading.unsureAbout.join('; '),
      });
      return;
    }
    const { at } = await this.city.readRun(run.cityRunId);
    const trail = await followMoney(stolen, records);
    const facts = collectFacts(trail, await this.sendersOf(stolen, records), new Date(at));
    await this.store.saveInvestigation(caseId, trail, facts);
    await this.step(run, message, {
      actor: 'CODE', title: 'Followed the money', cityTime: at,
      result: trail.movements.map((m) => `${m.amount} Tk ${m.from} to ${m.to}`).join('; '),
      reason: `${trail.cashedOut} Tk is already cash. ${trail.holders.reduce((sum, h) => sum + h.stillThere, 0)} Tk is still in accounts`,
      evidence: trail.movements.map((movement) => movement.ref),
    });

    const judgement = await judgeTheft(this.ai, run.id, message, reading, trail, facts);
    await this.store.saveJudgement(caseId, judgement);
    await this.step(run, message, {
      actor: 'AI', title: `Decision: ${judgement.verdict}`, cityTime: at, reason: judgement.reason, evidence: judgement.facts,
      result: judgement.accounts.map((account) => `${account.accountId}: ${account.role} (${account.confidence}% sure)`).join('; '),
    });
  }

  private async sendersOf(stolen: Transfer[], records: BankRecords): Promise<Map<string, AccountRecord>> {
    const senders = new Map<string, AccountRecord>();
    for (const id of new Set(stolen.map((transfer) => transfer.from_account))) {
      const record = await records.account(id);
      if (record) senders.set(id, record);
    }
    return senders;
  }

  private downloadFiles(run: Run, message: CustomerMessage): Promise<AiFile[]> {
    return Promise.all(message.attachments.map(async ({ id }) => ({
      id, pdfBase64: (await this.city.readFile(run.cityRunId, id)).toString('base64'),
    })));
  }

  private step(run: Run, message: CustomerMessage, step: Step): Promise<void> {
    console.log(`Run ${run.cityRunId}, ${message.id}: [${step.actor}] ${step.title}`);
    return this.store.addStep(run.id, message.id, step);
  }
}
