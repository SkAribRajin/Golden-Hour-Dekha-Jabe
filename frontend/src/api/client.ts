/** A refusal from the server. `code` is the server's short name for it, such as SUSPENDED. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** The server does not say which of the two it is, so that nobody can find out about another bank's case. */
export const NOT_FOUND = 'It does not exist, or your account may not see it.';

export function get<T>(path: string): Promise<T> {
  return request<T>('GET', path);
}

const sending = new Map<string, Promise<unknown>>();

/** A double click sends the same change twice. The second one gets the answer of the first. */
export function send<T>(method: 'POST' | 'PUT', path: string, body: object = {}): Promise<T> {
  const name = JSON.stringify([method, path, body]);
  const running = sending.get(name) ?? request(method, path, body).finally(() => sending.delete(name));
  sending.set(name, running);
  return running as Promise<T>;
}

async function request<T>(method: string, path: string, body?: object): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body && JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(0, 'NO_CONNECTION', 'The server can\'t be reached. Check your connection and try again.');
  });
  const answer = await response.json().catch(() => null);
  const inWords = response.status === 404 ? NOT_FOUND : 'The server could not do this. Try again in a moment.';
  if (!response.ok) {
    throw new ApiError(response.status, answer?.error ?? 'FAILED', answer?.message ?? inWords);
  }
  return answer as T;
}
