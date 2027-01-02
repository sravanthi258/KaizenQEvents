// GET /api/teams/requests?eventId=<id>[&discover=true][&teamId=<id>]
// POST /api/teams/requests — atomic join-request approval workflow:
//   action: 'request' (student requests to join a forming team)
//   action: 'approve' (team leader approves pending request, enforces capacity & 1-team lock)
//   action: 'reject'  (team leader rejects pending request)
//   action: 'cancel'  (requester cancels own pending request)
// Instant invite-code joining (`/api/teams/join`) remains completely preserved.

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
import { recordMetric } from '../../_lib/telemetry.js';
import {
  cleanText,
  isPastDeadline,
  isValidEventId,
  isValidTeamId,
} from '../../_lib/validation.js';

type RequestAction = 'request' | 'approve' | 'reject' | 'cancel';
const ALLOWED_ACTIONS: RequestAction[] = ['request', 'approve', 'reject', 'cancel'];

function getQueryParam(req: VercelRequest, name: string): string {
  const raw = req.query?.[name];
  if (Array.isArray(raw)) return String(raw[0] || '').trim();
  return typeof raw === 'string' ? raw.trim() : '';
}

function isValidRequestId(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{6,160}$/.test(value.trim());
}

const getRequestsHandler = requireAuth(async (req, res, user) => {
  const eventId = getQueryParam(req, 'eventId');
  const discover = getQueryParam(req, 'discover').toLowerCase() === 'true';

  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid eventId query parameter is required.');
    return;
  }

  try {
    const db = getAdminDb();

    if (discover) {
      // Return safe, redacted list of forming teams (NO inviteCode, NO member emails/UIDs)
      const teamsSnap = await db
        .collection('teams')
        .where('eventId', '==', eventId)
        .where('status', '==', 'forming')
        .limit(100)
        .get();

      const openTeams = teamsSnap.docs
        .map((doc) => doc.data() as Record<string, unknown>)
        .map((t) => {
          const members = Array.isArray(t.members) ? (t.members as Record<string, unknown>[]) : [];
          const memberUids = Array.isArray(t.memberUids) ? (t.memberUids as string[]) : [];
          const leader = members.find((m) => m.role === 'leader') || members[0];
          const maxSize = Number(t.maxSize) || 4;
          const minSize = Number(t.minSize) || 1;
          return {
            teamId: String(t.teamId || ''),
            eventId: String(t.eventId || ''),
            teamName: String(t.teamName || ''),
            track: typeof t.track === 'string' ? t.track : '',
            leaderName: leader && typeof leader.displayName === 'string' ? leader.displayName : 'Team Leader',
            memberCount: memberUids.length,
            minSize,
            maxSize,
            isFull: memberUids.length >= maxSize,
          };
        })
        .filter((t) => t.teamId && t.teamName);

      res.status(200).json({ ok: true, openTeams });
      return;
    }

    // Fetch caller's own outgoing requests and (if leader) incoming pending requests
    const [outgoingSnap, incomingSnap] = await Promise.all([
      db
        .collection('teamJoinRequests')
        .where('eventId', '==', eventId)
        .where('requesterUid', '==', user.uid)
        .limit(50)
        .get(),
      db
        .collection('teamJoinRequests')
        .where('eventId', '==', eventId)
        .where('leaderUid', '==', user.uid)
        .limit(50)
        .get(),
    ]);

    const sanitize = (doc: FirebaseFirestore.QueryDocumentSnapshot) => {
      const d = doc.data() as Record<string, unknown>;
      return {
        requestId: doc.id,
        teamId: String(d.teamId || ''),
        teamName: String(d.teamName || ''),
        eventId: String(d.eventId || ''),
        requesterUid: String(d.requesterUid || ''),
        requesterName: String(d.requesterName || 'Student'),
        requesterEmail: String(d.requesterEmail || ''),
        message: typeof d.message === 'string' ? d.message : '',
        status: String(d.status || 'pending'),
        createdAt: typeof d.createdAt === 'string' ? d.createdAt : '',
        reviewedAt: typeof d.reviewedAt === 'string' ? d.reviewedAt : '',
      };
    };

    const outgoing = outgoingSnap.docs.map(sanitize).sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'));
    const incoming = incomingSnap.docs
      .map(sanitize)
      .filter((r) => r.status === 'pending')
      .sort((a, b) => Date.parse(b.createdAt || '0') - Date.parse(a.createdAt || '0'));

    res.status(200).json({ ok: true, outgoing, incoming });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team request service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAM_REQUESTS_FETCH_FAILED', 'Unable to load team join requests.');
  }
});

