// GET /api/admin/audit-logs?limit=50[&targetType=<type>&targetId=<id>&cursor=<docId>]
// Admin-only immutable audit log viewer with optional target-scoped cursor pagination
// (no new Firestore composite index required).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';

const MAX_SCAN_LOGS = 1000;
const SCAN_BATCH_SIZE = 100;

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

const getAuditLogsHandler = requireAdmin(async (req, res) => {
  try {
    const rawLimit = Number(getQueryParam(req, 'limit'));
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;
    const targetType = getQueryParam(req, 'targetType');
    const targetId = getQueryParam(req, 'targetId');
    const cursorId = getQueryParam(req, 'cursor');

    if (targetId && targetId.includes('/')) {
      sendError(res, 400, 'INVALID_TARGET_ID', 'Invalid targetId query parameter.');
      return;
    }
    if (cursorId && cursorId.includes('/')) {
      sendError(res, 400, 'INVALID_CURSOR', 'Invalid cursor query parameter.');
      return;
    }

    const db = getAdminDb();
    const baseCol = db.collection('audit_logs');

    // Fast path for default unfiltered admin audit log tab
    if (!targetType && !targetId && !cursorId) {
      const snap = await baseCol
        .orderBy('createdAtIso', 'desc')
        .limit(pageLimit)
        .get();
      const logs = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      res.status(200).json({ ok: true, logs, hasMore: false, nextCursor: null });
      return;
    }

    // Bounded cursor-based scan over createdAtIso desc (avoids needing composite index on targetType+targetId+createdAtIso).
    let lastDocSnap: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const cursorSnap = await baseCol.doc(cursorId).get();
      if (!cursorSnap.exists) {
        sendError(
          res,
          409,
          'INVALID_CURSOR',
          'Pagination cursor no longer exists. Please refresh the audit history from the beginning.'
        );
        return;
      }
      lastDocSnap = cursorSnap as FirebaseFirestore.QueryDocumentSnapshot;
    }

    const matched: Record<string, unknown>[] = [];
    let scannedCount = 0;
    let exhausted = false;
    let hasMoreMatchesInBatch = false;
    let nextCursor: string | null = null;

    while (matched.length < pageLimit && scannedCount < MAX_SCAN_LOGS) {
      const remainingScan = MAX_SCAN_LOGS - scannedCount;
      const batchSize = Math.min(SCAN_BATCH_SIZE, remainingScan);
      let query = baseCol.orderBy('createdAtIso', 'desc').limit(batchSize);

      if (lastDocSnap && typeof (query as { startAfter?: unknown }).startAfter === 'function') {
        query = query.startAfter(lastDocSnap);
      }

      const snap = await query.get();
      if (snap.docs.length === 0) {
        exhausted = true;
        break;
      }

      for (let i = 0; i < snap.docs.length; i++) {
        const doc = snap.docs[i];
        scannedCount += 1;
        lastDocSnap = doc;
        const data = doc.data() as Record<string, unknown>;
        if (targetType && data.targetType !== targetType) continue;
        if (targetId && data.targetId !== targetId) continue;
        if (matched.length < pageLimit) {
          matched.push({ id: doc.id, ...data });
          if (matched.length === pageLimit) {
            nextCursor = doc.id;
          }
        } else {
          hasMoreMatchesInBatch = true;
          break;
        }
      }

      if (matched.length >= pageLimit) {
        if (!hasMoreMatchesInBatch && snap.docs.length < batchSize) {
          exhausted = true;
        }
        break;
      }
      if (snap.docs.length < batchSize) {
        exhausted = true;
        break;
      }
      nextCursor = lastDocSnap ? lastDocSnap.id : null;
    }

    const truncated = !exhausted && !hasMoreMatchesInBatch && scannedCount >= MAX_SCAN_LOGS;
    const hasMore = !exhausted && Boolean(nextCursor);
    res.status(200).json({
      ok: true,
      logs: matched,
      hasMore,
      nextCursor: hasMore ? nextCursor : null,
      scannedCount,
      truncated,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Audit log service is not configured.');
      return;
    }
    sendError(res, 500, 'AUDIT_LOGS_FAILED', 'Unable to load audit logs right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  await getAuditLogsHandler(req, res);
}
