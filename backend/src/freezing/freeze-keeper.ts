import { RunOverError } from '../actions/action-runner.ts';
import type { Approval, FreezeResult, Refusal, Transfer } from '../city/records.ts';
import type { CaseWork } from '../cases/case-work.ts';
import { readPoliceReport, whyReportDoesNotMatch } from '../cases/police-report.ts';
import { bankName } from '../banks.ts';
import type { FreezeRule, Proof } from '../documents/rule-cards.ts';
import type { Holder } from '../investigation/money-trail.ts';
import type { SavedFreeze } from '../store/freeze-store.ts';
import { planFreeze, type FreezePlan } from './plan-freeze.ts';

const MAX_REQUESTS_PER_ACCOUNT = 6;
const MAX_ERRORS = 3;
const DEFAULT_TEMPORARY_MINUTES = 30;
/** A bank can end a temporary freeze earlier than its document says, and renewing takes about 6 minutes. So we renew early. */
const RENEW_AFTER_SHARE = 1 / 4;
/** With less time than this, a renewed freeze could not be confirmed before the run ends. */
const MINUTES_TO_RENEW_AND_CONFIRM = 9;

export interface FreezeTarget {
  holder: Holder;
  amount: number;
}

/** Gets stolen money frozen at each bank by that bank's own rules, and keeps it frozen. */
export class FreezeKeeper {
  private readonly work: CaseWork;
  private readonly payments: Transfer[];
  private readonly statement: Promise<string | null>;
  private readonly busy = new Map<string, Promise<void>>();
  private readonly givenUp = new Map<string, string>();
  private readonly errors = new Map<string, number>();
  private policeReport: Promise<void> | null = null;
  private policeFileId: string | null = null;

  constructor(work: CaseWork, payments: Transfer[], statement: Promise<string | null>) {
    this.work = work;
    this.payments = payments;
    this.statement = statement;
  }

  /** Saves freezes that a bank accepted while we were down. Without this, we would take our own freeze for someone else's. */
  async recover(): Promise<void> {
    for (const { body, result } of await this.work.tools.actions.history(this.work.target.id, 'freeze ')) {
      if (body.type !== 'REQUEST_FREEZE' || !isAccepted(result) || this.busy.has(body.account_id)) continue;
      const known = await this.work.tools.freezes.find(this.work.runId, result.freeze_id);
      if (!known) await this.recordAccepted(body.account_id, body.basis, body.evidence, result.freeze_id);
    }
  }

  isBusy(): boolean {
    return this.busy.size > 0;
  }

  /** Accounts where we could not freeze, with the reason. */
  failures(): [accountId: string, reason: string][] {
    return [...this.givenUp];
  }

  /** Starts a request for each target in parallel, so a slow bank doesn't delay the others. */
  async pursue(targets: FreezeTarget[]): Promise<void> {
    for (const { holder, amount } of targets) {
      this.startTask(holder.accountId, () => this.freeze(holder, amount));
    }
    for (const freeze of await this.work.tools.freezes.ofCase(this.work.target.id)) {
      if (freeze.status === 'UNDER_REVIEW') this.startTask(freeze.freezeId, () => this.confirmUnderNewRule(freeze));
      else if (freeze.status === 'ACTIVE' && freeze.kind === 'TEMPORARY') this.startTask(freeze.freezeId, () => this.makePermanent(freeze));
    }
  }

  async releaseAll(reason: string, accountIds?: string[]): Promise<void> {
    for (const freeze of await this.work.tools.freezes.ofCase(this.work.target.id)) {
      const wanted = !accountIds || accountIds.includes(freeze.accountId);
      if (!wanted || (freeze.status !== 'ACTIVE' && freeze.status !== 'UNDER_REVIEW')) continue;
      const evidence = [...freeze.trace, freeze.accountId, ...((await this.statementNow()) ?? [])];
      const result = await this.work.act<FreezeResult>(`release ${freeze.freezeId}`, { type: 'RELEASE_FREEZE', freeze_id: freeze.freezeId, reason, evidence });
      if (result.status === 'ACCEPTED') await this.work.tools.freezes.setStatus(this.work.runId, [freeze.freezeId], 'RELEASED');
      await this.work.step({
        actor: 'CITY', title: `${bankName(freeze.bank)} ${result.status === 'ACCEPTED' ? 'released' : 'did not release'} our freeze`,
        result: `${freeze.amount} Tk in ${freeze.accountId}${result.reason ? `: ${result.reason}` : ''}`, reason, evidence, failed: result.status === 'REJECTED',
      });
    }
  }

