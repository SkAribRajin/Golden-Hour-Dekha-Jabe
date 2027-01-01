import { bankName } from '../banks.ts';
import { CASH } from '../city/records.ts';
import { findAttention } from './attention.ts';
import { iso, type CaseRecord, type StepRecord } from './case-records.ts';
import type { CaseRow, CaseView, FreezeView, MapStop, Money, Role, StepView } from './shapes.ts';
import { bankOfAccount, Visibility, type Viewer } from './visibility.ts';

const NOT_SHOWN = 'Shown only to the bank the customer wrote through';
/** Steps whose result quotes the customer, or is written to them. */
const CUSTOMER_WORDS = /^(Read the message|Caller's answer|Told the caller|Closed the case|Answered the customer|Refused to share|The police report|The file can not)/;

export function visibilityOf(record: CaseRecord, viewer: Viewer): Visibility {
  return new Visibility(viewer, record.messages.map((message) => ({ name: message.payload.customer.name, bank: message.bank })));
}

/** One line of the case list. */
export function toCaseRow(record: CaseRecord, viewer: Viewer, cityNow: Date | null): CaseRow {
  const see = visibilityOf(record, viewer);
  const holding = record.freezes.filter(isHolding);
  const roles = record.judgement?.accounts ?? [];
  const exposed = (record.trail?.holders ?? []).flatMap((holder) => {
    const holds = roles.some((account) => account.accountId === holder.accountId && account.role === 'HOLDS_STOLEN_MONEY');
    const amount = holder.stillThere - sum(holding.filter((freeze) => freeze.account_id === holder.accountId));
    return holds && amount > 0 ? [{ account: see.account(holder.accountId), amount }] : [];
  });
  return {
    id: record.id, cityCaseId: record.cityCaseId, run: record.run, runId: record.runId, kind: record.kind, headline: headlineOf(record, see),
    status: record.status, outcome: record.outcome, money: moneyOf(record), banks: record.banks, costUsd: record.costUsd, lastChange: record.lastChange,
    frozenHere: sum(holding.filter((freeze) => see.isOwnBank(freeze.bank))),
    ownAccounts: [...accountsIn(record)].filter((id) => see.isOwnAccount(id)),
    attention: findAttention({
      isOpen: record.status === 'OPEN', cityNow, exposed, verdict: record.judgement?.verdict ?? null, unsure: record.unsure.map((text) => see.text(text)),
      freezes: record.freezes.map((freeze) => ({ account: see.account(freeze.account_id), amount: freeze.amount, kind: freeze.kind, status: freeze.status, expiresAt: freeze.expires_at })),
      unsureAccounts: roles.filter((account) => account.role === 'UNSURE').map((account) => see.account(account.accountId)),
      hasFailedMessage: record.messages.some((message) => message.status === 'FAILED'),
    }),
  };
}

/** The whole case page. Everything passes through Visibility before it leaves the server. */
export function toCaseView(record: CaseRecord, steps: StepRecord[], linked: CaseRecord[], viewer: Viewer, cityNow: Date | null): Omit<CaseView, 'corrections'> {
  const see = visibilityOf(record, viewer);
  const ownMessages = record.messages.filter((message) => see.isOwnBank(message.bank));
  const facts = record.facts.filter((fact) => see.isOwnAccount(fact.about));
  const { stops, moves } = mapOf(record, see);
  return {
    ...toCaseRow(record, viewer, cityNow), stops, moves,
    summary: see.isOwnBank(record.messages[0]?.bank ?? null) ? see.text(record.summary) : null,
    verdict: record.judgement?.verdict ?? null,
    reason: record.judgement ? see.text(record.judgement.reason) : null,
    unsure: record.unsure.map((text) => see.text(text)),
    facts: facts.map((fact) => ({ id: fact.id, about: fact.about, text: see.text(fact.text) })),
    hiddenFacts: record.facts.length - facts.length,
    freezes: record.freezes.map((freeze) => toFreezeView(freeze, record, see)),
    steps: steps.map((step) => toStepView(step, see)),
    messages: ownMessages.map(({ id, bank, payload, reply }) => ({
      id, bank, at: payload.at, customer: payload.customer.name, text: see.text(payload.text), reply: reply && see.text(reply),
      files: payload.attachments.map((file) => file.id), finalReply: record.messageToCaller && see.text(record.messageToCaller),
    })),
    otherMessageBanks: [...new Set(record.messages.filter((message) => !see.isOwnBank(message.bank)).map((message) => message.bank))],
    reportToBank: record.reportToBank && see.text(record.reportToBank),
    linked: linked.map((other) => (viewer.bank === null || other.banks.includes(viewer.bank)
      ? { id: other.id, text: headlineOf(other, visibilityOf(other, viewer)) }
      : { id: null, text: 'Linked with a case at another bank' })),
    golden: goldenLine(record, steps),
  };
}

export function toStepView(step: StepRecord, see: Visibility): StepView {
  const isHidden = CUSTOMER_WORDS.test(step.title) && !see.isOwnBank(step.messageBank);
  return {
    id: step.id, messageId: step.messageId, at: step.at, actor: step.actor, title: see.text(step.title), documents: step.documents, failed: step.failed,
    result: isHidden ? NOT_SHOWN : see.text(step.result), reason: step.reason && see.text(step.reason), evidence: see.evidence(step.evidence),
  };
}

export function toFreezeView(freeze: CaseRecord['freezes'][number], record: Pick<CaseRecord, 'id' | 'run'>, see: Visibility): FreezeView {
  return {
    id: freeze.freeze_id, caseId: record.id, run: record.run, account: see.account(freeze.account_id), bank: freeze.bank, amount: freeze.amount,
    kind: freeze.kind, status: freeze.status, document: freeze.basis, expiresAt: iso(freeze.expires_at),
  };
}

/** The four amounts always add up: what is neither frozen nor cash is still open. */
export function moneyOf(record: CaseRecord): Money {
  const stolen = (record.trail?.movements ?? []).filter((move) => record.payments.includes(move.ref)).reduce((total, move) => total + move.amount, 0);
  const frozen = Math.min(stolen, sum(record.freezes.filter(isHolding)));
  const cash = Math.min(record.trail?.cashedOut ?? 0, stolen - frozen);
  return { stolen, frozen, cash, open: stolen - frozen - cash };
}

function headlineOf(record: CaseRecord, see: Visibility): string {
  const first = record.messages[0];
  const who = first && see.isOwnBank(first.bank) ? first.payload.customer.name : `a customer of ${bankName(first?.bank ?? '')}`;
  if (record.kind === 'RELEASE_FREEZE') return `${capital(who)} asks to unfreeze money`;
  const { stolen } = moneyOf(record);
  return stolen > 0 ? `${stolen.toLocaleString('en-US')} Tk reported stolen by ${who}` : `${capital(who)} reports a theft`;
}

function mapOf(record: CaseRecord, see: Visibility): Pick<CaseView, 'stops' | 'moves'> {
  const moves = record.trail?.movements ?? [];
  const keys = new Map<string, string>();
  const keyOf = (id: string) => keys.get(id) ?? (keys.set(id, `a${keys.size + 1}`), keys.get(id)!);
  const shownMoves = moves.map((move) => ({ ref: move.ref, from: keyOf(move.from), to: keyOf(move.to), at: move.at, amount: move.amount }));
  const victims = new Set(moves.filter((move) => record.payments.includes(move.ref)).map((move) => move.from));
  const stops = [...keys].map(([id, key]): MapStop => {
    const judged = record.judgement?.accounts.find((account) => account.accountId === id);
    const holder = record.trail?.holders.find((other) => other.accountId === id);
    const isOwn = see.isOwnAccount(id);
    const role: Role = id === CASH ? 'CASH' : judged?.role ?? (victims.has(id) ? 'VICTIM' : 'NOT_JUDGED');
    return {
      key, role, isOwn, id: id === CASH ? 'Cash' : see.account(id), bank: bankOfAccount(id) ?? '', confidence: judged?.confidence ?? null,
      reason: judged && isOwn ? see.text(judged.reason) : null, facts: isOwn ? judged?.facts ?? [] : [],
      received: id === CASH ? record.trail!.cashedOut : holder?.received ?? 0, stillThere: holder?.stillThere ?? 0,
      frozen: sum(record.freezes.filter((freeze) => isHolding(freeze) && freeze.account_id === id)),
    };
  });
  return { stops, moves: shownMoves };
}

/** Were we faster than the thieves? All times are city times from the records. */
function goldenLine(record: CaseRecord, steps: StepRecord[]): CaseView['golden'] {
  const moves = record.trail?.movements ?? [];
  const earliest = (times: string[]) => times.sort((a, b) => Date.parse(a) - Date.parse(b))[0] ?? null;
  return {
    theftAt: earliest(moves.filter((move) => record.payments.includes(move.ref)).map((move) => move.at)),
    reportedAt: earliest(record.messages.map((message) => message.payload.at)),
    firstFreezeAt: steps.find((step) => step.title.endsWith('froze the money'))?.at ?? null,
    cashAt: earliest(moves.filter((move) => move.to === CASH).map((move) => move.at)),
  };
}

function accountsIn(record: CaseRecord): Set<string> {
  return new Set([...(record.trail?.movements ?? []).flatMap((move) => [move.from, move.to]), ...record.freezes.map((freeze) => freeze.account_id),
    ...record.messages.flatMap((message) => message.payload.customer.accounts)].filter((id) => bankOfAccount(id) !== null));
}

function isHolding(freeze: { status: string }): boolean {
  return freeze.status === 'ACTIVE' || freeze.status === 'UNDER_REVIEW';
}

function sum(items: { amount: number }[]): number {
  return items.reduce((total, item) => total + item.amount, 0);
}

function capital(text: string): string {
  return text[0]!.toUpperCase() + text.slice(1);
}
