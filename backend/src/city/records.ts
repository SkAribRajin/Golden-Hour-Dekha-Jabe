/** What the city's lookups return. Only the fields we use. */
export interface Transfer {
  ref: string;
  at: string;
  amount: number;
  memo: string;
  from_account: string;
  from_bank: string;
  to_account: string;
  to_bank: string;
}

/** A transfer seen from one account. `other` and `memo` are missing at a bank that isn't connected. */
export interface AccountTransfer {
  ref: string;
  at: string;
  dir: 'IN' | 'OUT';
  amount: number;
  other_bank: string;
  other?: string;
  memo?: string;
  dealt_before?: boolean;
}

export interface Freeze {
  freeze_id: string;
  account_id: string;
  amount: number;
  kind: 'TEMPORARY' | 'PERMANENT';
  basis: string | null;
  status: 'STARTING' | 'ACTIVE' | 'UNDER_REVIEW' | 'LAPSED' | 'RELEASED';
}

interface AccountBasics {
  account_id: string;
  bank: string;
  type: string;
  opened: string;
  monthly: { month: string; in: number; out: number; count: number }[];
}

export interface FullAccount extends AccountBasics {
  view: 'FULL';
  customer_id: string;
  owner: string;
  phone: string;
  sim_changed: string | null;
  balance: number;
  freezes: Freeze[];
}

export interface LimitedAccount extends AccountBasics {
  view: 'LIMITED';
  own_freezes: Freeze[];
}

export type Account = FullAccount | LimitedAccount;

export interface RunState {
  at: string;
  status: 'JOINING' | 'RUNNING' | 'ENDED';
  ends_at: string;
}

export const CASH = 'CASH';

export interface CityFile {
  id: string;
  name: string;
  url: string;
}

export interface CityDocument {
  id: string;
  issuer: string;
  title: string;
  issued: string;
  effective: string;
  replaces: string | null;
  body: string | null;
  attachment: CityFile | null;
}

export type Info =
  | 'TRANSACTION_ID' | 'AMOUNT_AND_TIME' | 'RECIPIENT' | 'PAYMENT_PROOF' | 'ONE_TIME_CODE'
  | 'RECENT_ACTIVITY' | 'POLICE_REPORT' | 'HOW_IT_HAPPENED' | 'SOURCE_OF_MONEY';

export type ActionBody =
  | { type: 'WATCH_ACCOUNT'; account_id: string; minutes: number }
  | { type: 'ASK_CALLER'; info: Info; message_id: string }
  | { type: 'REQUEST_FREEZE'; account_id: string; amount: number; basis: string; evidence: string[]; channel?: 'NIGHT' }
  | { type: 'CONFIRM_FREEZE'; freeze_id: string; basis: string; evidence: string[] }
  | { type: 'RELEASE_FREEZE'; freeze_id: string; reason: string; evidence: string[] }
  | { type: 'ESCALATE'; account_id: string; amount: number; evidence: string[] }
  | { type: 'SEND_CODE'; account_id: string }
  | { type: 'LIST_REQUESTS' };

export type Refusal =
  | 'BASIS_INVALID' | 'EVIDENCE_MISSING' | 'POLICE_REPORT_REQUIRED' | 'OVER_LIMIT' | 'WRONG_CHANNEL'
  | 'DUPLICATE_REQUEST' | 'INSUFFICIENT_BALANCE' | 'FREEZE_ENDED';

export interface FreezeResult {
  status: 'ACCEPTED' | 'REJECTED';
  freeze_id?: string;
  kind?: 'TEMPORARY' | 'PERMANENT';
  renewed?: boolean;
  reason?: Refusal;
}

export interface CallerAnswer {
  status: 'AVAILABLE' | 'LATER' | 'NONE';
  evidence_id?: string;
  text?: string;
  attachments?: CityFile[];
}

export interface Approval {
  status: 'APPROVED' | 'REFUSED';
  evidence_id?: string;
  amount?: number;
  reason?: Refusal;
}

export interface FreezeRequest {
  account_id: string;
  amount: number;
  basis: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  freeze_id?: string;
}

export type ActionResult =
  | FreezeResult | CallerAnswer | Approval
  | { phone: string; code: string } | { requests: FreezeRequest[] } | { account_id: string; ends_at: string };

export type Outcome = 'RECOVERED' | 'PARTIAL' | 'LOST' | 'REJECTED' | 'DUPLICATE' | 'RELEASED' | 'RELEASE_REFUSED';
