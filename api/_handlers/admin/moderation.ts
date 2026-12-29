// GET /api/admin/moderation?type=teams|submissions|registrations&eventId=<id>&limit=50
// POST /api/admin/moderation — transactional moderation with immutable audit log:
//   - `lockTeam` / `unlockTeam` (organizer or admin)
//   - `flagSubmission` / `unflagSubmission` (organizer or admin)
//   - `cancelRegistration` (admin only)

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { cleanText, isValidEventId, isValidTeamId } from '../../_lib/validation.js';

type ModerationAction =
  | 'lockTeam'
  | 'unlockTeam'
  | 'flagSubmission'
  | 'unflagSubmission'
  | 'cancelRegistration';

const ALLOWED_ACTIONS: ModerationAction[] = [
  'lockTeam',
  'unlockTeam',
  'flagSubmission',
  'unflagSubmission',
  'cancelRegistration',
];

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

type ModOutcome =
  | { kind: 'ok'; result: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const getModerationListHandler = requireOrganizerOrAdmin(async (req, res) => {
  const type = getQueryParam(req, 'type').toLowerCase();
  const eventId = getQueryParam(req, 'eventId');
  const rawLimit = Number(getQueryParam(req, 'limit'));
  const pageLimit =
    Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

  if (!['teams', 'submissions', 'registrations'].includes(type)) {
    sendError(
      res,
      400,
      'INVALID_TYPE',
      'Query parameter "type" must be "teams", "submissions", or "registrations".'
    );
    return;
  }

  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId query parameter.');
    return;
  }

  try {
    const db = getAdminDb();
    const baseCol = db.collection(type);
    const snap = eventId
      ? await baseCol.where('eventId', '==', eventId).limit(pageLimit).get()
      : await baseCol.limit(pageLimit).get();

    const items = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
    res.status(200).json({ ok: true, type, items });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Moderation service is not configured.');
      return;
    }
    sendError(res, 500, 'MODERATION_LIST_FAILED', 'Unable to load moderation records right now.');
  }
});

