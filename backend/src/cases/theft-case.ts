import type { Transfer } from '../city/records.ts';
import { RunOverError } from '../actions/action-runner.ts';
import { FreezeKeeper, type FreezeTarget } from '../freezing/freeze-keeper.ts';
import { BankRecords, type AccountRecord } from '../investigation/bank-records.ts';
import { findDoubts } from '../investigation/doubts.ts';
import { collectFacts, type Fact } from '../investigation/facts.ts';
import { isChangeOfMind, judgeTheft, mayRelease, maySeize, type Judgement } from '../investigation/judge-theft.ts';
import { followMoney, type MoneyTrail } from '../investigation/money-trail.ts';
import type { Advice } from '../investigation/officer-advice.ts';
import { readMessage } from '../investigation/read-message.ts';
import { describeSituation } from '../investigation/situation.ts';
import type { SavedJudgement } from '../store/case-store.ts';
import type { SavedFreeze } from '../store/freeze-store.ts';
import { closeInTime, LAST_CHANCE_MINUTES } from './close-in-time.ts';
import { closeCase } from './closing.ts';
import type { CaseWork } from './case-work.ts';
import { shortReply } from './short-replies.ts';

/** We look again this often, in case a watch misses something or a bank can't be watched. */
const LOOK_AGAIN_MINUTES = 3;
/** Frozen money is guarded until shortly before the end, because a bank can change its rule at any time. */
const CLOSE_BEFORE_END_MINUTES = 5;
/** The city watches an account for 5 to 30 minutes at a time, and refuses anything else. */
const WATCH_MINUTES = { shortest: 5, longest: 30 };
/** Confirming a freeze takes 3 minutes. With less time left, a bank's new rule can't be met any more. */
const MINUTES_TO_CONFIRM = 3;

/** Handles one reported theft, from the first look until the case is closed. */
export class TheftCase {
  private readonly work: CaseWork;
  private readonly statement: Promise<{ id: string; text: string } | null>;
  private heardCustomer = false;
  private statementText: string | null = null;
  private judgement: SavedJudgement | null = null;
  private trail: MoneyTrail | null = null;
  private facts: Fact[] = [];
  private lastLook = { at: 0, transfersSeen: 0 };
  /** City time until which each account is watched. */
  private readonly watchedUntil = new Map<string, number>();
  private payments: Transfer[] = [];
  private keeper: FreezeKeeper | null = null;
  private closing: Promise<void> | null = null;

  constructor(work: CaseWork) {
    this.work = work;
    this.statement = this.askWhatHappened();
  }

  run(): Promise<void> {
    const working = this.investigate();
    return closeInTime(this.work.context.clock, working, () => this.closeNow(working));
  }

  private async investigate(): Promise<void> {
    this.payments = await this.findPayments();
    if (this.payments.length === 0) return this.closeWithoutPayment();
    this.keeper = new FreezeKeeper(this.work, this.payments, this.statement.then((answer) => answer?.id ?? null));
    this.judgement = await this.work.tools.cases.savedJudgement(this.work.target.id);
    return this.workUntilDone(this.payments, this.keeper);
  }

  /** The alarm went off. After a late restart we may still be on our first look, so that gets half of the time left. */
  private async closeNow(working: Promise<void>): Promise<void> {
    const { clock } = this.work.context;
    if (!this.trail || !this.judgement) {
      const half = new Promise<void>((resolve) => setTimeout(resolve, clock.realMs(clock.minutesLeft() / 2)).unref());
      await Promise.race([working.catch(() => undefined), half]);
    }
    return this.keeper && this.trail && this.judgement ? this.close(this.payments, this.keeper) : this.closeUndecided();
  }

  private async workUntilDone(payments: Transfer[], keeper: FreezeKeeper): Promise<void> {
    while (!this.closing) {
      if (this.trail && this.judgement && this.isLastChance()) return this.close(payments, keeper);
      await keeper.recover();
      await this.look(payments);
      if (this.closing) return;
      const verdict = this.judgement!.verdict;
      if (verdict === 'NOT_THEFT' && this.judgement!.heardCustomer) {
        await keeper.releaseAll('The records and the answers show that this was not a theft');
        return this.close(payments, keeper);
      }
      if (verdict !== 'NOT_THEFT') await keeper.pursue(await this.targets());
      await this.releaseHonest(keeper);
      await this.tellCallersMoneyIsHeld();
      if (await this.isFinished(keeper)) {
        await this.close(payments, keeper);
        return this.guardAfterClosing(keeper);
      }
      const untilClosing = this.work.context.clock.minutesLeft() - CLOSE_BEFORE_END_MINUTES;
      const minutes = untilClosing > 0 ? Math.min(LOOK_AGAIN_MINUTES, untilClosing) : 1;
      await this.work.context.news.wait(this.work.context.clock.realMs(minutes));
      if (this.work.context.clock.minutesLeft() <= 0) throw new RunOverError('RUN_FINISHED');
    }
  }

