import { RunOverError } from '../actions/action-runner.ts';
import { AiUnavailableError } from '../ai/ai-client.ts';
import type { AiFile } from '../ai/providers.ts';
import { CityError } from '../city/client.ts';
import type { CustomerMessage } from '../city/types.ts';
import { BankRecords } from '../investigation/bank-records.ts';
import { readMessage, type Reading } from '../investigation/read-message.ts';
import type { RunContext, RunContexts } from '../runs/run-context.ts';
import type { CaseSummary, SavedMessage, Step } from '../store/case-store.ts';
import type { Run } from '../store/event-store.ts';
import { answerQuestion } from './answer-question.ts';
import { CaseWork, type Tools } from './case-work.ts';
import { LAST_CHANCE_MINUTES } from './close-in-time.ts';
import { closeCase } from './closing.ts';
import { findFreeze, handleRelease } from './release-case.ts';
import { findSameMatter, type EarlierReport } from './same-matter.ts';
import { shortReply } from './short-replies.ts';
import { TheftCase } from './theft-case.ts';

/** Used when we can't even read the run's clock. Otherwise we try until the run ends, because an outage can pass. */
const TRIES_WITHOUT_CLOCK = 5;
const RETRY_DELAY_MS = 4_000;
const LONGEST_DELAY_MS = 20_000;
const SHORTEST_DELAY_MS = 100;

/** Takes each customer message from "received" to "finished". Messages are worked on side by side. */
export class CaseDesk {
  private readonly tools: Tools;
  private readonly contexts: RunContexts;
  private readonly readingQueue = new Map<number, Promise<unknown>>();
  private readonly inProgress = new Set<string>();

  constructor(tools: Tools, contexts: RunContexts) {
    this.tools = tools;
    this.contexts = contexts;
  }

  /** Saves the message, then works on it without making later events wait. */
  async receive(run: Run, message: CustomerMessage): Promise<void> {
    await this.tools.cases.addMessage(run.id, message);
    this.start(run, { message, reading: null, caseId: null });
  }

  /** After a restart: continue the messages that were not finished. */
  async resume(run: Run): Promise<void> {
    for (const saved of await this.tools.cases.unfinishedMessages(run.id)) {
      if (run.status === 'ENDED') await this.stopBecauseRunEnded(run, saved.message);
      else this.start(run, saved);
    }
  }

  private start(run: Run, saved: SavedMessage): void {
    const name = `${run.id}/${saved.message.id}`;
    if (this.inProgress.has(name)) return;
    this.inProgress.add(name);
    void this.workWithRetries(run, saved).finally(() => this.inProgress.delete(name));
  }

