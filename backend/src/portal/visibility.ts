import { bankName } from '../banks.ts';

/** `bank` is null for the admin, who runs the service and may see every bank's records. */
export interface Viewer { bank: string | null }

const BANK_OF_PREFIX: Record<string, string> = { BC: 'BCB', DW: 'DOEL', NB: 'NEON', OH: 'OHB', SK: 'SKY' };
/** Account ids are digits only. Document ids such as BC-M04 have a letter after the dash. */
const ACCOUNT_ID = /\b(BC|DW|NB|OH|SK)-(\d+)\b/g;
const ABOUT_ACCOUNT = /^F\d+ ((?:BC|DW|NB|OH|SK)-\d+):/;
const SHORTEST_NAME = 3;

export function bankOfAccount(accountId: string): string | null {
  return BANK_OF_PREFIX[accountId.split('-')[0]!] ?? null;
}

/** The one place that decides what a bank may see of a case. See docs/access-rules.md for the reasons. */
export class Visibility {
  private readonly viewer: Viewer;
  private readonly hiddenNames: { pattern: RegExp; instead: string }[];

  /** `customers` are the people who wrote in this case, with the bank each wrote through. */
  constructor(viewer: Viewer, customers: { name: string; bank: string }[]) {
    this.viewer = viewer;
    this.hiddenNames = customers.filter((customer) => !this.isOwnBank(customer.bank)).flatMap(({ name, bank }) => {
      const instead = `a customer of ${bankName(bank)}`;
      const parts = name.split(/\s+/).filter((part) => part.length >= SHORTEST_NAME);
      return [name, ...parts].map((text) => ({ pattern: new RegExp(`(?<!\\p{L})${escape(text)}(?!\\p{L})`, 'giu'), instead }));
    });
  }

  isOwnBank(bank: string | null): boolean {
    return this.viewer.bank === null || this.viewer.bank === bank;
  }

  isOwnAccount(accountId: string): boolean {
    return this.isOwnBank(bankOfAccount(accountId));
  }

  account(accountId: string): string {
    return this.isOwnAccount(accountId) ? accountId : accountId.replace(ACCOUNT_ID, (_, prefix, digits) => `${prefix}-**${digits.slice(-2)}`);
  }

  /** Free text can name people and accounts too. */
  text(text: string): string {
    const masked = text.replace(ACCOUNT_ID, (id) => this.account(id));
    return this.hiddenNames.reduce((result, { pattern, instead }) => result.replace(pattern, instead), masked);
  }

  /** Drops facts about other banks' accounts, and says how many there are. */
  evidence(items: string[]): string[] {
    const shown = items.filter((item) => {
      const about = ABOUT_ACCOUNT.exec(item)?.[1];
      return !about || this.isOwnAccount(about);
    });
    const hidden = items.length - shown.length;
    return [...shown.map((item) => this.text(item)), ...(hidden ? [`${hidden} more about accounts at other banks`] : [])];
  }
}

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