  /** A bank can still change its rule after we closed. The city then lets us confirm the freeze again, and without that it doesn't count. */
  private async guardAfterClosing(keeper: FreezeKeeper): Promise<void> {
    const { tools, context: { clock, news }, runId, message, target } = this.work;
    await tools.cases.finishMessage(runId, message.id, 'DONE');
    while (clock.minutesLeft() > MINUTES_TO_CONFIRM) {
      const freezes = (await tools.freezes.ofCase(target.id)).filter(isHolding);
      if (freezes.length === 0) return;
      if (freezes.some((freeze) => freeze.status === 'UNDER_REVIEW')) await keeper.pursue([]);
      await news.wait(clock.realMs(Math.min(1, clock.minutesLeft() - MINUTES_TO_CONFIRM)));
    }
  }

  private async askWhatHappened(): Promise<{ id: string; text: string } | null> {
    const answer = await this.work.ask('HOW_IT_HAPPENED', 'Some banks need the caller\'s statement, and it can show that this was no theft').catch(() => null);
    this.heardCustomer = true;
    this.statementText = answer?.text ?? null;
    this.work.context.news.notify();
    return answer?.evidence_id ? { id: answer.evidence_id, text: answer.text ?? '' } : null;
  }

  /** The payments the message names. If it names none, asks the caller until we find them. */
  private async findPayments(): Promise<Transfer[]> {
    const { tools, context, reading, message } = this.work;
    const records = new BankRecords(tools.city, context.run.cityRunId);
    let refs = reading.reportedPayments;
    if (refs.length === 0) {
      const answers: string[] = [];
      for (const info of ['TRANSACTION_ID', 'AMOUNT_AND_TIME', 'PAYMENT_PROOF'] as const) {
        const answer = await this.work.ask(info, 'The message does not say which payment was stolen');
        if (!answer) continue;
        refs = await this.paymentsTheyMayReport((answer.text ?? '').match(/TX-\d+/g) ?? [], records);
        if (refs.length === 0) {
          answers.push(`${info}: ${answer.text}`);
          const files = await Promise.all((answer.attachments ?? []).map(async (file) => ({
            id: file.id, pdfBase64: (await tools.city.readFile(context.run.cityRunId, file.id)).toString('base64'),
          })));
          const again = await readMessage(tools.ai, this.work.runId, { ...message, text: `${message.text}\n\nLater answers:\n${answers.join('\n')}` }, records, [], files);
          refs = await this.paymentsTheyMayReport(again.reportedPayments, records);
        }
        if (refs.length > 0) break;
      }
      await tools.cases.savePayments(this.work.target.id, refs);
    }
    return (await Promise.all(refs.map((ref) => records.transfer(ref)))).filter((transfer) => transfer !== null);
  }

  /** Callers mistype ids. An id counts only if that payment exists and left an account the report is about. */
  private async paymentsTheyMayReport(refs: string[], records: BankRecords): Promise<string[]> {
    const { message, reading } = this.work;
    const found = await Promise.all([...new Set(refs)].map((ref) => records.transfer(ref)));
    return found.filter((transfer) => transfer !== null)
      .filter((transfer) => reading.forSomeoneElse || message.customer.accounts.includes(transfer.from_account)).map((transfer) => transfer.ref);
  }

  /** Follows the money again when something may have changed, and judges when there is something new to judge. */
  private async look(payments: Transfer[]): Promise<void> {
    const { clock } = this.work.context;
    const accounts = this.trail?.holders.map((holder) => holder.accountId) ?? [];
    const seen = accounts.length ? await this.work.tools.cases.transfersSeen(this.work.runId, accounts) : 0;
    const isFresh = clock.now().getTime() - this.lastLook.at < LOOK_AGAIN_MINUTES * 60_000;
    if (!this.trail || !isFresh || seen !== this.lastLook.transfersSeen) {
      await this.followAgain(payments);
      this.lastLook = { at: clock.now().getTime(), transfersSeen: seen };
    }
    const judged = new Set(this.judgement?.accounts.map((account) => account.accountId));
    const hasNewAccount = this.trail!.holders.some((holder) => !judged.has(holder.accountId));
    const hasNewAnswer = this.heardCustomer && !this.judgement?.heardCustomer;
    if (!this.judgement || hasNewAccount || hasNewAnswer) await this.judge();
  }

