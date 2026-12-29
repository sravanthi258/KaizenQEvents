// Shared allowlisted dynamic route dispatcher for consolidated Vercel Serverless Functions.
// Uses a `Map` (immune to prototype-pollution keys such as `__proto__` or `constructor`)
// so each underlying handler retains its exact auth, RBAC, CORS, method, and security checks.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { applySecurityHeaders, sendError } from './http.js';

export type ApiHandler = (req: VercelRequest, res: VercelResponse) => void | Promise<void>;

export function resolveRouteKey(req: VercelRequest): string {
  const raw = req.query?.route;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

export function createRouteDispatcher(
  routes: ReadonlyArray<readonly [string, ApiHandler]>
): ApiHandler {
  const routeMap = new Map<string, ApiHandler>(routes);

  return async function dispatch(req: VercelRequest, res: VercelResponse): Promise<void> {
    const key = resolveRouteKey(req);
    const handler = routeMap.get(key);

    if (!handler) {
      applySecurityHeaders(res);
      sendError(res, 404, 'ROUTE_NOT_FOUND', 'API route not found.');
      return;
    }

    await handler(req, res);
  };
}
