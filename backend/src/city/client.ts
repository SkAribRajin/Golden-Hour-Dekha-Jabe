import { RateLimiter } from './rate-limiter.ts';
import type {
  Account, AccountTransfer, ActionBody, ActionResult, CityDocument, Freeze, Outcome, RunState, Transfer,
} from './records.ts';

const TIMEOUT_MS = 8_000;
const MAX_ATTEMPTS = 4;
const SAFE_REQUESTS_PER_SECOND = 8;

/** The city answered with an error. The request did not work. */
export class CityError extends Error {
  readonly status: number;
  readonly code: string;
  /** Set when the message already belongs to a case. */
  readonly caseId: string | undefined;

  constructor(status: number, code: string, message: string, caseId?: string) {
    super(`${code}: ${message}`);
    this.status = status;
    this.code = code;
    this.caseId = caseId;
  }
}

/** No clear answer arrived. The request may or may not have worked, so don't blindly send it again. */
export class UnknownOutcomeError extends Error {}

interface RequestOptions {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  idempotencyKey?: string;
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

  readFile(runId: string, fileId: string): Promise<Buffer> {
    return this.download(`/v1/runs/${runId}/files/${encodeURIComponent(fileId)}`);
  }

  /** `url` is a path, or a full address on the city's own server. The key is never sent anywhere else. */
  async download(url: string): Promise<Buffer> {
    const address = new URL(url, this.baseUrl);
    const source = this.baseUrl + address.pathname + address.search;
    await this.limiterFor('downloads').wait();
    const response = await fetch(source, {
      headers: { authorization: `Bearer ${this.key}` }, signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new CityError(response.status, 'FILE_NOT_READ', address.pathname);
    return Buffer.from(await response.arrayBuffer());
  }

  /** The documents that are the same in every run. */
  async readDocuments(): Promise<CityDocument[]> {
    const documents: CityDocument[] = [];
    let next: string | null = '/v1/documents?limit=50';
    while (next) {
      const page = (await this.request('documents', { method: 'GET', path: next, repeatable: true })) as
        { documents: CityDocument[]; next: string | null };
      documents.push(...page.documents);
      next = page.next;
    }
    return documents;
  }

  async readFreeze(runId: string, freezeId: string): Promise<Freeze> {
    return (await this.lookUp(runId, `/freezes/${encodeURIComponent(freezeId)}`)) as Freeze;
  }

  async readAction(runId: string, actionId: string): Promise<{ result: ActionResult | null }> {
    return (await this.lookUp(runId, `/actions/${encodeURIComponent(actionId)}`)) as { result: ActionResult | null };
  }

  async reply(runId: string, messageId: string, message: string): Promise<void> {
    await this.request(runId, { method: 'POST', path: `/v1/runs/${runId}/messages/${messageId}/reply`, body: { message }, repeatable: false });
  }

  /** Returns the city's case id. Opening again for the same message returns the same case. */
  async openCase(runId: string, messageIds: string[]): Promise<string> {
    const path = `/v1/runs/${runId}/cases`;
    try {
      const opened = await this.request(runId, { method: 'POST', path, body: { message_ids: messageIds }, repeatable: true });
      return (opened as { case_id: string }).case_id;
    } catch (error) {
      if (error instanceof CityError && error.code === 'MESSAGE_IN_CASE' && error.caseId) return error.caseId;
      throw error;
    }
  }

  async addMessage(runId: string, caseId: string, messageId: string): Promise<void> {
    try {
      await this.request(runId, {
        method: 'POST', path: `/v1/runs/${runId}/cases/${caseId}/messages`, body: { message_id: messageId }, repeatable: true,
      });
    } catch (error) {
      if (!(error instanceof CityError && error.code === 'MESSAGE_IN_CASE')) throw error;
    }
  }

  /** The key lets the bank recognise a repeat. The caller decides whether to repeat. */
  async startAction(runId: string, caseId: string, body: ActionBody, idempotencyKey: string): Promise<{ action_id: string; ready_at: string }> {
    return (await this.request(runId, {
      method: 'POST', path: `/v1/runs/${runId}/cases/${caseId}/actions`, body, idempotencyKey, repeatable: false,
    })) as { action_id: string; ready_at: string };
  }

  async closeCase(
    runId: string, caseId: string, body: { outcome: Outcome; message_to_caller: string; report_to_bank: string; evidence: string[] },
  ): Promise<void> {
    try {
      await this.request(runId, { method: 'POST', path: `/v1/runs/${runId}/cases/${caseId}/close`, body, repeatable: true });
    } catch (error) {
      if (!(error instanceof CityError && error.code === 'CASE_CLOSED')) throw error;
    }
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

  private async sendOnce({ method, path, body, idempotencyKey }: RequestOptions): Promise<unknown> {
    let response: Response;
    let text: string;
    try {
      response = await fetch(this.baseUrl + path, {
        method,
        headers: {
          authorization: `Bearer ${this.key}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(idempotencyKey ? { 'idempotency-key': idempotencyKey } : {}),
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
    const { error = 'UNKNOWN', message = text.slice(0, 200), case_id: caseId } =
      (data ?? {}) as { error?: string; message?: string; case_id?: string };
    throw new CityError(response.status, error, message, caseId);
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