  private async followAgain(payments: Transfer[]): Promise<void> {
    const { tools, context, target } = this.work;
    const records = new BankRecords(tools.city, context.run.cityRunId);
    const before = this.trail?.movements.map((movement) => movement.ref).join();
    const frozen = new Map<string, number>();
    for (const freeze of await tools.freezes.ofCase(target.id)) {
      if (isHolding(freeze)) frozen.set(freeze.accountId, (frozen.get(freeze.accountId) ?? 0) + freeze.amount);
    }
    const trail = await followMoney(payments, records, frozen);
    const senders = new Map<string, AccountRecord>();
    for (const id of new Set(payments.map((payment) => payment.from_account))) {
      const record = await records.account(id);
      if (record) senders.set(id, record);
    }
    this.trail = trail;
    this.facts = collectFacts(trail, senders, context.clock.now(), await this.background(trail));
    await tools.cases.saveInvestigation(target.id, trail, this.facts);
    for (const holder of trail.holders) this.watch(holder.accountId);
    if (before === trail.movements.map((movement) => movement.ref).join()) return;
    await this.work.step({
      actor: 'CODE', title: before ? 'The money moved. Followed it again' : 'Followed the money',
      result: trail.movements.map((m) => `${m.amount} Tk ${m.from} to ${m.to}`).join('; '),
      reason: `${trail.cashedOut} Tk is already cash. ${trail.holders.reduce((sum, h) => sum + h.stillThere, 0)} Tk is still in accounts`,
      evidence: [...trail.movements.map((movement) => movement.ref), ...trail.holders.map((holder) => holder.accountId)],
    });
  }

  /** What each bank calls usual, and whether other victims' money reached the same accounts. */
  private async background(trail: MoneyTrail): Promise<Omit<Fact, 'id'>[]> {
    const { tools, context, runId, target } = this.work;
    const facts: Omit<Fact, 'id'>[] = [];
    for (const { accountId, record: { account } } of trail.holders) {
      const card = await tools.rules.forBank(account.bank, runId, context.clock.now());
      const usual = card.usualActivity.find((row) => row.accountType.toUpperCase() === account.type);
      if (usual?.monthlyIn) {
        facts.push({ about: accountId, text: `${card.usualActivityBasis}: a ${account.type} account at ${account.bank} usually gets up to ${usual.monthlyIn} Tk in a month, and its largest payment is usually up to ${usual.largestPayment} Tk. This is a guide, not proof` });
      }
    }
    const shared = await tools.cases.casesSharingAccounts(runId, target.id, trail.holders.map((holder) => holder.accountId));
    for (const { caseId, accountId } of shared) facts.push({ about: accountId, text: `Money from another reported theft (case ${caseId}) also reached this account tonight` });
    if (shared.length > 0) await this.linkCases([...new Set(shared.map((other) => other.caseId))], shared.map((other) => other.accountId));
    return facts;
  }

  private async linkCases(others: number[], accounts: string[]): Promise<void> {
    const isNew = !this.facts.some((fact) => fact.text.startsWith('Money from another reported theft'));
    await this.work.tools.cases.linkCases(this.work.target.id, others);
    if (isNew) {
      await this.work.step({
        actor: 'CODE', title: `Linked with case ${others.join(', ')}`, result: 'Money from different victims reached the same account', evidence: [...new Set(accounts)],
      });
    }
  }

  private watch(accountId: string): void {
    const { clock } = this.work.context;
    const now = clock.now().getTime();
    const isWatchedUntilNextLook = (this.watchedUntil.get(accountId) ?? 0) - now > LOOK_AGAIN_MINUTES * 60_000;
    if (isWatchedUntilNextLook || clock.minutesLeft() < WATCH_MINUTES.shortest) return;
    const minutes = Math.min(WATCH_MINUTES.longest, Math.ceil(clock.minutesLeft()));
    this.watchedUntil.set(accountId, now + minutes * 60_000);
    // If a bank refuses, looking again every few minutes covers it.
    void this.work.act(`watch ${accountId} from ${clock.timeOfDay()}`, { type: 'WATCH_ACCOUNT', account_id: accountId, minutes }).catch(() => undefined);
  }

