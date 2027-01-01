/** The shapes that the portal API sends. The front end imports these types, so both sides always agree. */

export type OfficerStatus = 'PENDING' | 'ACTIVE' | 'REJECTED';
export type BankStatus = 'NOT_SUBSCRIBED' | 'PENDING' | 'ACTIVE' | 'SUSPENDED';

export interface Officer {
  id: number;
  name: string;
  email: string;
  bank: string;
  status: OfficerStatus;
}

/** The signed-in person. `access` says what they may open right now. */
export interface Person extends Officer {
  role: 'ADMIN' | 'OFFICER';
  access: 'OPEN' | 'PENDING' | 'REJECTED' | 'SUSPENDED';
}

export interface PortalLogEntry {
  actor: string;
  action: string;
  target: string;
  at: string;
}

export interface RunView {
  id: number;
  name: string;
  status: 'JOINING' | 'RUNNING' | 'ENDED';
  /** The city's clock now. It stops when the run ends. */
  cityTime: string | null;
  endsAt: string | null;
  secondsPerMinute: number | null;
}

export interface Money {
  /** Reported as stolen. It is always frozen + cash + open. */
  stolen: number;
  frozen: number;
  cash: number;
  open: number;
}

export interface Attention {
  kind: 'URGENT' | 'UNSURE' | 'NEEDS_PERSON';
  why: string;
  check: string;
}

export interface CaseRow {
  id: number;
  cityCaseId: string | null;
  run: string;
  runId: number;
  kind: 'REPORT_THEFT' | 'RELEASE_FREEZE';
  headline: string;
  status: 'OPEN' | 'CLOSED';
  outcome: string | null;
  money: Money;
  /** Money frozen at the viewer's own bank. */
  frozenHere: number;
  attention: Attention[];
  banks: string[];
  ownAccounts: string[];
  costUsd: number;
  lastChange: string | null;
}

export type Role = 'HOLDS_STOLEN_MONEY' | 'HONEST' | 'UNSURE' | 'VICTIM' | 'CASH' | 'NOT_JUDGED';

/** One stop on the money map. `id` is masked for another bank's account, so `key` connects the movements. */
export interface MapStop {
  key: string;
  id: string;
  bank: string;
  isOwn: boolean;
  role: Role;
  confidence: number | null;
  reason: string | null;
  facts: string[];
  received: number;
  stillThere: number;
  frozen: number;
}

export interface MapMove { ref: string; from: string; to: string; at: string; amount: number }

export interface FreezeView {
  id: string;
  caseId: number;
  run: string;
  account: string;
  bank: string;
  amount: number;
  kind: 'TEMPORARY' | 'PERMANENT';
  status: 'ACTIVE' | 'UNDER_REVIEW' | 'LAPSED' | 'RELEASED';
  document: string;
  expiresAt: string | null;
}

export interface StepView {
  id: number;
  messageId: string;
  at: string | null;
  actor: 'AI' | 'CODE' | 'CITY';
  title: string;
  result: string;
  reason: string | null;
  evidence: string[];
  documents: string[];
  failed: boolean;
}

export interface MessageView { id: string; at: string; bank: string; customer: string; text: string; files: string[]; reply: string | null; finalReply: string | null }

export interface CaseView extends CaseRow {
  /** What the AI understood. Only for the bank the customer wrote through. */
  summary: string | null;
  verdict: 'THEFT' | 'NOT_THEFT' | 'RELEASE' | 'KEEP' | 'UNSURE' | null;
  reason: string | null;
  unsure: string[];
  facts: { id: string; about: string; text: string }[];
  /** Facts about accounts at other banks, which we don't show. */
  hiddenFacts: number;
  stops: MapStop[];
  moves: MapMove[];
  freezes: FreezeView[];
  steps: StepView[];
  messages: MessageView[];
  /** Banks that other messages in this case came through. */
  otherMessageBanks: string[];
  reportToBank: string | null;
  linked: { id: number | null; text: string }[];
  corrections: CorrectionView[];
  golden: { theftAt: string | null; reportedAt: string | null; firstFreezeAt: string | null; cashAt: string | null };
}

/** `writtenBy` is shown only to the officer's own bank and the admin. */
export interface CorrectionView { id: number; bank: string; writtenBy: string | null; was: string; shouldBe: string; why: string; at: string }

export interface NoticeView { id: number; text: string; writtenBy: string | null; at: string; removedAt: string | null; replaces: number | null }
export interface DocumentView { id: string; issuer: string; title: string; issued: string; effective: string; state: 'IN_FORCE' | 'NOT_YET' | 'REPLACED' | 'WITHDRAWN'; note: string | null }
export interface QuestionView { id: string; run: string; at: string; bank: string; customer: string; text: string; request: string; reply: string | null; sources: string[]; status: string; costUsd: number }

export interface BankRow { bank: string; status: BankStatus; officers: Officer[]; openCases: number; activeFreezes: number; connected: boolean }
export interface ActivityRow extends StepView { bank: string; caseId: number | null; run: string }
export interface Failure { at: string; run: string | null; caseId: number | null; kind: 'STEP' | 'MESSAGE' | 'AI'; what: string; why: string; next: string }
export interface CostView {
  total: number;
  calls: number;
  cases: { id: number; run: string; headline: string; cost: number; calls: number }[];
  withoutCase: number;
  preparation: number;
  byTask: { name: string; cost: number; calls: number }[];
  byModel: { name: string; cost: number; calls: number }[];
}
export interface Overview { run: RunView | null; live: RunView[]; cases: number; openCases: number; urgent: number; money: Money; failures: number; costUsd: number; questions: number }

/** One way to freeze money at a bank, as our code applies it. Amounts are in Taka, and null means that the bank states no limit. */
export interface FreezeRuleView {
  kind: 'PERMANENT' | 'TEMPORARY'; basis: string; proof: string[]; quotes: string[];
  policeReportAbove: number | null; approvalAbove: number | null; maxPerRequest: number | null; oneRequestPerAccount: boolean;
  lastsMinutes: number | null; confirmPoliceReportAbove: number | null; nightChannel: { from: string; to: string } | null;
}
/** `card` is null while a bank's documents have not been read yet. */
export interface RulebookEntry { bank: string; card: { freezeRules: FreezeRuleView[]; releaseProof: string[]; releaseConditions: string[]; releaseBasis: string } | null }
