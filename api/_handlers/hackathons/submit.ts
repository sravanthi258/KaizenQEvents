// POST /api/hackathons/submit
// Leader-only hackathon project submission (Draft & Final workflow) with strict `https://` URL validation,
// minimum team size check on finalization, server-side deadline enforcement, admin lock & finalization guards,
// and opt-in public visibility flag (default false; no public exposure in Stage 2A).

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { sendBulkNotifications } from '../../_lib/notifications.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import {
  cleanMultilineText,
  cleanText,
  isPastDeadline,
  isValidTeamId,
  resolveTeamSizeLimits,
  validateHttpsUrl,
} from '../../_lib/validation.js';

type SubmissionStatus = 'draft' | 'final';

type SubmitOutcome =
  | { kind: 'ok'; submission: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

/**
 * Strip internal moderation/admin fields before returning a submission record to students.
 */
function sanitizeSubmissionForStudent(raw: Record<string, unknown>): Record<string, unknown> {
  const safe = { ...raw };
  delete safe.moderationNote;
  delete safe.flagNote;
  delete safe.lockNote;
  delete safe.unlockNote;
  delete safe.moderatedBy;
  delete safe.lockedBy;
  delete safe.reopenedBy;
  delete safe.reopenNote;
  delete safe.createdAtServer;
  delete safe.updatedAtServer;
  delete safe.finalizedAtServer;
  delete safe.lockedAtServer;
  delete safe.reopenedAtServer;
  return safe;
}

function resolveExistingStatus(existing: Record<string, unknown> | null): SubmissionStatus | null {
  if (!existing) return null;
  return existing.submissionStatus === 'draft' ? 'draft' : 'final';
}

const submitProjectHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidTeamId(body.teamId)) {
    sendError(res, 400, 'INVALID_TEAM_ID', 'A valid teamId is required.');
    return;
  }

  // Default ONLY genuinely omitted status (undefined/null) to 'final' so legacy clients stay strict.
  let targetStatus: SubmissionStatus;
  if (body.submissionStatus === undefined || body.submissionStatus === null) {
    targetStatus = 'final';
  } else if (typeof body.submissionStatus !== 'string') {
    sendError(
      res,
      400,
      'INVALID_SUBMISSION_STATUS',
      'submissionStatus must be either "draft" or "final".'
    );
    return;
  } else {
    const normalizedStatus = body.submissionStatus.trim().toLowerCase();
    if (normalizedStatus !== 'draft' && normalizedStatus !== 'final') {
      sendError(
        res,
        400,
        'INVALID_SUBMISSION_STATUS',
        'submissionStatus must be either "draft" or "final".'
      );
      return;
    }
    targetStatus = normalizedStatus;
  }
  const isDraft = targetStatus === 'draft';

  if (body.isPublic !== undefined && typeof body.isPublic !== 'boolean') {
    sendError(res, 400, 'INVALID_VISIBILITY', 'isPublic must be a boolean value.');
    return;
  }

  const teamId = body.teamId.trim();
  const title = cleanText(body.title, 100);
  const tagline = cleanText(body.tagline, 180);
  const description = cleanMultilineText(body.description, 3000);
  const track = cleanText(body.track, 80);

  if (!isDraft) {
    if (title.length < 3) {
      sendError(res, 400, 'INVALID_TITLE', 'Project title must be at least 3 characters.');
      return;
    }
    if (tagline.length < 5) {
      sendError(res, 400, 'INVALID_TAGLINE', 'Project tagline must be at least 5 characters.');
      return;
    }
    if (description.length < 20) {
      sendError(res, 400, 'INVALID_DESCRIPTION', 'Project description must be at least 20 characters.');
      return;
    }
  }

  const repoCheck = validateHttpsUrl(body.repoUrl, { required: !isDraft });
  if (!repoCheck.ok) {
    sendError(res, 400, 'INVALID_REPO_URL', `Repository URL invalid: ${repoCheck.reason}`);
    return;
  }

  const demoCheck = validateHttpsUrl(body.demoUrl);
  if (!demoCheck.ok) {
    sendError(res, 400, 'INVALID_DEMO_URL', `Demo URL invalid: ${demoCheck.reason}`);
    return;
  }

  const videoCheck = validateHttpsUrl(body.videoUrl);
  if (!videoCheck.ok) {
    sendError(res, 400, 'INVALID_VIDEO_URL', `Video URL invalid: ${videoCheck.reason}`);
    return;
  }

  const deckCheck = validateHttpsUrl(body.deckUrl);
  if (!deckCheck.ok) {
    sendError(res, 400, 'INVALID_DECK_URL', `Deck URL invalid: ${deckCheck.reason}`);
    return;
  }

  const imageCheck = validateHttpsUrl(body.imageUrl);
  if (!imageCheck.ok) {
    sendError(res, 400, 'INVALID_IMAGE_URL', `Project image URL invalid: ${imageCheck.reason}`);
    return;
  }

  const techStack = Array.isArray(body.techStack)
    ? body.techStack
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => cleanText(t, 40))
        .slice(0, 12)
    : undefined;

  try {
    const db = getAdminDb();
    const teamRef = db.collection('teams').doc(teamId);

    const outcome = await db.runTransaction<SubmitOutcome>(async (tx) => {
      // Read phase 1: load team
      const teamSnap = await tx.get(teamRef);
      if (!teamSnap.exists) {
        return { kind: 'error', status: 404, code: 'TEAM_NOT_FOUND', message: 'Team not found.' };
      }

      const team = teamSnap.data() as Record<string, unknown>;
      if (String(team.leaderUid || '') !== user.uid) {
        return {
          kind: 'error',
          status: 403,
          code: 'LEADER_ONLY',
          message: 'Only the team leader can submit or update the hackathon project.',
        };
      }

      const eventId = String(team.eventId || '');
      const submissionId = `${eventId}_${teamId}`;
      const inviteCode = String(team.inviteCode || '');

      // Read phase 2: strictly before any writes
      const eventRef = db.collection('events').doc(eventId);
      const submissionRef = db.collection('submissions').doc(submissionId);
      const inviteRef = inviteCode ? db.collection('teamInvites').doc(inviteCode) : null;

      const [eventSnap, submissionSnap, inviteSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(submissionRef),
        inviteRef ? tx.get(inviteRef) : Promise.resolve(null),
      ]);

      if (!eventSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'EVENT_NOT_FOUND',
          message: 'Associated hackathon event not found.',
        };
      }

      const eventData = eventSnap.data() as Record<string, unknown>;
      if (eventData.published !== true) {
        return {
          kind: 'error',
          status: 403,
          code: 'EVENT_NOT_PUBLISHED',
          message: 'This hackathon is not accepting submissions.',
        };
      }

      const existingSub = submissionSnap.exists
        ? (submissionSnap.data() as Record<string, unknown>)
        : null;

      // Authoritative state guards: admin lock & finalization lock cannot be bypassed via API.
      if (existingSub?.locked === true) {
        return {
          kind: 'error',
          status: 409,
          code: 'SUBMISSION_LOCKED',
          message: 'This submission has been locked by an administrator and cannot be modified.',
        };
      }

      const existingStatus = resolveExistingStatus(existingSub);
      if (existingStatus === 'final') {
        return {
          kind: 'error',
          status: 409,
          code: 'SUBMISSION_FINALIZED',
          message: 'This submission has already been finalized and cannot be edited.',
        };
      }

      const cfg =
        eventData.hackathonConfig && typeof eventData.hackathonConfig === 'object'
          ? (eventData.hackathonConfig as Record<string, unknown>)
          : {};
      if (isPastDeadline(cfg.submissionDeadline)) {
        return {
          kind: 'error',
          status: 409,
          code: 'DEADLINE_PASSED',
          message: 'The project submission deadline has passed.',
        };
      }

      const { minSize, themes } = resolveTeamSizeLimits(eventData);
      const memberUids = Array.isArray(team.memberUids) ? (team.memberUids as string[]) : [];
      if (!isDraft && memberUids.length < minSize) {
        return {
          kind: 'error',
          status: 400,
          code: 'TEAM_TOO_SMALL',
          message: `Your team needs at least ${minSize} member(s) to finalize your submission.`,
        };
      }

      const resolvedTrack = track || String(team.track || '');
      if (themes.length > 0 && resolvedTrack && !themes.includes(resolvedTrack)) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_TRACK',
          message: 'Selected track is not valid for this hackathon.',
        };
      }

      const resolvedIsPublic =
        body.isPublic !== undefined
          ? body.isPublic === true
          : existingSub?.isPublic === true;

      const nowIso = new Date().toISOString();

      const submissionDoc: Record<string, unknown> = {
        submissionId,
        eventId,
        teamId,
        teamName: String(team.teamName || ''),
        leaderUid: user.uid,
        memberUids,
        title,
        tagline,
        description,
        track: resolvedTrack,
        repoUrl: repoCheck.url,
        demoUrl: demoCheck.url,
        videoUrl: videoCheck.url,
        deckUrl: deckCheck.url,
        imageUrl: imageCheck.url || (typeof existingSub?.imageUrl === 'string' ? existingSub.imageUrl : ''),
        techStack:
          techStack !== undefined
            ? techStack
            : Array.isArray(existingSub?.techStack)
              ? existingSub.techStack
              : [],
        submissionStatus: targetStatus,
        isPublic: resolvedIsPublic,
        locked: existingSub?.locked === true,
        reopened: isDraft ? existingSub?.reopened === true : false,
        reopenedAt: typeof existingSub?.reopenedAt === 'string' ? existingSub.reopenedAt : null,
        finalizedAt: isDraft ? null : nowIso,
        submittedAt:
          existingSub && typeof existingSub.submittedAt === 'string'
            ? existingSub.submittedAt
            : nowIso,
        updatedAt: nowIso,
      };

      // Write phase
      tx.set(
        submissionRef,
        {
          ...submissionDoc,
          finalizedAtServer: isDraft ? null : FieldValue.serverTimestamp(),
          updatedAtServer: FieldValue.serverTimestamp(),
          ...(existingSub ? {} : { createdAtServer: FieldValue.serverTimestamp() }),
        },
        { merge: true }
      );

      if (isDraft) {
        tx.update(teamRef, {
          submissionId,
          track: resolvedTrack,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
      } else {
        tx.update(teamRef, {
          status: 'submitted',
          submissionId,
          track: resolvedTrack,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });

        if (inviteRef && inviteSnap?.exists) {
          tx.update(inviteRef, {
            active: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
      }

      return { kind: 'ok', submission: sanitizeSubmissionForStudent(submissionDoc) };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    if (outcome.submission.submissionStatus === 'final') {
      const recipients = Array.isArray(outcome.submission.memberUids)
        ? (outcome.submission.memberUids as string[])
        : [user.uid];
      void sendBulkNotifications(
        db,
        recipients.map((uid) => ({
          uid,
          title: `Project submitted: ${String(outcome.submission.title || 'Hackathon Project')}`,
          message: `Your team's final submission has been recorded for ${String(outcome.submission.eventId || '')}.`,
          category: 'deadline' as const,
          link: `/events/${String(outcome.submission.eventId || '')}/team`,
        }))
      );
    }

    res.status(200).json({ ok: true, submission: outcome.submission });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Submission service is not configured.');
      return;
    }
    sendError(res, 500, 'SUBMISSION_FAILED', 'Unable to save project submission right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  await submitProjectHandler(req, res);
}
