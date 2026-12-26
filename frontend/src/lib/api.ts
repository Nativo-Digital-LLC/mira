export const API_EVENT_UNAUTHORIZED = 'api-unauthorized';
export const TOKEN_KEY = 'ups_token';

async function readError(response: Response): Promise<string> {
  const body: unknown = await response.json().catch(() => null); // Proxies answer with HTML
  if (body && typeof body === 'object' && 'error' in body) return String(body.error);
  return `El servidor respondió ${response.status}`;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = localStorage.getItem(TOKEN_KEY);
  const response = await fetch(path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const message = await readError(response);
    // An answer to an old token says nothing about a newer session
    if (response.status === 401 && localStorage.getItem(TOKEN_KEY) === token) window.dispatchEvent(new CustomEvent(API_EVENT_UNAUTHORIZED));
    throw new Error(message);
  }
  return response.json();
}

/** Calls to the Mira API. They throw an Error with a message ready to show. */
export const apiGet = <T>(path: string) => request<T>('GET', path);
export const apiPost = <T = unknown>(path: string, body: unknown = {}) => request<T>('POST', path, body);
export const apiDelete = (path: string, body?: unknown) => request('DELETE', path, body);

/** Extracts a readable message from any thrown value. */
export function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
