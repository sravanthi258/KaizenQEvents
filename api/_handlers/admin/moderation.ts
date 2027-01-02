// GET /api/admin/moderation?type=teams|submissions|registrations&eventId=<id>&limit=50[&submissionStatus=draft|final|locked|reopened][&cursor=<docId>][&targetId=<id>]
// POST /api/admin/moderation — transactional moderation with immutable audit log:
//   - `lockTeam` / `unlockTeam` (organizer or admin)
//   - `flagSubmission` / `unflagSubmission` (organizer or admin)
//   - `lockSubmission` / `unlockSubmission` / `reopenSubmission` (admin only)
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
  | 'lockSubmission'
  | 'unlockSubmission'
  | 'reopenSubmission'
  | 'approveShowcase'
  | 'revokeShowcase'
  | 'featureSubmission'
  | 'unfeatureSubmission'
  | 'cancelRegistration';

const ALLOWED_ACTIONS: ModerationAction[] = [
  'lockTeam',
  'unlockTeam',
  'flagSubmission',
  'unflagSubmission',
  'lockSubmission',
  'unlockSubmission',
  'reopenSubmission',
  'approveShowcase',
  'revokeShowcase',
  'featureSubmission',
  'unfeatureSubmission',
  'cancelRegistration',
];

const ADMIN_ONLY_ACTIONS: ModerationAction[] = [
  'cancelRegistration',
  'lockSubmission',
  'unlockSubmission',
  'reopenSubmission',
  'approveShowcase',
  'revokeShowcase',
  'featureSubmission',
  'unfeatureSubmission',
];

const MAX_SCAN_DOCS = 1000;
const SCAN_BATCH_SIZE = 100;

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function getEffectiveSubmissionStatus(sub: Record<string, unknown>): 'draft' | 'final' {
  return sub.submissionStatus === 'draft' ? 'draft' : 'final';
}

function matchesSubmissionFilter(item: Record<string, unknown>, filter: string): boolean {
  const effStatus = getEffectiveSubmissionStatus(item);
  if (filter === 'locked') return item.locked === true;
  if (filter === 'reopened') return item.reopened === true && effStatus === 'draft';
  return effStatus === filter;
}

function stripServerFields(doc: Record<string, unknown>): Record<string, unknown> {
  const safe = { ...doc };
  delete safe.createdAtServer;
  delete safe.updatedAtServer;
  delete safe.finalizedAtServer;
  delete safe.lockedAtServer;
  delete safe.reopenedAtServer;
  return safe;
}

