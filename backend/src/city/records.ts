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