  private async judge(): Promise<void> {
    const { tools, message, reading, runId, target } = this.work;
    const heardCustomer = this.heardCustomer;
    const statement = heardCustomer ? this.statementText ?? 'The customer gave no answer' : null;
    const before = this.judgement;
    const advice = await this.adviceFromOfficers();
    const ask = (earlierViews: Judgement[] = []) => judgeTheft(tools.ai, runId, message, reading, this.trail!, this.facts, statement, advice, earlierViews);
    let answer = await ask();
    if (before && isChangeOfMind(before, answer)) {
      await this.work.step({
        actor: 'CODE', title: 'The AI changed its mind, so we asked again', reason: 'Money may already be frozen, and a release can not be taken back',
        result: `Before: ${before.verdict}. Now: ${answer.verdict}. ${answer.reason}`,
      });
      answer = await ask([before, answer]);
    }
    const { usedAdvice, ...judgement } = answer;
    await this.work.recordAdvice(advice, usedAdvice);
    this.judgement = { ...judgement, heardCustomer };
    await tools.cases.saveJudgement(target.id, this.judgement);
    await this.work.step({
      actor: 'AI', title: `${before ? 'Judged again' : 'Decision'}: ${judgement.verdict}`, reason: judgement.reason,
      evidence: this.facts.filter((fact) => judgement.facts.includes(fact.id)).map((fact) => `${fact.id} ${fact.about}: ${fact.text}`),
      result: judgement.accounts.map((a) => `${a.accountId}: ${a.role} (${a.confidence}% sure)`).join('; ')
        + (judgement.unsureAbout.length ? `. Unsure: ${judgement.unsureAbout.join('; ')}` : ''),
    });
  }

  /** Corrections that officers wrote about similar cases. The first account the money reached decides what is similar. */
  private async adviceFromOfficers(): Promise<Advice[]> {
    const receiver = this.trail!.holders[0];
    if (!receiver) return [];
    const situation = describeSituation('REPORT_THEFT', receiver.record, receiver.arrivals.map((arrival) => arrival.ref), receiver.departures.length > 0);
    return this.work.tools.corrections.adviceFor(this.work.target.id, situation);
  }

  /** Stolen money that is still in an account we are sure about, and that we have not frozen yet. */
  private async targets(): Promise<FreezeTarget[]> {
    const all = await this.work.tools.freezes.ofCase(this.work.target.id);
    const freezes = all.filter(isHolding);
    const released = new Set(all.filter((f) => f.status === 'RELEASED').map((f) => f.accountId));
    // The account may have been read while a freeze of ours was still active, so ended ones count as ours too.
    const ours = new Set(all.map((freeze) => freeze.freezeId));
    return this.trail!.holders.flatMap((holder) => {
      if (!maySeize(this.judgement!, holder.accountId) || released.has(holder.accountId)) return [];
      const covered = freezes.filter((freeze) => freeze.accountId === holder.accountId).reduce((sum, freeze) => sum + freeze.amount, 0);
      const amount = Math.min(holder.stillThere, unfrozenBalance(holder.record, ours)) - covered;
      return amount > 0 ? [{ holder, amount }] : [];
    });
  }

  /** If a later look shows that an account is honest, its money is freed at once. */
  private async releaseHonest(keeper: FreezeKeeper): Promise<void> {
    const honest = this.judgement!.accounts.map((account) => account.accountId).filter((id) => mayRelease(this.judgement!, id));
    if (honest.length > 0) await keeper.releaseAll('A later check shows that this account belongs to an honest person', honest);
  }

  private async tellCallersMoneyIsHeld(): Promise<void> {
    const { tools, runId, target, message, context, reading } = this.work;
    const holds = (await tools.freezes.ofCase(target.id)).some((freeze) => freeze.status === 'ACTIVE');
    if (!holds || (await tools.cases.hasReply(runId, message.id))) return;
    const text = shortReply('moneyHeld', reading.language);
    await tools.cases.saveReply(runId, message.id, text);
    await tools.city.reply(context.run.cityRunId, message.id, text);
    await this.work.step({ actor: 'CODE', title: 'Told the caller that money is held', result: text });
  }

  private isLastChance(): boolean {
    return this.work.context.clock.minutesLeft() <= LAST_CHANCE_MINUTES;
  }

  private async isFinished(keeper: FreezeKeeper): Promise<boolean> {
    const minutesLeft = this.work.context.clock.minutesLeft();
    if (this.isLastChance()) return true;
    if (!this.judgement!.heardCustomer || keeper.isBusy()) return false;
    const freezes = (await this.work.tools.freezes.ofCase(this.work.target.id)).filter(isHolding);
    if (freezes.length === 0) return true;
    return minutesLeft <= CLOSE_BEFORE_END_MINUTES && freezes.every((f) => f.kind === 'PERMANENT' && f.status === 'ACTIVE');
  }

