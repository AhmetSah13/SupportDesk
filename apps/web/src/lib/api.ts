import type { AuthResponse } from '@supportdesk/shared';

/**
 * Minimal API client. The access token lives only in memory (never in
 * localStorage); the refresh token is an httpOnly cookie the browser sends to
 * /api/auth/* automatically.
 */
let accessToken: string | null = null;
let refreshInFlight: Promise<AuthResponse | null> | null = null;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function setAccessToken(token: string | null): void {
  accessToken = token;
}

/** Current in-memory access token (used for the Socket.IO handshake). */
export const getAccessToken = (): string | null => accessToken;

/**
 * Refresh tokens are single-use and reuse revokes the session, so concurrent
 * callers (e.g. React StrictMode double effects) must share one request.
 */
export function refreshSession(): Promise<AuthResponse | null> {
  refreshInFlight ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(async (res) => {
      const data = res.ok ? ((await res.json()) as AuthResponse) : null;
      setAccessToken(data?.accessToken ?? null);
      return data;
    })
    .finally(() => {
      refreshInFlight = null;
    });
  return refreshInFlight;
}

/** JSON bodies are serialized; FormData (file uploads) is sent as multipart by the browser. */
async function send(method: string, path: string, body?: unknown): Promise<Response> {
  const isForm = body instanceof FormData;
  return fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    headers: {
      ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
      ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
    },
    body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
  });
}

/** Sends a request, refreshing the short-lived access token once on 401. */
async function sendWithRefresh(method: string, path: string, body?: unknown): Promise<Response> {
  const res = await send(method, path, body);
  if (res.status === 401 && !path.startsWith('/auth/') && (await refreshSession())) {
    return send(method, path, body);
  }
  return res;
}

async function toApiError(res: Response): Promise<ApiError> {
  const error = await res.json().catch(() => ({}));
  const message = Array.isArray(error.message) ? error.message.join(', ') : error.message;
  return new ApiError(res.status, message ?? res.statusText);
}

export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await sendWithRefresh(method, path, body);
  if (!res.ok) throw await toApiError(res);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** Authenticated binary download (attachments need the Bearer header, so no plain link). */
export async function apiBlob(path: string): Promise<Blob> {
  const res = await sendWithRefresh('GET', path);
  if (!res.ok) throw await toApiError(res);
  return res.blob();
}

interface GraphqlResponse<T> {
  data: T | null;
  errors?: { message: string; extensions?: { code?: string } }[];
}

const STATUS_BY_GRAPHQL_CODE: Record<string, number> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  TOO_MANY_REQUESTS: 429,
};

/**
 * GraphQL over the same proxy and token handling. Auth failures arrive as
 * HTTP 200 with an UNAUTHENTICATED error, so the refresh-and-retry is explicit.
 */
export async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const run = async () => {
    const res = await send('POST', '/graphql', { query, variables });
    return { res, payload: (await res.json().catch(() => null)) as GraphqlResponse<T> | null };
  };
  let { res, payload } = await run();
  if (payload?.errors?.[0]?.extensions?.code === 'UNAUTHENTICATED' && (await refreshSession())) {
    ({ res, payload } = await run());
  }
  const first = payload?.errors?.[0];
  if (first) {
    throw new ApiError(STATUS_BY_GRAPHQL_CODE[first.extensions?.code ?? ''] ?? 500, first.message);
  }
  if (!res.ok || !payload?.data) throw new ApiError(res.status, res.statusText || 'GraphQL request failed');
  return payload.data;
}