type TxOutcome =
  | { kind: 'ok'; status: number; data: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const mutateRequestHandler = requireAuth(async (req, res, user) => {
  if (!enforceRateLimit(req, res, { name: 'team_requests', limit: 20, windowMs: 60_000, uid: user.uid })) {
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

  const action = String(body.action || '') as RequestAction;
  if (!ALLOWED_ACTIONS.includes(action)) {
    sendError(res, 400, 'INVALID_ACTION', 'Unsupported join-request action.');
    return;
  }

  try {
    const db = getAdminDb();

    if (action === 'request') {
      if (!isValidTeamId(body.teamId)) {
        sendError(res, 400, 'INVALID_TEAM_ID', 'A valid teamId is required.');
        return;
      }
      const teamId = body.teamId.trim();
      const message = cleanText(body.message, 280);
      const requesterName =
        cleanText(body.memberName, 100) ||
        cleanText(user.claims.name, 100) ||
        (user.email ? user.email.split('@')[0] : 'Student');

      const requestId = `${teamId}_${user.uid}`;
      const teamRef = db.collection('teams').doc(teamId);
      const requestRef = db.collection('teamJoinRequests').doc(requestId);

      const outcome = await db.runTransaction<TxOutcome>(async (tx) => {
        const [teamSnap, reqSnap] = await Promise.all([tx.get(teamRef), tx.get(requestRef)]);
        if (!teamSnap.exists) {
          return { kind: 'error', status: 404, code: 'TEAM_NOT_FOUND', message: 'Team not found.' };
        }
        const team = teamSnap.data() as Record<string, unknown>;
        const eventId = String(team.eventId || '');
        const maxSize = Number(team.maxSize) || 4;
        const memberUids = Array.isArray(team.memberUids) ? (team.memberUids as string[]) : [];

        // Second read phase (still strictly before writes)
        const eventRef = db.collection('events').doc(eventId);
        const membershipRef = db.collection('teamMemberships').doc(`${eventId}_${user.uid}`);
        const [eventSnap, membershipSnap] = await Promise.all([
          tx.get(eventRef),
          tx.get(membershipRef),
        ]);

        if (!eventSnap.exists) {
          return { kind: 'error', status: 404, code: 'EVENT_NOT_FOUND', message: 'Event not found.' };
        }
        const eventData = eventSnap.data() as Record<string, unknown>;
        if (eventData.status !== 'Open') {
          return { kind: 'error', status: 409, code: 'EVENT_CLOSED', message: 'Registrations are closed for this hackathon.' };
        }
        const hc = (eventData.hackathonConfig || {}) as Record<string, unknown>;
        if (isPastDeadline(hc.registrationDeadline)) {
          return { kind: 'error', status: 409, code: 'DEADLINE_PASSED', message: 'Team registration deadline has passed.' };
        }
        if (team.status !== 'forming') {
          return { kind: 'error', status: 409, code: 'TEAM_LOCKED', message: 'This team is no longer accepting new members.' };
        }
        if (membershipSnap.exists || memberUids.includes(user.uid)) {
          return {
            kind: 'error',
            status: 409,
            code: 'ALREADY_IN_TEAM',
            message: 'You are already in a team for this hackathon.',
          };
        }
        if (memberUids.length >= maxSize) {
          return { kind: 'error', status: 409, code: 'TEAM_FULL', message: 'This team has reached maximum capacity.' };
        }
        if (reqSnap.exists) {
          const existing = reqSnap.data() as Record<string, unknown>;
          if (existing.status === 'pending') {
            return {
              kind: 'error',
              status: 409,
              code: 'DUPLICATE_REQUEST',
              message: 'You already have a pending join request for this team.',
            };
          }
          if (existing.status === 'approved') {
            return {
              kind: 'error',
              status: 409,
              code: 'ALREADY_IN_TEAM',
              message: 'Your request to join this team was already approved.',
            };
          }
        }

        const nowIso = new Date().toISOString();
        const requestData: Record<string, unknown> = {
          requestId,
          teamId,
          teamName: String(team.teamName || ''),
          eventId,
          leaderUid: String(team.leaderUid || ''),
          requesterUid: user.uid,
          requesterName,
          requesterEmail: (user.email || '').toLowerCase(),
          message,
          status: 'pending',
          createdAt: nowIso,
          updatedAt: nowIso,
          createdAtServer: FieldValue.serverTimestamp(),
          updatedAtServer: FieldValue.serverTimestamp(),
        };

        tx.set(requestRef, requestData);
        return { kind: 'ok', status: 201, data: { request: requestData } };
      });

      if (outcome.kind === 'error') {
        sendError(res, outcome.status, outcome.code, outcome.message);
        return;
      }
      const reqObj = outcome.data.request as Record<string, unknown> | undefined;
      if (reqObj?.leaderUid && reqObj.leaderUid !== user.uid) {
        void sendInAppNotification(db, {
          uid: String(reqObj.leaderUid),
          title: `New team join request`,
          message: `${String(reqObj.requesterName || 'A student')} requested to join ${String(reqObj.teamName || 'your team')}.`,
          category: 'team',
          link: `/events/${String(reqObj.eventId || '')}/team`,
        });
      }
      res.status(outcome.status).json({ ok: true, action, ...outcome.data });
      return;
    }

    // approve | reject | cancel require valid requestId
    if (!isValidRequestId(body.requestId)) {
      sendError(res, 400, 'INVALID_REQUEST_ID', 'A valid requestId is required.');
      return;
    }
    const requestId = body.requestId.trim();
    const requestRef = db.collection('teamJoinRequests').doc(requestId);

    const outcome = await db.runTransaction<TxOutcome>(async (tx) => {
      const reqSnap = await tx.get(requestRef);
      if (!reqSnap.exists) {
        return { kind: 'error', status: 404, code: 'REQUEST_NOT_FOUND', message: 'Join request not found.' };
      }
      const reqData = reqSnap.data() as Record<string, unknown>;
      const teamId = String(reqData.teamId || '');
      const eventId = String(reqData.eventId || '');
      const requesterUid = String(reqData.requesterUid || '');
      const leaderUid = String(reqData.leaderUid || '');

      if (reqData.status !== 'pending') {
        return {
          kind: 'error',
          status: 409,
          code: 'REQUEST_NOT_PENDING',
          message: `This request has already been ${String(reqData.status)}.`,
        };
      }

      const nowIso = new Date().toISOString();

      if (action === 'cancel') {
        if (requesterUid !== user.uid) {
          return {
            kind: 'error',
            status: 403,
            code: 'AUTH_FORBIDDEN',
            message: 'You can only cancel your own join request.',
          };
        }
        tx.update(requestRef, {
          status: 'cancelled',
          reviewedAt: nowIso,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
        return { kind: 'ok', status: 200, data: { requestId, status: 'cancelled' } };
      }

      // Leader-only actions: approve / reject
      const teamRef = db.collection('teams').doc(teamId);
      const eventRef = db.collection('events').doc(eventId);
      const membershipRef = db.collection('teamMemberships').doc(`${eventId}_${requesterUid}`);
      const submissionRef = db.collection('submissions').doc(`${eventId}_${teamId}`);

      const [teamSnap, eventSnap, membershipSnap, submissionSnap] = await Promise.all([
        tx.get(teamRef),
        tx.get(eventRef),
        tx.get(membershipRef),
        tx.get(submissionRef),
      ]);

      if (!teamSnap.exists) {
        return { kind: 'error', status: 404, code: 'TEAM_NOT_FOUND', message: 'Team no longer exists.' };
      }
      const team = teamSnap.data() as Record<string, unknown>;
      const actualLeaderUid = String(team.leaderUid || leaderUid);

      if (actualLeaderUid !== user.uid && !user.isAdmin) {
        return {
          kind: 'error',
          status: 403,
          code: 'LEADER_ONLY',
          message: 'Only the team leader can approve or reject join requests.',
        };
      }

      if (action === 'reject') {
        tx.update(requestRef, {
          status: 'rejected',
          reviewedBy: user.uid,
          reviewedAt: nowIso,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
        return { kind: 'ok', status: 200, data: { requestId, status: 'rejected' } };
      }

      // action === 'approve'
      if (!eventSnap.exists) {
        return { kind: 'error', status: 404, code: 'EVENT_NOT_FOUND', message: 'Event not found.' };
      }
      const eventData = eventSnap.data() as Record<string, unknown>;
      const hc = (eventData.hackathonConfig || {}) as Record<string, unknown>;
      if (isPastDeadline(hc.registrationDeadline)) {
        return { kind: 'error', status: 409, code: 'DEADLINE_PASSED', message: 'Team registration deadline has passed.' };
      }
      if (team.status !== 'forming') {
        return { kind: 'error', status: 409, code: 'TEAM_LOCKED', message: 'Cannot add members after team is locked or submitted.' };
      }

      const existingSub = submissionSnap.exists
        ? (submissionSnap.data() as Record<string, unknown>)
        : null;
      if (existingSub?.locked === true) {
        return {
          kind: 'error',
          status: 409,
          code: 'SUBMISSION_LOCKED',
          message: 'Cannot approve join request while the team\'s submission is locked by an administrator.',
        };
      }

      const memberUids = Array.isArray(team.memberUids) ? (team.memberUids as string[]) : [];
      const members = Array.isArray(team.members) ? (team.members as Record<string, unknown>[]) : [];
      const maxSize = Number(team.maxSize) || 4;

      if (membershipSnap.exists || memberUids.includes(requesterUid)) {
        return {
          kind: 'error',
          status: 409,
          code: 'ALREADY_IN_TEAM',
          message: 'This student is already a member of a team for this hackathon.',
        };
      }
      if (memberUids.length >= maxSize) {
        return {
          kind: 'error',
          status: 409,
          code: 'TEAM_FULL',
          message: `Team is already at maximum capacity (${maxSize} members).`,
        };
      }

      const newMember = {
        uid: requesterUid,
        displayName: String(reqData.requesterName || 'Team Member'),
        email: String(reqData.requesterEmail || ''),
        role: 'member',
        joinedAt: nowIso,
      };

      const nextMemberUids = [...memberUids, requesterUid];
      const nextMembers = [...members, newMember];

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
        eventId,
        uid: requesterUid,
        teamId,
        role: 'member',
        joinedAt: nowIso,
        createdAtServer: FieldValue.serverTimestamp(),
      });
      tx.update(requestRef, {
        status: 'approved',
        reviewedBy: user.uid,
        reviewedAt: nowIso,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      });

      return {
        kind: 'ok',
        status: 200,
        data: {
          requestId,
          status: 'approved',
          teamId,
          memberCount: nextMemberUids.length,
        },
      };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }
    res.status(outcome.status).json({ ok: true, action, ...outcome.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team request service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAM_REQUEST_ACTION_FAILED', 'Unable to process join request right now.');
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
    await getRequestsHandler(req, res);
    return;
  }
  await mutateRequestHandler(req, res);
}
