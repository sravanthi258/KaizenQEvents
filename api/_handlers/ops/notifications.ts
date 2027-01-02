// GET /api/notifications (via /api/ops/notifications) — caller's notifications + preferences
// PATCH /api/notifications — mark read/unread, markAllRead, or update notification preferences

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { DEFAULT_NOTIFICATION_PREFS } from '../../_lib/notifications.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';

const getNotificationsHandler = requireAuth(async (_req, res, user) => {
  try {
    const db = getAdminDb();
    const [notifSnap, prefsSnap] = await Promise.all([
      db.collection('notifications').where('uid', '==', user.uid).limit(50).get(),
      db.collection('notificationPreferences').doc(user.uid).get(),
    ]);
    const notifications: Record<string, unknown>[] = notifSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Record<string, unknown>),
    }));
    notifications.sort((a, b) => Date.parse(String(b.createdAt || '')) - Date.parse(String(a.createdAt || '')));
    const unreadCount = notifications.filter((n) => n.read !== true).length;
    const preferences = {
      uid: user.uid,
      ...DEFAULT_NOTIFICATION_PREFS,
      ...(prefsSnap.exists ? (prefsSnap.data() as Record<string, unknown>) : {}),
    };
    res.status(200).json({ ok: true, notifications, unreadCount, preferences });
  } catch {
    sendError(res, 500, 'NOTIFICATIONS_FETCH_FAILED', 'Unable to load notifications.');
  }
});

const patchNotificationsHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  try {
    const db = getAdminDb();
    const nowIso = new Date().toISOString();

    if (body.markAllRead === true) {
      const snap = await db.collection('notifications').where('uid', '==', user.uid).limit(100).get();
      const batch = db.batch();
      let updated = 0;
      for (const doc of snap.docs) {
        if ((doc.data() as Record<string, unknown>).read !== true) {
          batch.update(doc.ref, { read: true, readAt: nowIso });
          updated += 1;
        }
      }
      if (updated > 0) await batch.commit();
      res.status(200).json({ ok: true, updated });
      return;
    }

    if (typeof body.id === 'string' && body.id.trim()) {
      const id = body.id.trim();
      if (id.includes('/')) {
        sendError(res, 400, 'INVALID_ID', 'Invalid notification id.');
        return;
      }
      const ref = db.collection('notifications').doc(id);
      const snap = await ref.get();
      if (!snap.exists) {
        sendError(res, 404, 'NOTIFICATION_NOT_FOUND', 'Notification not found.');
        return;
      }
      if ((snap.data() as Record<string, unknown>).uid !== user.uid) {
        sendError(res, 403, 'AUTH_FORBIDDEN', 'You can only update your own notifications.');
        return;
      }
      const read = body.read !== false;
      await ref.update({ read, readAt: read ? nowIso : null });
      res.status(200).json({ ok: true, id, read });
      return;
    }

    if (body.preferences && typeof body.preferences === 'object') {
      const raw = body.preferences as Record<string, unknown>;
      const patch: Record<string, unknown> = { uid: user.uid, updatedAt: nowIso, updatedAtServer: FieldValue.serverTimestamp() };
      for (const key of Object.keys(DEFAULT_NOTIFICATION_PREFS)) {
        if (typeof raw[key] === 'boolean') {
          patch[key] = raw[key];
        }
      }
      await db.collection('notificationPreferences').doc(user.uid).set(patch, { merge: true });
      const latestSnap = await db.collection('notificationPreferences').doc(user.uid).get();
      res.status(200).json({
        ok: true,
        preferences: {
          uid: user.uid,
          ...DEFAULT_NOTIFICATION_PREFS,
          ...(latestSnap.data() as Record<string, unknown>),
        },
      });
      return;
    }

    sendError(res, 400, 'INVALID_REQUEST', 'Provide id, markAllRead: true, or preferences.');
  } catch {
    sendError(res, 500, 'NOTIFICATION_UPDATE_FAILED', 'Unable to update notifications.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET', 'PATCH'])) return;
  if (!requireMethod(req, res, ['GET', 'PATCH'])) return;
  if (!enforceRateLimit(req, res, { name: 'notifications_api', limit: 60, windowMs: 60_000 })) return;
  if (req.method === 'GET') await getNotificationsHandler(req, res);
  else await patchNotificationsHandler(req, res);
}
