import type { CityClient } from '../city/client.ts';
import { CityError } from '../city/client.ts';
import type { Account, AccountTransfer, Transfer } from '../city/records.ts';

export interface AccountRecord {
  account: Account;
  /** Newest first. */
  transfers: AccountTransfer[];
}

/** Reads bank records for one piece of work, and never asks for the same record twice. */
export class BankRecords {
  private readonly city: CityClient;
  private readonly cityRunId: string;
  private readonly accounts = new Map<string, Promise<AccountRecord | null>>();
  private readonly transfers = new Map<string, Promise<Transfer | null>>();

  constructor(city: CityClient, cityRunId: string) {
    this.city = city;
    this.cityRunId = cityRunId;
  }

  /** `null` means that the city knows no such account. */
  account(id: string): Promise<AccountRecord | null> {
    return remember(this.accounts, id, async () => {
      const [account, transfers] = await Promise.all([
        this.city.readAccount(this.cityRunId, id),
        this.city.readAccountTransfers(this.cityRunId, id),
      ]);
      return { account, transfers };
    });
  }

  transfer(ref: string): Promise<Transfer | null> {
    return remember(this.transfers, ref, () => this.city.readTransfer(this.cityRunId, ref));
  }
}

function remember<T>(known: Map<string, Promise<T | null>>, id: string, read: () => Promise<T>): Promise<T | null> {
  let record = known.get(id);
  if (!record) {
    record = read().catch((error) => {
      if (error instanceof CityError && (error.status === 404 || error.status === 400)) return null;
      known.delete(id);
      throw error;
    });
    known.set(id, record);
  }
  return record;
}