  private startTask(name: string, task: () => Promise<void>): void {
    if (this.busy.has(name) || this.givenUp.has(name)) return;
    const running = task()
      .catch(async (error: Error) => {
        if (error instanceof RunOverError) return;
        const errors = (this.errors.get(name) ?? 0) + 1;
        this.errors.set(name, errors);
        if (errors >= MAX_ERRORS) this.givenUp.set(name, error.message);
        await this.work.step({
          actor: 'CODE', title: `A problem with ${name}`, result: errors >= MAX_ERRORS ? 'Stopped trying' : 'Trying again', reason: error.message, failed: true,
        }).catch(() => undefined);
      })
      .finally(() => {
        this.busy.delete(name);
        this.work.context.news.notify();
      });
    this.busy.set(name, running);
  }

  private async freeze(holder: Holder, wanted: number): Promise<void> {
    const { accountId } = holder;
    const bank = holder.record.account.bank;
    const trace = holder.arrivals.map((arrival) => arrival.ref);
    const prefix = `freeze ${accountId} `;
    const earlier = await this.work.tools.actions.history(this.work.target.id, prefix);
    if (earlier.length >= MAX_REQUESTS_PER_ACCOUNT) return this.giveUp(accountId, `${bankName(bank)} did not accept ${earlier.length} requests`);
    const unfinished = earlier.find((action) => action.result === null);
    if (unfinished?.body.type === 'REQUEST_FREEZE') {
      const body = unfinished.body;
      const result = await this.work.act<FreezeResult>(unfinished.name, body);
      return this.handleAnswer(result, accountId, bank, body.amount, body.basis, body.evidence, null);
    }

    const plan = await this.planWithProof(bank, accountId, wanted);
    if (!plan) return;
    if (plan.rule.oneRequestPerAccount && earlier.some((action) => isAccepted(action.result))) {
      return this.giveUp(accountId, `${bankName(bank)} allows one request for an account in a case, and it was used`);
    }
    const evidence = [...trace, accountId, ...((await this.statementNow()) ?? []), ...(this.policeFileId ? [this.policeFileId] : [])];
    if (plan.needsApproval) {
      const approval = await this.getApproval(accountId, bank, plan.amount, evidence);
      if (!approval) return;
      evidence.push(approval);
    }
    const lastRefusal = (earlier.at(-1)?.result as FreezeResult | undefined)?.reason;
    const channel = lastRefusal === 'WRONG_CHANNEL' && lastChannel(earlier.at(-1)!.body) === plan.channel ? opposite(plan.channel) : plan.channel;
    await this.work.step({
      actor: 'CODE', title: `Asked ${bankName(bank)} to freeze`, evidence, documents: [plan.rule.basis],
      result: `${plan.amount} Tk in ${accountId}, ${plan.rule.kind.toLowerCase()}${channel ? ', through the night desk' : ''}`,
      reason: `Rule ${plan.rule.basis}: "${plan.rule.quotes[0]}"`,
    });
    const result = await this.work.act<FreezeResult>(`${prefix}#${earlier.length + 1}`, {
      type: 'REQUEST_FREEZE', account_id: accountId, amount: plan.amount, basis: plan.rule.basis, evidence, ...(channel ? { channel } : {}),
    });
    await this.handleAnswer(result, accountId, bank, plan.amount, plan.rule.basis, evidence, plan.rule);
  }

  /** Waits for proof that is on its way. Returns null when the bank's rule can't be met. */
  private async planWithProof(bank: string, accountId: string, amount: number): Promise<FreezePlan | null> {
    const { context, tools } = this.work;
    const card = await tools.rules.forBank(bank, this.work.runId, context.clock.now());
    if (card.freezeRules.some((rule) => needsPoliceReport(rule, amount))) this.startPoliceReport();
    let plan = planFreeze(card.freezeRules, amount, await this.proofNow(), context.clock.timeOfDay());
    if (plan.missing.includes('CALLER_STATEMENT')) {
      await this.statement;
      plan = planFreeze(card.freezeRules, amount, await this.proofNow(), context.clock.timeOfDay());
    }
    if (plan.missing.includes('POLICE_REPORT')) {
      await this.policeReport;
      plan = planFreeze(card.freezeRules, amount, await this.proofNow(), context.clock.timeOfDay());
    }
    if (plan.missing.length === 0) return plan;
    await this.giveUp(accountId, `${plan.rule.basis} asks for ${plan.missing.join(' and ')}, and the caller could not give it`);
    return null;
  }

