// POST /api/teams/join
// Trusted server-side team joining via invite code.
// Browser self-join is blocked in `firestore.rules`; all joins run inside this atomic transaction.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { requireAuth } from '../../_lib/authMiddleware.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { sendInAppNotification } from '../../_lib/notifications.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { enforceRateLimit, isHoneypotTriggered } from '../../_lib/rateLimit.js';
import { attachRequestId, recordMetric } from '../../_lib/telemetry.js';
import {
  cleanText,
  isPastDeadline,
  isValidInviteCode,
  normalizeInviteCode,
} from '../../_lib/validation.js';

type JoinTeamOutcome =
  | { kind: 'ok'; team: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const joinTeamHandler = requireAuth(async (req, res, user) => {
  if (!enforceRateLimit(req, res, { name: 'team_join', limit: 15, windowMs: 60_000, uid: user.uid })) {
    return;
  }
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }
  if (isHoneypotTriggered(body)) {
    recordMetric('botBlocked');
    sendError(res, 400, 'INVALID_REQUEST', 'Request rejected.');
    return;
  }

  const inviteCode = normalizeInviteCode(body.inviteCode);
  if (!isValidInviteCode(inviteCode)) {
    sendError(res, 400, 'INVALID_INVITE_CODE', 'Please enter a valid team invite code.');
    return;
  }

  const memberName =
    cleanText(body.memberName, 100) ||
    cleanText(user.claims.name, 100) ||
    (user.email ? user.email.split('@')[0] : 'Team Member');

  try {
    const db = getAdminDb();
    const inviteRef = db.collection('teamInvites').doc(inviteCode);

    const outcome = await db.runTransaction<JoinTeamOutcome>(async (tx) => {
      // Read phase 1: resolve invite code to eventId & teamId
      const inviteSnap = await tx.get(inviteRef);
      if (!inviteSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'INVALID_INVITE',
          message: 'Invite code not found or has been revoked.',
        };
      }

      const invite = inviteSnap.data() as Record<string, unknown>;
      if (invite.active !== true) {
        return {
          kind: 'error',
          status: 409,
          code: 'INVITE_INACTIVE',
          message: 'This invite code is no longer active.',
        };
      }

      const teamId = String(invite.teamId || '');
      const eventId = String(invite.eventId || '');
      if (!teamId || !eventId) {
        return {
          kind: 'error',
          status: 404,
          code: 'INVALID_INVITE',
          message: 'Invite code configuration is invalid.',
        };
      }

      // Read phase 2: still strictly before any writes
      const eventRef = db.collection('events').doc(eventId);
      const teamRef = db.collection('teams').doc(teamId);
      const membershipRef = db.collection('teamMemberships').doc(`${eventId}_${user.uid}`);
      const submissionRef = db.collection('submissions').doc(`${eventId}_${teamId}`);

      const [eventSnap, teamSnap, membershipSnap, submissionSnap] = await Promise.all([
        tx.get(eventRef),
        tx.get(teamRef),
        tx.get(membershipRef),
        tx.get(submissionRef),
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
          message: 'This event is not currently published.',
        };
      }

      if (eventData.status !== 'Open') {
        return {
          kind: 'error',
          status: 409,
          code: 'EVENT_CLOSED',
          message: 'Team formation is closed for this hackathon.',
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

      if (!teamSnap.exists) {
        return {
          kind: 'error',
          status: 404,
          code: 'TEAM_NOT_FOUND',
          message: 'Team no longer exists.',
        };
      }

      const team = teamSnap.data() as Record<string, unknown>;
      if (team.status !== 'forming') {
        return {
          kind: 'error',
          status: 409,
          code: 'TEAM_NOT_ACCEPTING',
          message: 'This team is locked or already submitted and cannot accept new members.',
        };
      }

      const existingSub = submissionSnap.exists
        ? (submissionSnap.data() as Record<string, unknown>)
        : null;
      if (existingSub?.locked === true) {
        return {
          kind: 'error',
          status: 409,
          code: 'SUBMISSION_LOCKED',
          message: 'Cannot join a team while its submission is locked by an administrator.',
        };
      }

      const memberUids = Array.isArray(team.memberUids)
        ? (team.memberUids as string[])
        : [];
      const members = Array.isArray(team.members)
        ? (team.members as Record<string, unknown>[])
        : [];

      if (memberUids.includes(user.uid)) {
        return {
          kind: 'error',
          status: 409,
          code: 'ALREADY_MEMBER',
          message: 'You are already a member of this team.',
        };
      }

      if (membershipSnap.exists) {
        return {
          kind: 'error',
          status: 409,
          code: 'ALREADY_IN_TEAM',
          message: 'You are already part of another team for this hackathon.',
        };
      }

      const maxSize = Number(team.maxSize) || 4;
      if (memberUids.length >= maxSize) {
        return {
          kind: 'error',
          status: 409,
          code: 'TEAM_FULL',
          message: `This team has reached its maximum size of ${maxSize} members.`,
        };
      }

      const nowIso = new Date().toISOString();
      const newMember = {
        uid: user.uid,
        displayName: memberName,
        email: (user.email || '').toLowerCase(),
        role: 'member' as const,
        joinedAt: nowIso,
      };

      const nextMemberUids = [...memberUids, user.uid];
      const nextMembers = [...members, newMember];

      // Write phase
      tx.update(teamRef, {
        memberUids: nextMemberUids,
        members: nextMembers,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      if (existingSub && existingSub.submissionStatus === 'draft') {
        tx.update(submissionRef, {
          memberUids: nextMemberUids,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
      }

      tx.set(membershipRef, {
        uid: user.uid,
        eventId,
        teamId,
        role: 'member',
        joinedAt: nowIso,
        createdAt: FieldValue.serverTimestamp(),
      });

      return {
        kind: 'ok',
        team: {
          teamId,
          eventId,
          eventTitle: team.eventTitle,
          teamName: team.teamName,
          track: team.track || '',
          leaderUid: team.leaderUid,
          memberUids: nextMemberUids,
          members: nextMembers,
          minSize: Number(team.minSize) || 1,
          maxSize,
          status: team.status,
          createdAt: team.createdAt,
          updatedAt: nowIso,
        },
      };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    // Best-effort Stage 4 in-app notification to team leader
    if (outcome.team.leaderUid && outcome.team.leaderUid !== user.uid) {
      void sendInAppNotification(db, {
        uid: String(outcome.team.leaderUid),
        title: `New member joined ${String(outcome.team.teamName || 'your team')}`,
        message: `${memberName} joined your team using the invite code.`,
        category: 'team',
        link: `/events/${String(outcome.team.eventId || '')}/team`,
      });
    }

    res.status(200).json({ ok: true, team: outcome.team });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAM_JOIN_FAILED', 'Unable to join team right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  attachRequestId(req, res);

  if (handleCors(req, res, ['POST'])) {
    return;
  }

  if (!requireMethod(req, res, ['POST'])) {
    return;
  }

  await joinTeamHandler(req, res);
}
