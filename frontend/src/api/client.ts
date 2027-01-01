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

export function get<T>(path: string): Promise<T> {
  return request<T>('GET', path);
}

export function send<T>(method: 'POST' | 'PUT', path: string, body: object = {}): Promise<T> {
  return request<T>(method, path, body);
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
  if (!response.ok) {
    throw new ApiError(response.status, answer?.error ?? 'FAILED', answer?.message ?? 'The server could not do this. Try again in a moment.');
  }
  return answer as T;
}
