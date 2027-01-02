// POST /api/teams/manage
// Leader- and member-controlled team lifecycle operations inside atomic Firestore transactions:
// `leave` | `removeMember` | `regenerateInvite` | `lockTeam` | `disband`.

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
import { generateServerInviteCode } from '../../_lib/ids.js';
import { isValidTeamId } from '../../_lib/validation.js';

type ManageAction = 'leave' | 'removeMember' | 'regenerateInvite' | 'lockTeam' | 'disband';

const ALLOWED_ACTIONS: ManageAction[] = [
  'leave',
  'removeMember',
  'regenerateInvite',
  'lockTeam',
  'disband',
];

type ManageOutcome =
  | { kind: 'ok'; data: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const manageTeamHandler = requireAuth(async (req, res, user) => {
  const body = readJsonBody<{
    teamId?: unknown;
    action?: unknown;
    targetUid?: unknown;
  }>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidTeamId(body.teamId)) {
    sendError(res, 400, 'INVALID_TEAM_ID', 'A valid teamId is required.');
    return;
  }

  const action = String(body.action || '') as ManageAction;
  if (!ALLOWED_ACTIONS.includes(action)) {
    sendError(res, 400, 'INVALID_ACTION', 'Unsupported team management action.');
    return;
  }

  const teamId = body.teamId.trim();
  const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';

  try {
    const db = getAdminDb();
    const teamRef = db.collection('teams').doc(teamId);

    const outcome = await db.runTransaction<ManageOutcome>(async (tx) => {
      // Read phase 1: load team
      const teamSnap = await tx.get(teamRef);
      if (!teamSnap.exists) {
        return { kind: 'error', status: 404, code: 'TEAM_NOT_FOUND', message: 'Team not found.' };
      }

      const team = teamSnap.data() as Record<string, unknown>;
      const eventId = String(team.eventId || '');
      const leaderUid = String(team.leaderUid || '');
      const status = String(team.status || 'forming');
      const inviteCode = String(team.inviteCode || '');
      const minSize = Number(team.minSize) || 1;
      const memberUids = Array.isArray(team.memberUids) ? (team.memberUids as string[]) : [];
      const members = Array.isArray(team.members) ? (team.members as Record<string, unknown>[]) : [];

      const isLeader = leaderUid === user.uid;
      const isMember = memberUids.includes(user.uid);

      if (!isMember && !user.isAdmin) {
        return {
          kind: 'error',
          status: 403,
          code: 'NOT_TEAM_MEMBER',
          message: 'You are not a member of this team.',
        };
      }

      const nowIso = new Date().toISOString();

      if (action === 'leave') {
        if (isLeader) {
          return {
            kind: 'error',
            status: 400,
            code: 'LEADER_CANNOT_LEAVE',
            message: 'Team leaders cannot leave. Disband the team instead.',
          };
        }
        if (status === 'submitted' || status === 'locked') {
          return {
            kind: 'error',
            status: 409,
            code: 'TEAM_LOCKED',
            message: 'Cannot leave a locked or submitted team.',
          };
        }

        const membershipRef = db.collection('teamMemberships').doc(`${eventId}_${user.uid}`);
        const submissionId =
          typeof team.submissionId === 'string' && team.submissionId
            ? team.submissionId
            : `${eventId}_${teamId}`;
        const submissionRef = db.collection('submissions').doc(submissionId);
        const [, submissionSnap] = await Promise.all([
          tx.get(membershipRef),
          tx.get(submissionRef),
        ]);

        if (submissionSnap.exists) {
          const subData = submissionSnap.data() as Record<string, unknown>;
          if (subData.locked === true) {
            return {
              kind: 'error',
              status: 409,
              code: 'SUBMISSION_LOCKED',
              message: 'Cannot leave a team while its submission is locked by an administrator.',
            };
          }
        }

        const nextMemberUids = memberUids.filter((id) => id !== user.uid);
        const nextMembers = members.filter((m) => String(m.uid || '') !== user.uid);

        tx.update(teamRef, {
          memberUids: nextMemberUids,
          members: nextMembers,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
        if (submissionSnap.exists) {
          tx.update(submissionRef, {
            memberUids: nextMemberUids,
            updatedAt: nowIso,
            updatedAtServer: FieldValue.serverTimestamp(),
          });
        }
        tx.delete(membershipRef);

        return { kind: 'ok', data: { action, teamId, leftUid: user.uid } };
      }

      // All remaining actions are strictly leader-only
      if (!isLeader) {
        return {
          kind: 'error',
          status: 403,
          code: 'LEADER_ONLY',
          message: 'Only the team leader can perform this action.',
        };
      }

      if (action === 'removeMember') {
        if (!targetUid || targetUid === leaderUid) {
          return {
            kind: 'error',
            status: 400,
            code: 'INVALID_TARGET',
            message: 'Specify a valid non-leader member to remove.',
          };
        }
        if (status === 'submitted' || status === 'locked') {
          return {
            kind: 'error',
            status: 409,
            code: 'TEAM_LOCKED',
            message: 'Cannot remove members from a locked or submitted team.',
          };
        }
        if (!memberUids.includes(targetUid)) {
          return {
            kind: 'error',
            status: 404,
            code: 'MEMBER_NOT_FOUND',
            message: 'Specified member is not in this team.',
          };
        }

        const targetMembershipRef = db.collection('teamMemberships').doc(`${eventId}_${targetUid}`);
        const submissionId =
          typeof team.submissionId === 'string' && team.submissionId
            ? team.submissionId
            : `${eventId}_${teamId}`;
        const submissionRef = db.collection('submissions').doc(submissionId);
        const [, submissionSnap] = await Promise.all([
          tx.get(targetMembershipRef),
          tx.get(submissionRef),
        ]);

        if (submissionSnap.exists) {
          const subData = submissionSnap.data() as Record<string, unknown>;
          if (subData.locked === true) {
            return {
              kind: 'error',
              status: 409,
              code: 'SUBMISSION_LOCKED',
              message: 'Cannot remove members while the submission is locked by an administrator.',
            };
          }
        }

        const nextMemberUids = memberUids.filter((id) => id !== targetUid);
        const nextMembers = members.filter((m) => String(m.uid || '') !== targetUid);

        tx.update(teamRef, {
          memberUids: nextMemberUids,
          members: nextMembers,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });
        if (submissionSnap.exists) {
          tx.update(submissionRef, {
            memberUids: nextMemberUids,
            updatedAt: nowIso,
            updatedAtServer: FieldValue.serverTimestamp(),
          });
        }
        tx.delete(targetMembershipRef);

        return {
          kind: 'ok',
          data: { action, teamId, removedUid: targetUid, memberUids: nextMemberUids, members: nextMembers },
        };
      }

      if (action === 'regenerateInvite') {
        if (status !== 'forming') {
          return {
            kind: 'error',
            status: 409,
            code: 'TEAM_NOT_FORMING',
            message: 'Invite codes can only be regenerated while a team is forming.',
          };
        }
        const newInviteCode = generateServerInviteCode();
        const oldInviteRef = inviteCode ? db.collection('teamInvites').doc(inviteCode) : null;
        const newInviteRef = db.collection('teamInvites').doc(newInviteCode);

        const [oldInviteSnap, newInviteSnap] = await Promise.all([
          oldInviteRef ? tx.get(oldInviteRef) : Promise.resolve(null),
          tx.get(newInviteRef),
        ]);

        if (newInviteSnap.exists) {
          return {
            kind: 'error',
            status: 503,
            code: 'INVITE_COLLISION_RETRY',
            message: 'Please retry regenerating the invite code.',
          };
        }

        if (oldInviteRef && oldInviteSnap?.exists) {
          tx.update(oldInviteRef, {
            active: false,
            revokedAt: FieldValue.serverTimestamp(),
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.set(newInviteRef, {
          inviteCode: newInviteCode,
          teamId,
          eventId,
          leaderUid,
          active: true,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });

        tx.update(teamRef, {
          inviteCode: newInviteCode,
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });

        return { kind: 'ok', data: { action, teamId, inviteCode: newInviteCode } };
      }

      if (action === 'lockTeam') {
        if (status !== 'forming') {
          return {
            kind: 'error',
            status: 409,
            code: 'TEAM_NOT_FORMING',
            message: 'Team is already locked or submitted.',
          };
        }
        if (memberUids.length < minSize) {
          return {
            kind: 'error',
            status: 400,
            code: 'TEAM_TOO_SMALL',
            message: `At least ${minSize} member(s) are required before locking this team.`,
          };
        }

        const inviteRef = inviteCode ? db.collection('teamInvites').doc(inviteCode) : null;
        const inviteSnap = inviteRef ? await tx.get(inviteRef) : null;

        if (inviteRef && inviteSnap?.exists) {
          tx.update(inviteRef, {
            active: false,
            updatedAt: FieldValue.serverTimestamp(),
          });
        }

        tx.update(teamRef, {
          status: 'locked',
          updatedAt: nowIso,
          updatedAtServer: FieldValue.serverTimestamp(),
        });

        return { kind: 'ok', data: { action, teamId, status: 'locked' } };
      }

      // action === 'disband'
      if (status === 'submitted') {
        return {
          kind: 'error',
          status: 409,
          code: 'TEAM_SUBMITTED',
          message: 'Submitted teams cannot be disbanded.',
        };
      }

      const inviteRef = inviteCode ? db.collection('teamInvites').doc(inviteCode) : null;
      const submissionId =
        typeof team.submissionId === 'string' && team.submissionId
          ? team.submissionId
          : `${eventId}_${teamId}`;
      const submissionRef = db.collection('submissions').doc(submissionId);
      const membershipRefs = memberUids.map((uid) =>
        db.collection('teamMemberships').doc(`${eventId}_${uid}`)
      );

      // Read all docs before executing checks/deletes
      const [inviteSnap, submissionSnap, ...membershipSnaps] = await Promise.all([
        inviteRef ? tx.get(inviteRef) : Promise.resolve(null),
        tx.get(submissionRef),
        ...membershipRefs.map((ref) => tx.get(ref)),
      ]);

      if (submissionSnap.exists) {
        const subData = submissionSnap.data() as Record<string, unknown>;
        if (subData.locked === true) {
          return {
            kind: 'error',
            status: 409,
            code: 'SUBMISSION_LOCKED',
            message: 'Cannot disband a team whose submission is locked by an administrator.',
          };
        }
        if (subData.submissionStatus !== 'draft') {
          return {
            kind: 'error',
            status: 409,
            code: 'SUBMISSION_FINALIZED',
            message: 'Cannot disband a team with a finalized submission.',
          };
        }
        return {
          kind: 'error',
          status: 409,
          code: 'SUBMISSION_EXISTS',
          message:
            'Cannot disband a team while a saved project draft exists. Contact an organizer or administrator to remove it first.',
        };
      }

      if (inviteRef && inviteSnap?.exists) {
        tx.delete(inviteRef);
      }
      membershipRefs.forEach((ref, idx) => {
        if (membershipSnaps[idx]?.exists) {
          tx.delete(ref);
        }
      });
      tx.delete(teamRef);

      return { kind: 'ok', data: { action, teamId, disbanded: true } };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    res.status(200).json({ ok: true, ...outcome.data });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (
      message.includes('Missing required server environment variable') ||
      message.includes('Invalid format for server environment variable')
    ) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Team service is not configured.');
      return;
    }
    sendError(res, 500, 'TEAM_MANAGE_FAILED', 'Unable to update team right now.');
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

  await manageTeamHandler(req, res);
}