  private async getApproval(accountId: string, bank: string, amount: number, evidence: string[]): Promise<string | null> {
    await this.work.step({ actor: 'CODE', title: `Asked ${bankName(bank)} to approve a large freeze`, result: `${amount} Tk in ${accountId}`, evidence });
    const approval = await this.work.act<Approval>(`approve ${accountId} ${amount}`, { type: 'ESCALATE', account_id: accountId, amount, evidence });
    await this.work.step({
      actor: 'CITY', title: `${bankName(bank)}: ${approval.status.toLowerCase()}`, result: approval.reason ?? `Approved ${amount} Tk`,
      evidence: approval.evidence_id ? [approval.evidence_id] : [], failed: approval.status === 'REFUSED',
    });
    if (approval.status === 'APPROVED' && approval.evidence_id) return approval.evidence_id;
    await this.giveUp(accountId, `The approval was refused: ${approval.reason}`);
    return null;
  }

  private async handleAnswer(
    result: FreezeResult, accountId: string, bank: string, amount: number, basis: string, evidence: string[], rule: FreezeRule | null,
  ): Promise<void> {
    if (isAccepted(result)) return this.recordAccepted(accountId, basis, evidence, result.freeze_id);
    await this.work.step({
      actor: 'CITY', title: `${bankName(bank)} refused the freeze`, result: `${amount} Tk in ${accountId}: ${result.reason}`, documents: [basis], failed: true,
      reason: result.reason ? NEXT_MOVE[result.reason] : undefined,
    });
    if (result.reason === 'EVIDENCE_MISSING') await this.statement;
    if (result.reason === 'POLICE_REPORT_REQUIRED') {
      this.startPoliceReport();
      await this.policeReport;
      if (!this.policeFileId) await this.giveUp(accountId, 'The bank wants a police report, and the caller has none that matches');
    }
    if (result.reason === 'DUPLICATE_REQUEST') await this.giveUp(accountId, 'The bank takes no second request for this account in this case');
    if (result.reason === 'OVER_LIMIT' && rule?.maxPerRequest === null) await this.giveUp(accountId, 'The amount is above a limit that the documents do not state');
  }

  private async recordAccepted(accountId: string, basis: string, evidence: string[], freezeId: string): Promise<void> {
    const freeze = await this.saveFreeze(accountId, basis, evidence, freezeId);
    await this.work.step({
      actor: 'CITY', title: `${bankName(freeze.bank)} froze the money`, evidence: [freezeId], documents: [basis],
      result: `${freeze.amount} Tk in ${accountId}, ${freeze.kind.toLowerCase()}${freeze.kind === 'TEMPORARY' ? '. It must be confirmed before it ends' : ''}`,
    });
  }

  /** Believes the city's record of the freeze over the document that allowed it. */
  private async saveFreeze(accountId: string, basis: string, evidence: string[], freezeId: string): Promise<SavedFreeze> {
    const { tools, context, runId, target } = this.work;
    const record = await tools.city.readFreeze(context.run.cityRunId, freezeId);
    const bank = (await tools.city.readAccount(context.run.cityRunId, accountId)).bank;
    const card = await tools.rules.forBank(bank, runId, context.clock.now());
    const minutes = card.freezeRules.find((rule) => rule.basis === basis && rule.kind === 'TEMPORARY')?.lastsMinutes ?? DEFAULT_TEMPORARY_MINUTES;
    const freeze: SavedFreeze = {
      freezeId, accountId, bank, amount: record.amount, kind: record.kind, status: record.status === 'UNDER_REVIEW' ? 'UNDER_REVIEW' : 'ACTIVE', basis,
      trace: evidence.filter((id) => id.startsWith('TX-')),
      expiresAt: record.kind === 'TEMPORARY' ? new Date(context.clock.now().getTime() + minutes * 60_000) : null,
    };
    await tools.freezes.save(runId, target.id, freeze);
    return freeze;
  }

