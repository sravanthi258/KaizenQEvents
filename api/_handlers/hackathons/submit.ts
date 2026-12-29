// POST /api/hackathons/submit
// Leader-only hackathon project submission with strict `https://` URL validation,
// minimum team size check, and deadline enforcement inside an atomic Firestore transaction.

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
import {
  cleanMultilineText,
  cleanText,
  isPastDeadline,
  isValidTeamId,
  resolveTeamSizeLimits,
  validateHttpsUrl,
} from '../../_lib/validation.js';

type SubmitOutcome =
  | { kind: 'ok'; submission: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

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

  const teamId = body.teamId.trim();
  const title = cleanText(body.title, 100);
  const tagline = cleanText(body.tagline, 180);
  const description = cleanMultilineText(body.description, 3000);
  const track = cleanText(body.track, 80);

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

  const repoCheck = validateHttpsUrl(body.repoUrl, { required: true });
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

      // Read phase 2: still strictly before any writes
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
      if (memberUids.length < minSize) {
        return {
          kind: 'error',
          status: 400,
          code: 'TEAM_TOO_SMALL',
          message: `Your team needs at least ${minSize} member(s) to submit.`,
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

      const nowIso = new Date().toISOString();
      const existingSub = submissionSnap.exists
        ? (submissionSnap.data() as Record<string, unknown>)
        : null;

      const submissionDoc = {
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
          updatedAtServer: FieldValue.serverTimestamp(),
          ...(existingSub ? {} : { createdAtServer: FieldValue.serverTimestamp() }),
        },
        { merge: true }
      );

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

      return { kind: 'ok', submission: submissionDoc };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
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

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  await submitProjectHandler(req, res);
}
