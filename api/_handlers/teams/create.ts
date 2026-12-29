// POST /api/teams/create
// Atomically creates a hackathon team, CSPRNG invite code, and single-team-per-event
// membership lock (`teamMemberships/{eventId}_{uid}`).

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
import { generateServerInviteCode, generateServerTeamId } from '../../_lib/ids.js';
import {
  cleanText,
  isHackathonEvent,
  isPastDeadline,
  isValidEventId,
  resolveTeamSizeLimits,
} from '../../_lib/validation.js';

type CreateTeamOutcome =
  | { kind: 'ok'; team: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const createTeamHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidEventId(body.eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId is required.');
    return;
  }

  const eventId = body.eventId.trim();
  const teamName = cleanText(body.teamName, 60);
  const track = cleanText(body.track, 80);
  const memberName =
    cleanText(body.memberName, 100) ||
    cleanText(user.claims.name, 100) ||
    (user.email ? user.email.split('@')[0] : 'Team Leader');

  if (teamName.length < 2) {
    sendError(res, 400, 'INVALID_TEAM_NAME', 'Team name must be between 2 and 60 characters.');
    return;
  }

  try {
    const db = getAdminDb();
    const teamId = generateServerTeamId();
    const inviteCode = generateServerInviteCode();
    const eventRef = db.collection('events').doc(eventId);
    const membershipRef = db.collection('teamMemberships').doc(`${eventId}_${user.uid}`);
    const teamRef = db.collection('teams').doc(teamId);
    const inviteRef = db.collection('teamInvites').doc(inviteCode);

    const outcome = await db.runTransaction<CreateTeamOutcome>(async (tx) => {
      // Strictly execute all reads before any writes
      const [eventSnap, membershipSnap, inviteSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(membershipRef),
        tx.get(inviteRef),
      ]);

      if (!eventSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'EVENT_NOT_FOUND',
          message: 'Hackathon event not found in database.',
        };
      }

      const eventData = eventSnap.data() as Record<string, unknown>;
      if (eventData.published !== true) {
        return {
          kind: 'error',
          status: 403,
          code: 'EVENT_NOT_PUBLISHED',
          message: 'This event is not currently published.',
        };
      }

      if (eventData.status !== 'Open') {
        return {
          kind: 'error',
          status: 409,
          code: 'EVENT_CLOSED',
          message: 'Team formation is closed for this event.',
        };
      }

      if (!isHackathonEvent(eventData)) {
        return {
          kind: 'error',
          status: 400,
          code: 'NOT_HACKATHON',
          message: 'Teams can only be created for hackathon events.',
        };
      }

      const cfg =
        eventData.hackathonConfig && typeof eventData.hackathonConfig === 'object'
          ? (eventData.hackathonConfig as Record<string, unknown>)
          : {};
      if (isPastDeadline(cfg.registrationDeadline)) {
        return {
          kind: 'error',
          status: 409,
          code: 'REGISTRATION_CLOSED',
          message: 'The team registration deadline for this hackathon has passed.',
        };
      }

      if (membershipSnap.exists) {
        return {
          kind: 'error',
          status: 409,
          code: 'ALREADY_IN_TEAM',
          message: 'You are already part of a team for this hackathon.',
        };
      }

      if (inviteSnap.exists) {
        return {
          kind: 'error',
          status: 503,
          code: 'INVITE_COLLISION_RETRY',
          message: 'Please retry creating your team.',
        };
      }

      const { minSize, maxSize, themes } = resolveTeamSizeLimits(eventData);
      if (themes.length > 0 && track && !themes.includes(track)) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_TRACK',
          message: 'Selected track is not valid for this hackathon.',
        };
      }

      const nowIso = new Date().toISOString();
      const eventTitle = String(eventData.title || eventId);
      const leaderMember = {
        uid: user.uid,
        displayName: memberName,
        email: (user.email || '').toLowerCase(),
        role: 'leader' as const,
        joinedAt: nowIso,
      };

      const teamDoc = {
        teamId,
        eventId,
        eventTitle,
        teamName,
        track: track || '',
        leaderUid: user.uid,
        memberUids: [user.uid],
        members: [leaderMember],
        minSize,
        maxSize,
        status: 'forming' as const,
        inviteCode,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      tx.set(teamRef, {
        ...teamDoc,
        createdAtServer: FieldValue.serverTimestamp(),
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      tx.set(inviteRef, {
        inviteCode,
        teamId,
        eventId,
        leaderUid: user.uid,
        active: true,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });

      tx.set(membershipRef, {
        uid: user.uid,
        eventId,
        teamId,
        role: 'leader',
        joinedAt: nowIso,
        createdAt: FieldValue.serverTimestamp(),
      });

      return { kind: 'ok', team: teamDoc };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(201).json({ ok: true, team: outcome.team });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAM_CREATE_FAILED', 'Unable to create team right now.');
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

  await createTeamHandler(req, res);
}