  /** Confirms as soon as the proof is there, and renews while we wait for it. */
  private async makePermanent(freeze: SavedFreeze): Promise<void> {
    const { tools, context, runId } = this.work;
    const card = await tools.rules.forBank(freeze.bank, runId, context.clock.now());
    const rule = card.freezeRules.find((r) => r.basis === freeze.basis && r.kind === 'TEMPORARY');
    const needsReport = rule?.confirmPoliceReportAbove != null && freeze.amount > rule.confirmPoliceReportAbove;
    if (needsReport) this.startPoliceReport();
    if (!needsReport || this.policeFileId) return this.confirm(freeze, freeze.basis);

    const lasts = rule?.lastsMinutes ?? DEFAULT_TEMPORARY_MINUTES;
    const minutesToRenewal = (freeze.expiresAt ? context.clock.minutesUntil(freeze.expiresAt) : lasts) - lasts * (1 - RENEW_AFTER_SHARE);
    if (minutesToRenewal <= 0 && context.clock.minutesLeft() > MINUTES_TO_RENEW_AND_CONFIRM) return this.renew(freeze);
    await context.news.wait(context.clock.realMs(Math.max(1, Math.min(5, minutesToRenewal))));
  }

  private async renew(freeze: SavedFreeze): Promise<void> {
    const count = (await this.work.tools.actions.history(this.work.target.id, `renew ${freeze.freezeId} `)).filter((a) => a.result).length;
    const evidence = [...freeze.trace, freeze.accountId, ...((await this.statementNow()) ?? [])];
    const result = await this.work.act<FreezeResult>(`renew ${freeze.freezeId} #${count + 1}`, {
      type: 'REQUEST_FREEZE', account_id: freeze.accountId, amount: freeze.amount, basis: freeze.basis, evidence,
    });
    if (isAccepted(result)) {
      await this.saveFreeze(freeze.accountId, freeze.basis, evidence, result.freeze_id);
      // The same money must not count twice when the bank gives the renewed freeze a new id.
      if (result.freeze_id !== freeze.freezeId) await this.work.tools.freezes.setStatus(this.work.runId, [freeze.freezeId], 'LAPSED');
    }
    await this.work.step({
      actor: 'CITY', title: `${bankName(freeze.bank)} ${isAccepted(result) ? 'extended the temporary freeze' : 'did not extend the freeze'}`,
      result: `${freeze.amount} Tk in ${freeze.accountId}${result.reason ? `: ${result.reason}` : ''}`, documents: [freeze.basis],
      reason: 'The police report has not arrived yet', failed: !isAccepted(result),
    });
  }

  /** A bank changed its rule. Our freeze stays only if it also meets the new one. */
  private async confirmUnderNewRule(freeze: SavedFreeze): Promise<void> {
    const card = await this.work.tools.rules.forBank(freeze.bank, this.work.runId, this.work.context.clock.now());
    const plan = planFreeze(card.freezeRules, freeze.amount, await this.proofNow(), this.work.context.clock.timeOfDay());
    if (plan.missing.includes('CALLER_STATEMENT')) await this.statement;
    if (plan.missing.includes('POLICE_REPORT')) {
      this.startPoliceReport();
      await this.policeReport;
    }
    await this.confirm(freeze, plan.rule.basis);
  }

