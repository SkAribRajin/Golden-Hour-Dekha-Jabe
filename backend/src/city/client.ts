import { RateLimiter } from './rate-limiter.ts';
import type { Account, AccountTransfer, RunState, Transfer } from './records.ts';

const TIMEOUT_MS = 8_000;
const MAX_ATTEMPTS = 4;
const SAFE_REQUESTS_PER_SECOND = 8;

/** The city answered with an error. The request did not work. */
export class CityError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(`${code}: ${message}`);
    this.status = status;
    this.code = code;
  }
}

/** No clear answer arrived. The request may or may not have worked, so don't blindly send it again. */
export class UnknownOutcomeError extends Error {}

interface RequestOptions {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  /** True when sending the request twice has the same effect as sending it once. */
  repeatable: boolean;
}

/** All requests from our backend to the Byte City API go through here. */
export class CityClient {
  private readonly baseUrl: string;
  private readonly key: string;
  private readonly limiters = new Map<string, RateLimiter>();

  constructor(baseUrl: string, key: string) {
    this.baseUrl = baseUrl;
    this.key = key;
  }

  async connectBank(runId: string, bank: string, token: string): Promise<void> {
    await this.request(runId, {
      method: 'POST', path: `/v1/runs/${runId}/banks/${bank}/connect`, body: { token }, repeatable: true,
    });
  }

  /** Every event after number `after`, for catching up after a restart. */
  async readInbox(runId: string, after: number): Promise<unknown[]> {
    const inbox = await this.request(runId, {
      method: 'GET', path: `/v1/runs/${runId}/inbox?after=${after}`, repeatable: true,
    });
    return (inbox as { events: unknown[] }).events;
  }

  async readRun(runId: string): Promise<RunState> {
    return (await this.lookUp(runId, '')) as RunState;
  }

  async readTransfer(runId: string, ref: string): Promise<Transfer> {
    return (await this.lookUp(runId, `/transfers/${encodeURIComponent(ref)}`)) as Transfer;
  }

  async readAccount(runId: string, accountId: string): Promise<Account> {
    return (await this.lookUp(runId, `/accounts/${encodeURIComponent(accountId)}`)) as Account;
  }

  /** Newest first, at most 200. */
  async readAccountTransfers(runId: string, accountId: string): Promise<AccountTransfer[]> {
    const page = await this.lookUp(runId, `/accounts/${encodeURIComponent(accountId)}/transfers`);
    return (page as { transfers: AccountTransfer[] }).transfers;
  }

  async readFile(runId: string, fileId: string): Promise<Buffer> {
    await this.limiterFor(runId).wait();
    const response = await fetch(`${this.baseUrl}/v1/runs/${runId}/files/${encodeURIComponent(fileId)}`, {
      headers: { authorization: `Bearer ${this.key}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new CityError(response.status, 'FILE_NOT_READ', fileId);
    return Buffer.from(await response.arrayBuffer());
  }

  private lookUp(runId: string, path: string): Promise<unknown> {
    return this.request(runId, { method: 'GET', path: `/v1/runs/${runId}${path}`, repeatable: true });
  }

  private async request(runId: string, options: RequestOptions): Promise<unknown> {
    for (let attempt = 1; ; attempt++) {
      await this.limiterFor(runId).wait();
      try {
        return await this.sendOnce(options);
      } catch (error) {
        if (attempt >= MAX_ATTEMPTS || !canRetry(error, options.repeatable)) throw error;
        await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt));
      }
    }
  }

  private async sendOnce({ method, path, body }: RequestOptions): Promise<unknown> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(this.baseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${this.key}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      text = await response.text();
    } catch (cause) {
      throw new UnknownOutcomeError(`No answer to ${method} ${path}`, { cause });
    }
    const data = parseJson(text);
    if (response.ok) return data;
    const { error = 'UNKNOWN', message = text.slice(0, 200) } = (data ?? {}) as { error?: string; message?: string };
    throw new CityError(response.status, error, message);
  }

  private limiterFor(runId: string): RateLimiter {
    let limiter = this.limiters.get(runId);
    if (!limiter) {
      limiter = new RateLimiter(SAFE_REQUESTS_PER_SECOND);
      this.limiters.set(runId, limiter);
    }
    return limiter;
  }
}

function canRetry(error: unknown, repeatable: boolean): boolean {
  if (error instanceof CityError) return error.status === 429 || (error.status >= 500 && repeatable);
  return error instanceof UnknownOutcomeError && repeatable;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
