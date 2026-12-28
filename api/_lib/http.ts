// Shared HTTP, CORS, security headers, method & JSON helpers for Vercel Serverless Functions.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAllowedOrigins } from './env.js';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'OPTIONS';

export interface ApiErrorBody {
  ok: false;
  error: {
    code: string;
    message: string;
  };
}

export function applySecurityHeaders(res: VercelResponse): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
}

/**
 * Applies strict allowlisted CORS headers.
 * Never returns `*` so authenticated Bearer token endpoints stay locked down.
 * Returns true if the request was an OPTIONS preflight that has already been answered.
 */
export function handleCors(
  req: VercelRequest,
  res: VercelResponse,
  allowedMethods: HttpMethod[]
): boolean {
  const originHeader = req.headers.origin;
  const origin = Array.isArray(originHeader) ? originHeader[0] : originHeader;
  const allowedOrigins = getAllowedOrigins();

  res.setHeader('Vary', 'Origin');

  if (origin && allowedOrigins.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader(
      'Access-Control-Allow-Methods',
      Array.from(new Set([...allowedMethods, 'OPTIONS'])).join(', ')
    );
    res.setHeader('Access-Control-Max-Age', '600');
  }

  if (req.method === 'OPTIONS') {
    if (origin && !allowedOrigins.includes(origin)) {
      sendError(res, 403, 'CORS_ORIGIN_DENIED', 'Origin is not allowed.');
      return true;
    }
    res.status(204).end();
    return true;
  }

  return false;
}

/**
 * Ensures the request uses one of the allowed HTTP methods.
 */
export function requireMethod(
  req: VercelRequest,
  res: VercelResponse,
  allowedMethods: HttpMethod[]
): boolean {
  const method = (req.method || '').toUpperCase() as HttpMethod;
  if (!allowedMethods.includes(method)) {
    res.setHeader('Allow', allowedMethods.join(', '));
    sendError(res, 405, 'METHOD_NOT_ALLOWED', `Method ${method || 'UNKNOWN'} is not allowed.`);
    return false;
  }
  return true;
}

export function sendError(
  res: VercelResponse,
  status: number,
  code: string,
  message: string
): void {
  const payload: ApiErrorBody = {
    ok: false,
    error: { code, message },
  };
  res.status(status).json(payload);
}

/**
 * Safely parse a JSON request body (supports pre-parsed Vercel bodies or raw strings).
 */
export function readJsonBody<T extends Record<string, unknown>>(req: VercelRequest): T | null {
  if (req.body === undefined || req.body === null || req.body === '') {
    return null;
  }
  if (typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as T;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed: unknown = JSON.parse(req.body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as T;
      }
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Escape HTML special characters before interpolating user input into HTML/emails.
 */
export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