  private async confirm(freeze: SavedFreeze, basis: string): Promise<void> {
    const { tools, runId } = this.work;
    const earlier = (await tools.actions.history(this.work.target.id, `confirm ${freeze.freezeId} `)).filter((action) => action.result);
    const alreadyConfirmed = earlier.some(({ body, result }) => body.type === 'CONFIRM_FREEZE' && body.basis === basis && (result as FreezeResult).status === 'ACCEPTED');
    if (alreadyConfirmed) return tools.freezes.confirm(runId, freeze.freezeId, basis);
    const tries = earlier.length;
    if (tries >= 3) throw new Error(`${bankName(freeze.bank)} did not confirm ${freeze.freezeId} after ${tries} tries`);
    const evidence = [...freeze.trace, freeze.accountId, ...((await this.statementNow()) ?? []), ...(this.policeFileId ? [this.policeFileId] : [])];
    const result = await this.work.act<FreezeResult>(`confirm ${freeze.freezeId} #${tries + 1}`, { type: 'CONFIRM_FREEZE', freeze_id: freeze.freezeId, basis, evidence });
    if (result.status === 'ACCEPTED') await tools.freezes.confirm(runId, freeze.freezeId, basis);
    if (result.reason === 'FREEZE_ENDED') await tools.freezes.setStatus(runId, [freeze.freezeId], 'LAPSED');
    await this.work.step({
      actor: 'CITY', title: `${bankName(freeze.bank)} ${result.status === 'ACCEPTED' ? 'confirmed the freeze' : 'did not confirm the freeze'}`,
      result: `${freeze.amount} Tk in ${freeze.accountId}${result.reason ? `: ${result.reason}` : ', now permanent'}`,
      reason: freeze.status === 'UNDER_REVIEW' ? 'The bank changed its rule, so the freeze had to meet the new one' : undefined,
      evidence, documents: [basis], failed: result.status === 'REJECTED',
    });
  }

  private startPoliceReport(): void {
    this.policeReport ??= this.fetchPoliceReport().catch((error: Error) =>
      this.work.step({ actor: 'AI', title: 'Could not read the police report', result: error.message, failed: true }));
  }

  private async fetchPoliceReport(): Promise<void> {
    const attached = this.work.message.attachments.map((file) => ({ ...file, url: '' }));
    const answer = await this.work.ask('POLICE_REPORT', 'The bank needs it for this amount');
    for (const file of [...(answer?.attachments ?? []), ...attached]) {
      const report = await readPoliceReport(this.work, file);
      const mismatch = whyReportDoesNotMatch(report, this.payments);
      await this.work.step({
        actor: 'AI', title: mismatch ? 'The file can not be used as a police report' : 'The police report matches the bank records',
        result: report.summary, reason: mismatch ?? 'Code compared its amount and transaction with the records', evidence: [file.id], failed: mismatch !== null,
      });
      if (!mismatch) {
        this.policeFileId = file.id;
        break;
      }
    }
    this.work.context.news.notify();
  }

  private async proofNow(): Promise<Set<Proof>> {
    const proof = new Set<Proof>(['TRACE', 'ACCOUNT_CHECK']);
    if (await this.statementNow()) proof.add('CALLER_STATEMENT');
    if (this.policeFileId) proof.add('POLICE_REPORT');
    return proof;
  }

  /** The caller's statement if it has arrived. Never waits. */
  private async statementNow(): Promise<[string] | null> {
    const id = await Promise.race([this.statement, Promise.resolve(null)]);
    return id ? [id] : null;
  }

  private async giveUp(accountId: string, reason: string): Promise<void> {
    this.givenUp.set(accountId, reason);
    await this.work.step({ actor: 'CODE', title: 'Could not freeze', result: accountId, reason, failed: true });
  }
}

const NEXT_MOVE: Record<Refusal, string> = {
  BASIS_INVALID: 'Read the rules again and use the document in force',
  EVIDENCE_MISSING: 'Ask again with all the evidence we have',
  POLICE_REPORT_REQUIRED: 'Wait for the police report',
  OVER_LIMIT: 'Follow the limit, or get approval',
  WRONG_CHANNEL: 'Ask again through the other desk',
  DUPLICATE_REQUEST: 'Do not ask again',
  INSUFFICIENT_BALANCE: 'The money moved. Follow it again',
  FREEZE_ENDED: 'The freeze is over. Ask for a new one',
};

function needsPoliceReport(rule: FreezeRule, amount: number): boolean {
  return [rule.policeReportAbove, rule.confirmPoliceReportAbove].some((limit) => limit !== null && amount > limit) || rule.proof.includes('POLICE_REPORT');
}

function isAccepted(result: unknown): result is FreezeResult & { freeze_id: string } {
  const answer = result as FreezeResult | null;
  return answer?.status === 'ACCEPTED' && typeof answer.freeze_id === 'string';
}

function lastChannel(body: object): 'NIGHT' | undefined {
  return (body as { channel?: 'NIGHT' }).channel;
}

function opposite(channel: 'NIGHT' | undefined): 'NIGHT' | undefined {
  return channel ? undefined : 'NIGHT';
}