const postModerationActionHandler = requireOrganizerOrAdmin(async (req, res, user) => {
  const body = readJsonBody<{
    action?: unknown;
    targetId?: unknown;
    note?: unknown;
  }>(req);

  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  const action = String(body.action || '') as ModerationAction;
  if (!ALLOWED_ACTIONS.includes(action)) {
    sendError(res, 400, 'INVALID_ACTION', 'Unsupported moderation action.');
    return;
  }

  const targetId = typeof body.targetId === 'string' ? body.targetId.trim() : '';
  const note = cleanText(body.note, 300);
  if (!targetId || targetId.includes('/')) {
    sendError(res, 400, 'INVALID_TARGET_ID', 'A valid targetId is required.');
    return;
  }

  if (action === 'cancelRegistration' && !user.isAdmin) {
    sendError(
      res,
      403,
      'ADMIN_ONLY',
      'Only admins can cancel student registrations.'
    );
    return;
  }

  if ((action === 'lockTeam' || action === 'unlockTeam') && !isValidTeamId(targetId)) {
    sendError(res, 400, 'INVALID_TEAM_ID', 'A valid teamId is required.');
    return;
  }

  try {
    const db = getAdminDb();

    const outcome = await db.runTransaction<ModOutcome>(async (tx) => {
      const nowIso = new Date().toISOString();

      if (action === 'lockTeam' || action === 'unlockTeam') {
        const teamRef = db.collection('teams').doc(targetId);
        const teamSnap = await tx.get(teamRef);
        if (!teamSnap.exists) {
          return { kind: 'error', status: 404, code: 'TEAM_NOT_FOUND', message: 'Team not found.' };
        }
        const team = teamSnap.data() as Record<string, unknown>;
        const status = String(team.status || 'forming');
        if (action === 'unlockTeam' && status === 'submitted') {
          return {
            kind: 'error',
            status: 409,
            code: 'TEAM_SUBMITTED',
            message: 'Submitted teams cannot be unlocked back to forming.',
          };
        }

        const inviteCode = String(team.inviteCode || '');
        const inviteRef = inviteCode ? db.collection('teamInvites').doc(inviteCode) : null;
        const inviteSnap = inviteRef ? await tx.get(inviteRef) : null;

        const nextStatus = action === 'lockTeam' ? 'locked' : 'forming';
        tx.update(teamRef, {
          status: nextStatus,
          moderationNote: note || null,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });

        if (inviteRef && inviteSnap?.exists) {
          tx.update(inviteRef, {
            active: action === 'unlockTeam',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        writeAuditLogInTx(db, tx, {
          action: `moderation.${action}`,
          actor: user,
          targetType: 'team',
          targetId,
          summary: `${action} on team "${targetId}"${note ? `: ${note}` : ''}`,
          metadata: { nextStatus, hasNote: Boolean(note) },
        });

        return { kind: 'ok', result: { action, targetId, status: nextStatus } };
      }

      if (action === 'flagSubmission' || action === 'unflagSubmission') {
        const subRef = db.collection('submissions').doc(targetId);
        const subSnap = await tx.get(subRef);
        if (!subSnap.exists) {
          return {
            kind: 'error',
            status: 404,
            code: 'SUBMISSION_NOT_FOUND',
            message: 'Submission not found.',
          };
        }

        const flagged = action === 'flagSubmission';
        tx.update(subRef, {
          flagged,
          moderationNote: flagged ? note || 'Flagged for organizer review' : null,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });

        writeAuditLogInTx(db, tx, {
          action: `moderation.${action}`,
          actor: user,
          targetType: 'submission',
          targetId,
          summary: `${flagged ? 'Flagged' : 'Unflagged'} submission "${targetId}"${note ? `: ${note}` : ''}`,
          metadata: { flagged },
        });

        return { kind: 'ok', result: { action, targetId, flagged } };
      }

      // action === 'cancelRegistration' (admin only)
      const regRef = db.collection('registrations').doc(targetId);
      const regSnap = await tx.get(regRef);
      if (!regSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'REGISTRATION_NOT_FOUND',
          message: 'Registration not found.',
        };
      }

      const reg = regSnap.data() as Record<string, unknown>;
      if (reg.status === 'cancelled') {
        return {
          kind: 'ok',
          result: { action, targetId, status: 'cancelled', alreadyCancelled: true },
        };
      }

      const eventId = String(reg.eventId || '');
      const eventRef = eventId ? db.collection('events').doc(eventId) : null;
      const eventSnap = eventRef ? await tx.get(eventRef) : null;

      tx.update(regRef, {
        status: 'cancelled',
        cancellationReason: note || 'Cancelled by admin',
        cancelledBy: user.uid,
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (reg.status === 'confirmed' && eventRef && eventSnap?.exists) {
        const count = Number((eventSnap.data() as Record<string, unknown>).currentAttendees) || 0;
        tx.update(eventRef, {
          currentAttendees: Math.max(0, count - 1),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      writeAuditLogInTx(db, tx, {
        action: 'moderation.cancelRegistration',
        actor: user,
        targetType: 'registration',
        targetId,
        summary: `Cancelled registration "${targetId}"${note ? `: ${note}` : ''}`,
        metadata: { eventId, previousStatus: String(reg.status || '') },
      });

      return { kind: 'ok', result: { action, targetId, status: 'cancelled' } };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(200).json({ ok: true, ...outcome.result });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Moderation service is not configured.');
      return;
    }
    sendError(res, 500, 'MODERATION_ACTION_FAILED', 'Unable to complete moderation action right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET', 'POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET', 'POST'])) {
    return;
  }

  if (req.method === 'GET') {
    await getModerationListHandler(req, res);
    return;
  }
  await postModerationActionHandler(req, res);
}