  /** The alarm and the normal work can both get here. The case is closed once. */
  private close(payments: Transfer[], keeper: FreezeKeeper): Promise<void> {
    return this.closing ??= this.writeAndClose(payments, keeper);
  }

  private async writeAndClose(payments: Transfer[], keeper: FreezeKeeper): Promise<void> {
    const { tools, message, target } = this.work;
    const judgement = this.judgement!;
    const stolen = payments.reduce((sum, payment) => sum + payment.amount, 0);
    const freezes = await tools.freezes.ofCase(target.id);
    const kept = freezes.filter((freeze) => freeze.status === 'ACTIVE' && freeze.kind === 'PERMANENT');
    const frozen = kept.reduce((sum, freeze) => sum + freeze.amount, 0);
    const owners = new Set(payments.map((payment) => payment.from_account));
    const readers = await tools.cases.messagesOf(target.id);
    const outcome = judgement.verdict !== 'THEFT' && frozen === 0 ? 'REJECTED' : frozen >= stolen ? 'RECOVERED' : frozen > 0 ? 'PARTIAL' : 'LOST';
    await closeCase(this.work, {
      outcome, reason: judgement.reason, unsureAbout: findDoubts(judgement, this.trail!.holders, this.statementText),
      whatHappened: [
        `Reported payments: ${payments.map((p) => `${p.ref} of ${p.amount} Tk from ${p.from_account} to ${p.to_account}`).join('; ')}. Total ${stolen} Tk`,
        ...(outcome === 'REJECTED' ? ['No money was frozen'] : [
          `Permanently frozen: ${frozen} Tk of ${stolen} Tk${kept.length ? ` (${kept.map((f) => `${f.amount} Tk in ${f.accountId} under ${f.basis}`).join('; ')})` : ''}`,
          `Not saved: ${Math.max(0, stolen - frozen)} Tk. Already taken as cash: ${this.trail!.cashedOut} Tk`,
        ]),
        ...freezes.filter((f) => !kept.includes(f)).map((f) => `Freeze of ${f.amount} Tk in ${f.accountId} is not permanent: ${f.status.toLowerCase()}`),
        ...keeper.failures().map(([account, reason]) => `Could not freeze in ${account}: ${reason}`),
      ],
      evidence: [...payments.map((p) => p.ref), ...this.trail!.holders.map((h) => h.accountId)],
      ownAccounts: message.customer.accounts,
      mayShareDetails: readers.every((reader) => [...owners].every((owner) => reader.customer.accounts.includes(owner))),
    });
  }

  /** No AI answered in time. We say so, and leave the decision to a person. */
  private async closeUndecided(): Promise<void> {
    const kept = (await this.work.tools.freezes.ofCase(this.work.target.id)).filter((freeze) => freeze.status === 'ACTIVE' && freeze.kind === 'PERMANENT');
    await closeCase(this.work, {
      outcome: kept.length > 0 ? 'PARTIAL' : 'REJECTED', reason: 'The night ended before we could decide. A bank officer must look at this report',
      whatHappened: kept.length > 0 ? kept.map((freeze) => `Permanently frozen: ${freeze.amount} Tk in ${freeze.accountId}`) : ['No money was frozen'],
      unsureAbout: ['Whether this was a theft'], evidence: this.payments.map((payment) => payment.ref),
      ownAccounts: this.work.message.customer.accounts, mayShareDetails: !this.work.reading.forSomeoneElse,
    });
  }

  private async closeWithoutPayment(): Promise<void> {
    await this.statement;
    await closeCase(this.work, {
      outcome: 'REJECTED', reason: 'We asked the caller, but no payment in the bank records matches the report',
      whatHappened: ['We could not find the reported payment, so no account was touched'],
      unsureAbout: ['Which payment the caller means'], evidence: [], ownAccounts: this.work.message.customer.accounts,
      mayShareDetails: !this.work.reading.forSomeoneElse,
    });
  }
}

function isHolding(freeze: SavedFreeze): boolean {
  return freeze.status === 'ACTIVE' || freeze.status === 'UNDER_REVIEW';
}

/** The balance that no one else's freeze already holds. */
function unfrozenBalance({ account }: AccountRecord, ours: Set<string>): number {
  if (account.view !== 'FULL') return Infinity;
  const others = account.freezes.filter((f) => !ours.has(f.freeze_id) && ['STARTING', 'ACTIVE', 'UNDER_REVIEW'].includes(f.status));
  return account.balance - others.reduce((sum, freeze) => sum + freeze.amount, 0);
}