type ModOutcome =
  | { kind: 'ok'; result: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const getModerationListHandler = requireOrganizerOrAdmin(async (req, res) => {
  const type = getQueryParam(req, 'type').toLowerCase();
  const eventId = getQueryParam(req, 'eventId');
  const submissionStatusFilter = getQueryParam(req, 'submissionStatus').toLowerCase();
  const cursorId = getQueryParam(req, 'cursor');
  const targetId = getQueryParam(req, 'targetId');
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

  if (cursorId && cursorId.includes('/')) {
    sendError(res, 400, 'INVALID_CURSOR', 'Invalid cursor query parameter.');
    return;
  }

  if (targetId && targetId.includes('/')) {
    sendError(res, 400, 'INVALID_TARGET_ID', 'Invalid targetId query parameter.');
    return;
  }

  if (
    type === 'submissions' &&
    submissionStatusFilter &&
    !['all', 'draft', 'final', 'locked', 'reopened'].includes(submissionStatusFilter)
  ) {
    sendError(
      res,
      400,
      'INVALID_SUBMISSION_STATUS',
      'Query parameter "submissionStatus" must be "draft", "final", "locked", or "reopened".'
    );
    return;
  }

  try {
    const db = getAdminDb();
    const baseCol = db.collection(type);

    // Targeted single-document lookup (used to refresh an open modal safely regardless of page/filter)
    if (type === 'submissions' && targetId) {
      const docSnap = await baseCol.doc(targetId).get();
      if (!docSnap.exists) {
        res.status(200).json({
          ok: true,
          type,
          items: [],
          targetFound: false,
          hasMore: false,
          nextCursor: null,
        });
        return;
      }
      const item = stripServerFields({ id: docSnap.id, ...(docSnap.data() as Record<string, unknown>) });
      res.status(200).json({
        ok: true,
        type,
        items: [item],
        targetFound: true,
        hasMore: false,
        nextCursor: null,
      });
      return;
    }

    const filteredSubmissionMode =
      type === 'submissions' && submissionStatusFilter && submissionStatusFilter !== 'all';

    if (!filteredSubmissionMode) {
      const snap = eventId
        ? await baseCol.where('eventId', '==', eventId).limit(pageLimit).get()
        : await baseCol.limit(pageLimit).get();
      const items = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
      res.status(200).json({ ok: true, type, items, hasMore: false, nextCursor: null });
      return;
    }

    // Bounded cursor-based scan avoids silently dropping matching submissions beyond page 1
    // without requiring new composite Firestore indexes.
    const matched: Record<string, unknown>[] = [];
    let lastDocSnap: FirebaseFirestore.QueryDocumentSnapshot | null = null;
    if (cursorId) {
      const startSnap = await baseCol.doc(cursorId).get();
      if (!startSnap.exists) {
        sendError(
          res,
          409,
          'INVALID_CURSOR',
          'Pagination cursor no longer exists. Please refresh the list from the beginning.'
        );
        return;
      }
      const startData = startSnap.data() as Record<string, unknown> | undefined;
      if (eventId && startData && String(startData.eventId || '') !== eventId) {
        sendError(
          res,
          409,
          'INVALID_CURSOR',
          'Pagination cursor does not match the selected event filter. Please refresh the list.'
        );
        return;
      }
      lastDocSnap = startSnap as FirebaseFirestore.QueryDocumentSnapshot;
    }

    let scannedCount = 0;
    let exhausted = false;
    let hasMoreMatchesInBatch = false;
    let nextCursor: string | null = null;

    while (matched.length < pageLimit && scannedCount < MAX_SCAN_DOCS) {
      const remainingScan = MAX_SCAN_DOCS - scannedCount;
      const batchSize = Math.min(SCAN_BATCH_SIZE, remainingScan);
      let query = eventId
        ? baseCol.where('eventId', '==', eventId).limit(batchSize)
        : baseCol.limit(batchSize);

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
        const item = { id: doc.id, ...doc.data() } as Record<string, unknown>;
        if (!matchesSubmissionFilter(item, submissionStatusFilter)) {
          continue;
        }
        if (matched.length < pageLimit) {
          matched.push(item);
          if (matched.length === pageLimit) {
            nextCursor = doc.id;
          }
        } else {
          // Confirmed at least one more matching record exists beyond this page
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

    const truncated = !exhausted && !hasMoreMatchesInBatch && scannedCount >= MAX_SCAN_DOCS;
    const hasMore = !exhausted && Boolean(nextCursor);
    res.status(200).json({
      ok: true,
      type,
      items: matched,
      hasMore,
      nextCursor: hasMore ? nextCursor : null,
      scannedCount,
      truncated,
    });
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

  if (ADMIN_ONLY_ACTIONS.includes(action) && !user.isAdmin) {
    sendError(res, 403, 'ADMIN_ONLY', 'Only admins can perform this action.');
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
        const teamPatch: Record<string, unknown> = {
          status: nextStatus,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        };
        if (note) {
          teamPatch.moderationNote = note;
        }
        tx.update(teamRef, teamPatch);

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
          metadata: { previousStatus: status, updatedStatus: nextStatus, hasNote: Boolean(note) },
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

        const sub = subSnap.data() as Record<string, unknown>;
        const prevFlagged = sub.flagged === true;
        const flagged = action === 'flagSubmission';
        const flagPatch: Record<string, unknown> = {
          flagged,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        };

        if (flagged) {
          const nextFlagNote = note || (typeof sub.flagNote === 'string' && sub.flagNote) || 'Flagged for organizer review';
          flagPatch.flagNote = nextFlagNote;
          flagPatch.moderationNote = nextFlagNote;
        } else {
          flagPatch.flagNote = null;
          if (note) {
            flagPatch.moderationNote = note;
          } else if (
            typeof sub.moderationNote === 'string' &&
            typeof sub.flagNote === 'string' &&
            sub.moderationNote === sub.flagNote
          ) {
            flagPatch.moderationNote = null;
          }
        }

        tx.update(subRef, flagPatch);

        writeAuditLogInTx(db, tx, {
          action: `moderation.${action}`,
          actor: user,
          targetType: 'submission',
          targetId,
          summary: `${flagged ? 'Flagged' : 'Unflagged'} submission "${targetId}"${note ? `: ${note}` : ''}`,
          metadata: {
            previousStatus: prevFlagged ? 'flagged' : 'clear',
            updatedStatus: flagged ? 'flagged' : 'clear',
            flagged,
            hasNote: Boolean(note),
          },
        });

        return {
          kind: 'ok',
          result: {
            action,
            targetId,
            flagged,
            submission: stripServerFields({ id: targetId, ...sub, ...flagPatch }),
          },
        };
      }

      if (action === 'lockSubmission' || action === 'unlockSubmission') {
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

        const sub = subSnap.data() as Record<string, unknown>;
        const wasLocked = sub.locked === true;
        const shouldLock = action === 'lockSubmission';
        const subStatus = getEffectiveSubmissionStatus(sub);
        const previousStatus = wasLocked ? 'locked' : subStatus;
        const updatedStatus = shouldLock ? 'locked' : subStatus;

        if (wasLocked === shouldLock) {
          return {
            kind: 'ok',
            result: {
              action,
              targetId,
              locked: shouldLock,
              submissionStatus: subStatus,
              alreadyInState: true,
              submission: stripServerFields({ id: targetId, ...sub }),
            },
          };
        }

        // Preserve existing flag/moderationNote; store lock & unlock notes separately.
        const lockPatch: Record<string, unknown> = {
          locked: shouldLock,
          lockedAt: shouldLock ? nowIso : null,
          lockedAtServer: shouldLock ? FieldValue.serverTimestamp() : null,
          lockedBy: shouldLock ? user.uid : null,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        };
        if (shouldLock && note) {
          lockPatch.lockNote = note;
        } else if (!shouldLock && note) {
          lockPatch.unlockNote = note;
        }

        tx.update(subRef, lockPatch);

        writeAuditLogInTx(db, tx, {
          action: `moderation.${action}`,
          actor: user,
          targetType: 'submission',
          targetId,
          summary: `${shouldLock ? 'Locked' : 'Unlocked'} submission "${targetId}" (${previousStatus} -> ${updatedStatus})${note ? `: ${note}` : ''}`,
          metadata: {
            previousStatus,
            updatedStatus,
            submissionStatus: subStatus,
            previousLocked: wasLocked,
            locked: shouldLock,
            hasNote: Boolean(note),
          },
        });

        return {
          kind: 'ok',
          result: {
            action,
            targetId,
            locked: shouldLock,
            submissionStatus: subStatus,
            submission: stripServerFields({ id: targetId, ...sub, ...lockPatch }),
          },
        };
      }

      if (action === 'reopenSubmission') {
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

        const sub = subSnap.data() as Record<string, unknown>;
        if (sub.locked === true) {
          return {
            kind: 'error',
            status: 409,
            code: 'SUBMISSION_LOCKED',
            message: 'This submission is locked. Unlock it first before reopening for corrections.',
          };
        }

        const previousSubmissionStatus = getEffectiveSubmissionStatus(sub);
        if (previousSubmissionStatus === 'draft') {
          return {
            kind: 'error',
            status: 409,
            code: 'NOT_FINALIZED',
            message: 'Only finalized submissions can be reopened.',
          };
        }

        const teamId = String(sub.teamId || '');
        const teamRef = teamId ? db.collection('teams').doc(teamId) : null;
        const teamSnap = teamRef ? await tx.get(teamRef) : null;

        // Preserve existing moderationNote/flagNote; store reopenNote separately.
        const reopenPatch: Record<string, unknown> = {
          submissionStatus: 'draft',
          finalizedAt: null,
          finalizedAtServer: null,
          reopened: true,
          reopenedAt: nowIso,
          reopenedAtServer: FieldValue.serverTimestamp(),
          reopenedBy: user.uid,
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        };
        if (note) {
          reopenPatch.reopenNote = note;
        }

        tx.update(subRef, reopenPatch);

        // Keep team roster protected (locked) while leader edits the reopened draft.
        if (teamRef && teamSnap?.exists) {
          const teamData = teamSnap.data() as Record<string, unknown>;
          if (teamData.status === 'submitted') {
            tx.update(teamRef, {
              status: 'locked',
              updatedAt: nowIso,
              updatedAtServer: FieldValue.serverTimestamp(),
            });
          }
        }

        writeAuditLogInTx(db, tx, {
          action: 'moderation.reopenSubmission',
          actor: user,
          targetType: 'submission',
          targetId,
          summary: `Reopened submission "${targetId}" (final -> reopened draft)${note ? `: ${note}` : ''}`,
          metadata: {
            previousStatus: 'final',
            updatedStatus: 'reopened',
            previousSubmissionStatus: 'final',
            updatedSubmissionStatus: 'draft',
            reopened: true,
            locked: false,
            hasNote: Boolean(note),
          },
        });

        return {
          kind: 'ok',
          result: {
            action,
            targetId,
            submissionStatus: 'draft',
            reopened: true,
            locked: false,
            submission: stripServerFields({ id: targetId, ...sub, ...reopenPatch }),
          },
        };
      }

      if (
        action === 'approveShowcase' ||
        action === 'revokeShowcase' ||
        action === 'featureSubmission' ||
        action === 'unfeatureSubmission'
      ) {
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
        const sub = subSnap.data() as Record<string, unknown>;
        const patch: Record<string, unknown> = {
          moderatedBy: user.uid,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        };

        if (action === 'approveShowcase') {
          if (getEffectiveSubmissionStatus(sub) !== 'final') {
            return { kind: 'error', status: 409, code: 'NOT_FINALIZED', message: 'Only finalized submissions can be published to the showcase.' };
          }
          if (sub.isPublic !== true) {
            return { kind: 'error', status: 409, code: 'NO_PUBLIC_CONSENT', message: 'Student has not opted in to public display (isPublic is false).' };
          }
          if (sub.flagged === true) {
            return { kind: 'error', status: 409, code: 'SUBMISSION_FLAGGED', message: 'Flagged submissions cannot be published to the showcase.' };
          }
          patch.showcaseApproved = true;
          patch.showcaseApprovedAt = nowIso;
        } else if (action === 'revokeShowcase') {
          patch.showcaseApproved = false;
          patch.featured = false;
        } else if (action === 'featureSubmission') {
          if (sub.showcaseApproved !== true) {
            return { kind: 'error', status: 409, code: 'NOT_SHOWCASE_APPROVED', message: 'Approve project for showcase before featuring it.' };
          }
          patch.featured = true;
        } else {
          patch.featured = false;
        }

        tx.update(subRef, patch);
        writeAuditLogInTx(db, tx, {
          action: `moderation.${action}`,
          actor: user,
          targetType: 'submission',
          targetId,
          summary: `${action} on submission "${targetId}"`,
          metadata: {
            previousStatus: sub.showcaseApproved === true ? 'showcase_approved' : 'private',
            updatedStatus: patch.showcaseApproved === true ? 'showcase_approved' : action === 'revokeShowcase' ? 'private' : patch.featured === true ? 'featured' : 'unfeatured',
          },
        });
        return {
          kind: 'ok',
          result: { action, targetId, submission: stripServerFields({ id: targetId, ...sub, ...patch }) },
        };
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
        metadata: {
          eventId,
          previousStatus: String(reg.status || ''),
          updatedStatus: 'cancelled',
        },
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
  res.setHeader('Cache-Control', 'no-store');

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
