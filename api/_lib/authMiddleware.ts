// Reusable Firebase ID token verification & custom-claim RBAC middleware.
// Roles are read strictly from verified Firebase Auth custom claims — never from client payloads.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { getAdminAuth } from './firebaseAdmin.js';
import { sendError } from './http.js';

export type UserRole = 'admin' | 'organizer' | 'judge' | 'mentor' | 'student';

export interface AuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  role: UserRole;
  isAdmin: boolean;
  isOrganizer: boolean;
  isJudge: boolean;
  isMentor: boolean;
  claims: DecodedIdToken;
}

export type AuthenticatedHandler = (
  req: VercelRequest,
  res: VercelResponse,
  user: AuthUser
) => void | Promise<void>;

export type TokenVerifier = (idToken: string) => Promise<DecodedIdToken>;

function extractBearerToken(req: VercelRequest): string | null {
  const header = req.headers.authorization;
  const raw = Array.isArray(header) ? header[0] : header;
  if (!raw || typeof raw !== 'string') return null;

  const match = raw.match(/^Bearer\s+([^\s]+)$/i);
  if (!match || !match[1]) return null;
  return match[1];
}

/**
 * Resolve trusted role strictly from Firebase Auth custom claims.
 */
export function resolveRoleFromClaims(decoded: DecodedIdToken): {
  role: UserRole;
  isAdmin: boolean;
  isOrganizer: boolean;
  isJudge: boolean;
  isMentor: boolean;
} {
  const isAdmin = decoded.admin === true || decoded.role === 'admin';
  const isOrganizer = isAdmin || decoded.role === 'organizer';
  const isJudge = isAdmin || decoded.role === 'judge';
  const isMentor = isAdmin || decoded.role === 'mentor';
  const role: UserRole = isAdmin
    ? 'admin'
    : decoded.role === 'organizer'
      ? 'organizer'
      : decoded.role === 'judge'
        ? 'judge'
        : decoded.role === 'mentor'
          ? 'mentor'
          : 'student';
  return { role, isAdmin, isOrganizer, isJudge, isMentor };
}

/**
 * Verify the caller's Firebase ID token and return an AuthUser, or send 401/503 and return null.
 * `verifyToken` is injectable solely for unit testing without live credentials.
 */
export async function authenticateRequest(
  req: VercelRequest,
  res: VercelResponse,
  verifyToken?: TokenVerifier
): Promise<AuthUser | null> {
  const token = extractBearerToken(req);
  if (!token) {
    sendError(res, 401, 'AUTH_MISSING_TOKEN', 'Authentication required. Missing Bearer token.');
    return null;
  }

  let decoded: DecodedIdToken;
  try {
    const verifier: TokenVerifier =
      verifyToken || ((t) => getAdminAuth().verifyIdToken(t, true));
    decoded = await verifier(token);
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    const code = (err as { code?: string } | null)?.code;

    if (message.includes('Missing required server environment variable') || message.includes('Invalid format for server environment variable')) {
      sendError(res, 503, 'SERVER_AUTH_NOT_CONFIGURED', 'Authentication service is not configured.');
      return null;
    }

    if (code === 'auth/id-token-revoked') {
      sendError(res, 401, 'AUTH_TOKEN_REVOKED', 'Session has been revoked. Please sign in again.');
      return null;
    }

    if (code === 'auth/id-token-expired') {
      sendError(res, 401, 'AUTH_TOKEN_EXPIRED', 'Session has expired. Please sign in again.');
      return null;
    }

    sendError(res, 401, 'AUTH_INVALID_TOKEN', 'Invalid authentication token.');
    return null;
  }

  const { role, isAdmin, isOrganizer, isJudge, isMentor } = resolveRoleFromClaims(decoded);

  return {
    uid: decoded.uid,
    email: decoded.email ?? null,
    emailVerified: decoded.email_verified === true,
    role,
    isAdmin,
    isOrganizer,
    isJudge,
    isMentor,
    claims: decoded,
  };
}

/**
 * Wrap a Vercel handler requiring a valid Firebase Auth ID token.
 */
export function requireAuth(handler: AuthenticatedHandler, verifyToken?: TokenVerifier) {
  return async (req: VercelRequest, res: VercelResponse): Promise<void> => {
    const user = await authenticateRequest(req, res, verifyToken);
    if (!user) return;
    await handler(req, res, user);
  };
}

/**
 * Wrap a Vercel handler requiring one of the specified trusted custom-claim roles.
 */
export function requireRole(
  allowedRoles: UserRole[],
  handler: AuthenticatedHandler,
  verifyToken?: TokenVerifier
) {
  return requireAuth(async (req, res, user) => {
    if (!allowedRoles.includes(user.role)) {
      sendError(res, 403, 'AUTH_FORBIDDEN', 'You do not have permission to access this resource.');
      return;
    }
    await handler(req, res, user);
  }, verifyToken);
}

export function requireAdmin(handler: AuthenticatedHandler, verifyToken?: TokenVerifier) {
  return requireRole(['admin'], handler, verifyToken);
}

export function requireOrganizerOrAdmin(
  handler: AuthenticatedHandler,
  verifyToken?: TokenVerifier
) {
  return requireRole(['admin', 'organizer'], handler, verifyToken);
}

export function requireJudgeOrAdmin(
  handler: AuthenticatedHandler,
  verifyToken?: TokenVerifier
) {
  return requireRole(['admin', 'judge'], handler, verifyToken);
}

export function requireMentorOrAdmin(
  handler: AuthenticatedHandler,
  verifyToken?: TokenVerifier
) {
  return requireRole(['admin', 'mentor'], handler, verifyToken);
}
