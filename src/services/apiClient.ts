import { auth } from './firebase';

export type ServerUserRole = 'admin' | 'organizer' | 'student';

export interface VerifiedSessionUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role: ServerUserRole;
  isAdmin: boolean;
  isOrganizer: boolean;
}

export class ApiClientError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

const API_BASE_URL = (() => {
  try {
    const raw = import.meta.env.VITE_API_BASE_URL;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
})();

function buildApiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalized}`;
}

async function parseErrorBody(response: Response): Promise<{ code: string; message: string }> {
  try {
    const data = (await response.json()) as {
      error?: { code?: string; message?: string };
    };
    if (data?.error?.code && data?.error?.message) {
      return { code: data.error.code, message: data.error.message };
    }
  } catch {
    // Response was not JSON (e.g., SPA fallback HTML or proxy error)
  }
  return {
    code: response.status === 401 ? 'AUTH_UNAUTHORIZED' : 'API_ERROR',
    message: `Request failed with status ${response.status}.`,
  };
}

/**
 * Authenticated fetch wrapper for Vercel Serverless Functions (`/api/*`).
 * - Attaches the live Firebase Auth ID token as `Authorization: Bearer <token>`.
 * - On 401, forces a single token refresh and retries once before throwing ApiClientError.
 */
export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new ApiClientError(401, 'AUTH_NO_SESSION', 'No active authentication session.');
  }

  const execute = async (forceRefresh: boolean): Promise<Response> => {
    const idToken = await currentUser.getIdToken(forceRefresh);
    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${idToken}`);
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    return fetch(buildApiUrl(path), {
      ...options,
      headers,
    });
  };

  let response = await execute(false);

  // Retry once with a freshly refreshed ID token on 401 (handles recently expired tokens)
  if (response.status === 401) {
    response = await execute(true);
  }

  if (!response.ok) {
    const { code, message } = await parseErrorBody(response);
    throw new ApiClientError(response.status, code, message);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    // Happens during local `vite dev` when `/api/*` falls back to `index.html`
    throw new ApiClientError(503, 'API_UNAVAILABLE', 'Backend API endpoint is unavailable in this environment.');
  }

  return (await response.json()) as T;
}

export type SessionVerificationResult =
  | { status: 'verified'; user: VerifiedSessionUser }
  | { status: 'rejected'; code: string; message: string }
  | { status: 'unavailable'; reason: string };

/**
 * Verify the active Firebase Auth ID token against `GET /api/auth/me`.
 * Distinguishes between:
 *  - `verified`: backend validated signature, revocation & custom claims
 *  - `rejected`: backend explicitly rejected token (401 revoked/expired/invalid)
 *  - `unavailable`: backend not running locally or server env not configured yet (404/503/network)
 */
export async function verifyCurrentSession(): Promise<SessionVerificationResult> {
  try {
    const data = await apiFetch<{ ok: true; user: VerifiedSessionUser }>('/api/auth/me', {
      method: 'GET',
    });
    if (data?.ok && data.user?.uid) {
      return { status: 'verified', user: data.user };
    }
    return { status: 'unavailable', reason: 'Unexpected response from authentication API.' };
  } catch (err) {
    if (err instanceof ApiClientError) {
      if (err.status === 401) {
        return { status: 'rejected', code: err.code, message: err.message };
      }
      return { status: 'unavailable', reason: err.message };
    }
    return {
      status: 'unavailable',
      reason: err instanceof Error ? err.message : 'Unable to reach authentication API.',
    };
  }
}
