// GET /api/hackathons/teams?eventId=<id>[&scope=all&limit=50]
// Students receive ONLY their own team & submission for the event.
// Organizers/admins with `scope=all` receive a bounded list of teams & submissions.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { isValidEventId } from '../../_lib/validation.js';

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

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

const getTeamsHandler = requireAuth(async (req, res, user) => {
  const eventId = getQueryParam(req, 'eventId');
  const scope = getQueryParam(req, 'scope').toLowerCase();

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId query parameter is required.');
    return;
  }

  try {
    const db = getAdminDb();

    if (scope === 'all') {
      if (!user.isOrganizer) {
        sendError(
          res,
          403,
          'AUTH_FORBIDDEN',
          'Only organizers or admins can list all hackathon teams.'
        );
        return;
      }

      const rawLimit = Number(getQueryParam(req, 'limit'));
      const pageLimit =
        Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

      const [teamsSnap, subsSnap] = await Promise.all([
        db.collection('teams').where('eventId', '==', eventId).limit(pageLimit).get(),
        db.collection('submissions').where('eventId', '==', eventId).limit(pageLimit).get(),
      ]);

      const teams = teamsSnap.docs.map((d) => d.data());
      const submissions = subsSnap.docs.map((d) => d.data());

      res.status(200).json({ ok: true, scope: 'all', teams, submissions });
      return;
    }

    // Default student scope: return ONLY caller's own team & submission
    const membershipSnap = await db
      .collection('teamMemberships')
      .doc(`${eventId}_${user.uid}`)
      .get();

    if (!membershipSnap.exists) {
      res.status(200).json({ ok: true, scope: 'self', team: null, submission: null });
      return;
    }

    const membership = membershipSnap.data() as Record<string, unknown>;
    const teamId = String(membership.teamId || '');
    if (!teamId) {
      res.status(200).json({ ok: true, scope: 'self', team: null, submission: null });
      return;
    }

    const [teamSnap, subSnap] = await Promise.all([
      db.collection('teams').doc(teamId).get(),
      db.collection('submissions').doc(`${eventId}_${teamId}`).get(),
    ]);

    const teamData = teamSnap.exists ? (teamSnap.data() as Record<string, unknown>) : null;
    if (teamData && String(teamData.leaderUid || '') !== user.uid && !user.isOrganizer) {
      delete teamData.inviteCode;
    }

    const rawSubmission = subSnap.exists ? (subSnap.data() as Record<string, unknown>) : null;
    res.status(200).json({
      ok: true,
      scope: 'self',
      team: teamData,
      submission: rawSubmission ? sanitizeSubmissionForStudent(rawSubmission) : null,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAMS_FETCH_FAILED', 'Unable to fetch hackathon teams right now.');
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

  await getTeamsHandler(req, res);
}