  private async workWithRetries(run: Run, saved: SavedMessage): Promise<void> {
    const { message } = saved;
    for (let attempt = 1, canTryAgain = true; canTryAgain; attempt++) {
      try {
        await this.work(await this.contexts.for(run), saved);
        await this.tools.cases.finishMessage(run.id, message.id, 'DONE');
        return;
      } catch (error) {
        if (error instanceof RunOverError) return this.stopBecauseRunEnded(run, message).catch(() => undefined);
        console.error(`Run ${run.cityRunId}, ${message.id}: try ${attempt} failed: ${(error as Error).message}`);
        canTryAgain = await this.hasTimeLeft(run, attempt);
        const delay = await this.delayBeforeRetry(run, attempt);
        const step: Step = {
          actor: error instanceof AiUnavailableError ? 'AI' : 'CODE', title: 'Something failed', failed: true, reason: (error as Error).message,
          result: canTryAgain ? 'Trying again' : 'Gave up. A person must look at this message', cityTime: await this.cityTime(run),
        };
        await this.tools.cases.addStep(run.id, message.id, step).catch(() => undefined);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
    await this.tools.cases.finishMessage(run.id, message.id, 'FAILED').catch(() => undefined);
  }

  /** Never sleeps past the last chance, when a case must be closed with what we know. */
  private async delayBeforeRetry(run: Run, attempt: number): Promise<number> {
    const delay = Math.min(RETRY_DELAY_MS * attempt, LONGEST_DELAY_MS);
    const clock = (await this.contexts.for(run).catch(() => null))?.clock;
    return clock ? Math.max(SHORTEST_DELAY_MS, Math.min(delay, clock.realMs(clock.minutesLeft() - LAST_CHANCE_MINUTES))) : delay;
  }

  /** The city's time for a step. Without a connection to the city there is none. */
  private async cityTime(run: Run): Promise<string | undefined> {
    return (await this.contexts.for(run).catch(() => null))?.clock.now().toISOString();
  }

  private async hasTimeLeft(run: Run, attempt: number): Promise<boolean> {
    const context = await this.contexts.for(run).catch(() => null);
    return context ? context.clock.minutesLeft() > 0 : attempt < TRIES_WITHOUT_CLOCK;
  }

  private async stopBecauseRunEnded(run: Run, message: CustomerMessage): Promise<void> {
    await this.tools.cases.addStep(run.id, message.id, { actor: 'CODE', title: 'The run ended before this was finished', result: 'Nothing more can be done', failed: true, cityTime: await this.cityTime(run) });
    await this.tools.cases.finishMessage(run.id, message.id, 'FAILED');
  }

  private async work(context: RunContext, saved: SavedMessage): Promise<void> {
    const { message } = saved;
    if (!saved.reading) Object.assign(saved, await this.oneAtATime(context.run.id, () => this.read(context, message)));
    const reading = saved.reading!;
    if (saved.caseId === null) return answerQuestion(this.tools, context, message, reading);
    if (reading.sameMatterAs !== null) return this.joinCase(context, saved, reading, saved.caseId);
    if (reading.request === 'RELEASE_FREEZE') return this.release(context, message, reading, saved.caseId);
    return new TheftCase(await CaseWork.open(this.tools, context, saved.caseId, message, reading)).run();
  }

  /** Messages are read in order within a run, so a second caller is matched to the first caller's case. */
  private oneAtATime<T>(runId: number, job: () => Promise<T>): Promise<T> {
    const result = (this.readingQueue.get(runId) ?? Promise.resolve()).then(job);
    this.readingQueue.set(runId, result.catch(() => undefined));
    return result;
  }

  private async read(context: RunContext, message: CustomerMessage): Promise<{ reading: Reading; caseId: number | null }> {
    const { cases, ai, city } = this.tools;
    const runId = context.run.id;
    const earlier = await cases.casesOfRun(runId);
    const files = await this.downloadFiles(context, message);
    const records = new BankRecords(city, context.run.cityRunId);
    const reading = await readMessage(ai, runId, message, records, earlier.map(({ id, summary }) => ({ id, summary })), files);
    const samePayment = earlier.find((other) => other.payments.some((ref) => reading.reportedPayments.includes(ref)));
    if (samePayment) reading.sameMatterAs = samePayment.id;
    if (reading.sameMatterAs === null) {
      reading.sameMatterAs = findSameMatter(message, reading, await this.earlierReports(earlier, records));
      if (reading.sameMatterAs !== null) reading.forSomeoneElse = true;
    }
    if (reading.request !== 'REPORT_THEFT') reading.sameMatterAs = null;

    const joins = earlier.find((other) => other.id === reading.sameMatterAs && !other.closed);
    const needsCase = reading.request === 'REPORT_THEFT' || reading.request === 'RELEASE_FREEZE';
    const caseId = joins?.id ?? (needsCase
      ? await cases.openCase(runId, reading.request, `${message.customer.name}: ${reading.summary}`, joins ? [] : reading.reportedPayments)
      : null);
    await cases.saveReading(runId, message.id, reading, caseId);
    await cases.addStep(runId, message.id, {
      actor: 'AI', title: 'Read the message', result: reading.summary, cityTime: message.at,
      reason: `Request: ${reading.request}. How it happened: ${reading.method}${reading.unsureAbout.length ? `. Unsure: ${reading.unsureAbout.join('; ')}` : ''}`,
      evidence: [message.id, ...reading.reportedPayments, ...files.map((file) => file.id)],
    });
    return { reading, caseId };
  }

  private async earlierReports(earlier: CaseSummary[], records: BankRecords): Promise<EarlierReport[]> {
    const reports = await Promise.all(earlier.filter((other) => other.payments.length > 0).map(async (other) => {
      const [[first], payments] = await Promise.all([this.tools.cases.messagesOf(other.id), Promise.all(other.payments.map((ref) => records.transfer(ref)))]);
      return first ? [{ caseId: other.id, victim: first.customer, stolen: payments.reduce((sum, payment) => sum + (payment?.amount ?? 0), 0) }] : [];
    }));
    return reports.flat();
  }

  /** Another caller about a matter we already know. Their own case would only repeat the work. */
  private async joinCase(context: RunContext, saved: SavedMessage, reading: Reading, caseId: number): Promise<void> {
    const { cases, city } = this.tools;
    const { message } = saved;
    const earlierCase = reading.sameMatterAs!;
    if (caseId !== earlierCase) {
      const work = await CaseWork.open(this.tools, context, caseId, message, reading);
      return closeCase(work, {
        outcome: 'DUPLICATE', reason: `Case ${earlierCase} already covers this matter and is closed`, whatHappened: [`Handled in our case ${earlierCase}`],
        unsureAbout: [], evidence: [], ownAccounts: message.customer.accounts, mayShareDetails: false,
      });
    }
    let cityCaseId = await cases.cityCaseId(caseId);
    while (!cityCaseId && context.clock.minutesLeft() > 0) {
      await context.news.wait(context.clock.realMs(1));
      cityCaseId = await cases.cityCaseId(caseId);
    }
    if (!cityCaseId) throw new RunOverError('RUN_FINISHED');
    try {
      await city.addMessage(context.run.cityRunId, cityCaseId, message.id);
    } catch (error) {
      if (!(error instanceof CityError && error.code === 'CASE_CLOSED')) throw error;
      // The case closed while this message was on its way. A case of its own still gives the caller an answer.
      saved.caseId = await cases.openCase(context.run.id, 'REPORT_THEFT', `${message.customer.name}: ${reading.summary}`, []);
      await cases.saveReading(context.run.id, message.id, reading, saved.caseId);
      return this.joinCase(context, saved, reading, saved.caseId);
    }
    const text = shortReply('linked', reading.language);
    if (!(await cases.hasReply(context.run.id, message.id))) {
      await city.reply(context.run.cityRunId, message.id, text);
      await cases.saveReply(context.run.id, message.id, text);
    }
    await cases.addStep(context.run.id, message.id, {
      actor: 'CODE', title: 'Joined an earlier case', result: `Same matter as case ${caseId}`, reason: 'Same event and same victim, so one case covers both',
      cityTime: context.clock.now().toISOString(),
    });
  }

  private async release(context: RunContext, message: CustomerMessage, reading: Reading, caseId: number): Promise<void> {
    const frozen = await findFreeze({ tools: this.tools, context, message, reading });
    const work = await CaseWork.open(this.tools, context, caseId, message, reading);
    if (frozen) return handleRelease(work, frozen);
    return closeCase(work, {
      outcome: 'RELEASE_REFUSED', reason: 'We found no active freeze that this customer may ask about', whatHappened: ['No active freeze was found, so there is nothing to lift'],
      unsureAbout: [], evidence: [], ownAccounts: message.customer.accounts, mayShareDetails: !reading.forSomeoneElse,
    });
  }

  private downloadFiles(context: RunContext, message: CustomerMessage): Promise<AiFile[]> {
    return Promise.all(message.attachments.map(async ({ id }) => ({
      id, pdfBase64: (await this.tools.city.readFile(context.run.cityRunId, id)).toString('base64'),
    })));
  }
}
