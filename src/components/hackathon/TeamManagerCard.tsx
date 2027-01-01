import React, { useState } from 'react';
import {
  Users, Crown, Copy, Check, RefreshCw, Lock, LogOut,
  Trash2, UserMinus, AlertCircle, UserPlus, CheckCircle2, XCircle, Send,
} from 'lucide-react';
import type { Event, OpenTeamSummary, TeamJoinRequest, TeamRecord } from '../../types';
import { Button } from '../ui';
import { teamService } from '../../services/teamService';

interface TeamManagerCardProps {
  event: Event;
  team: TeamRecord | null;
  openTeams?: OpenTeamSummary[];
  outgoingRequests?: TeamJoinRequest[];
  incomingRequests?: TeamJoinRequest[];
  currentUid: string;
  defaultDisplayName: string;
  onRefresh: () => Promise<void>;
}

const STATUS_BADGE: Record<string, string> = {
  forming: 'bg-[#EBF3FF] text-[#1967D2] border-[#BFDBFE]',
  locked: 'bg-[#FFF8E1] text-[#B78103] border-[#FFE082]',
  submitted: 'bg-[#E6F4EA] text-[#2E7D32] border-[#C8E6C9]',
};

export const TeamManagerCard: React.FC<TeamManagerCardProps> = ({
  event,
  team,
  openTeams = [],
  outgoingRequests = [],
  incomingRequests = [],
  currentUid,
  defaultDisplayName,
  onRefresh,
}) => {
  const [mode, setMode] = useState<'create' | 'join' | 'request'>('create');
  const [teamName, setTeamName] = useState('');
  const [track, setTrack] = useState(event.hackathonConfig?.themes?.[0] || '');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);

  const themes = event.hackathonConfig?.themes || [];
  const minSize = event.hackathonConfig?.minTeamSize || 1;
  const maxSize = event.hackathonConfig?.maxTeamSize || 4;
  const isLeader = Boolean(team && team.leaderUid === currentUid);

  const runAction = async (fn: () => Promise<void>, successMessage: string) => {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      await onRefresh();
      setNotice(successMessage);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (teamName.trim().length < 2) {
      setError('Team name must be at least 2 characters.');
      return;
    }
    await runAction(async () => {
      await teamService.createTeam({
        eventId: event.id,
        teamName: teamName.trim(),
        track: track || undefined,
        memberName: defaultDisplayName || undefined,
      });
      setTeamName('');
    }, 'Team created! Share your invite code with teammates.');
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = inviteCodeInput.trim().toUpperCase();
    if (cleaned.length < 6) {
      setError('Please enter a valid invite code.');
      return;
    }
    await runAction(async () => {
      await teamService.joinTeam({
        inviteCode: cleaned,
        memberName: defaultDisplayName || undefined,
      });
      setInviteCodeInput('');
    }, 'Joined team successfully!');
  };

  const handleCopyInvite = async () => {
    if (!team?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(team.inviteCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy invite code. Please copy it manually.');
    }
  };

  if (!team) {
    return (
      <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-sm p-6 space-y-5">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <h2 className="text-xl font-bold text-[#1A1A2E] flex items-center gap-2">
              <Users size={20} className="text-[#4285F4]" />
              Team Setup
            </h2>
            <p className="text-xs text-[#5F6368] mt-1">
              Team size: <strong>{minSize}–{maxSize}</strong> member{maxSize === 1 ? '' : 's'}. Create a new team or join using a leader&apos;s invite code.
            </p>
          </div>
          <div className="inline-flex rounded-xl border border-[#E8EAED] p-1 bg-[#F8F9FA] flex-wrap">
            <button
              type="button"
              onClick={() => { setMode('create'); setError(''); }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'create' ? 'bg-white text-[#1A1A2E] shadow-sm' : 'text-[#5F6368]'
              }`}
            >
              Create Team
            </button>
            <button
              type="button"
              onClick={() => { setMode('join'); setError(''); }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'join' ? 'bg-white text-[#1A1A2E] shadow-sm' : 'text-[#5F6368]'
              }`}
            >
              Join by Code
            </button>
            <button
              type="button"
              onClick={() => { setMode('request'); setError(''); }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors ${
                mode === 'request' ? 'bg-white text-[#1A1A2E] shadow-sm' : 'text-[#5F6368]'
              }`}
            >
              Request to Join
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl text-xs bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl text-xs bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9]">
            {notice}
          </div>
        )}

        {mode === 'create' ? (
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Team Name <span className="text-[#EA4335]">*</span>
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={60}
                value={teamName}
                onChange={(e) => setTeamName(e.target.value)}
                placeholder="e.g. Neural Builders"
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] focus:ring-2 focus:ring-[#4285F4]/15"
              />
            </div>

            {themes.length > 0 && (
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Hackathon Track
                </label>
                <select
                  value={track}
                  onChange={(e) => setTrack(e.target.value)}
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] focus:ring-2 focus:ring-[#4285F4]/15"
                >
                  {themes.map((t) => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>
            )}

            <Button type="submit" variant="primary" loading={busy} disabled={busy}>
              <Users size={15} className="mr-1.5" /> Create Team
            </Button>
          </form>
        ) : mode === 'join' ? (
          <form onSubmit={handleJoin} className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Team Invite Code <span className="text-[#EA4335]">*</span>
              </label>
              <input
                type="text"
                required
                value={inviteCodeInput}
                onChange={(e) => setInviteCodeInput(e.target.value.toUpperCase())}
                placeholder="e.g. ABCD2345"
                className="w-full px-4 py-2.5 bg-[#F8F9FA] border border-[#E8EAED] rounded-xl text-sm font-mono font-bold uppercase text-[#1A1A2E] focus:outline-none focus:border-[#34A853] focus:ring-2 focus:ring-[#34A853]/15"
              />
            </div>

            <Button type="submit" variant="primary" loading={busy} disabled={busy}>
              <UserPlus size={15} className="mr-1.5" /> Join Team
            </Button>
          </form>
        ) : (
          <div className="space-y-4">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Optional Note to Team Leader
              </label>
              <input
                type="text"
                maxLength={280}
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                placeholder="Share your skills (e.g., React, Python, UI/UX)..."
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
              />
            </div>

            {openTeams.length === 0 ? (
              <div className="p-5 rounded-xl bg-[#F8F9FA] border border-[#E8EAED] text-center text-xs text-[#5F6368]">
                No forming teams are available right now. Create your own team or join with an invite code!
              </div>
            ) : (
              <div className="space-y-2.5">
                {openTeams.map((openTeam) => {
                  const pendingReq = outgoingRequests.find(
                    (r) => r.teamId === openTeam.teamId && r.status === 'pending'
                  );
                  return (
                    <div
                      key={openTeam.teamId}
                      className="p-4 rounded-xl border border-[#E8EAED] bg-[#FAFAFA] flex items-center justify-between gap-3 flex-wrap"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-[#1A1A2E] truncate">{openTeam.teamName}</p>
                        <p className="text-xs text-[#5F6368]">
                          Leader: {openTeam.leaderName} • {openTeam.memberCount}/{openTeam.maxSize} members
                          {openTeam.track ? ` • ${openTeam.track}` : ''}
                        </p>
                      </div>
                      {pendingReq ? (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] px-2.5 py-1 rounded-full">
                            Pending Approval
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => runAction(
                              () => teamService.reviewJoinRequest({ requestId: pendingReq.requestId, action: 'cancel' }).then(() => {}),
                              'Join request cancelled.'
                            )}
                          >
                            Cancel
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant={openTeam.isFull ? 'secondary' : 'primary'}
                          size="sm"
                          disabled={busy || openTeam.isFull}
                          onClick={() => runAction(
                            async () => {
                              await teamService.requestToJoinTeam({
                                teamId: openTeam.teamId,
                                message: requestNote.trim() || undefined,
                                memberName: defaultDisplayName || undefined,
                              });
                              setRequestNote('');
                            },
                            `Join request sent to ${openTeam.teamName}!`
                          )}
                        >
                          <Send size={12} className="mr-1" />
                          {openTeam.isFull ? 'Team Full' : 'Request to Join'}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {outgoingRequests.length > 0 && (
              <div className="pt-3 border-t border-[#E8EAED] space-y-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[#5F6368]">My Join Requests</h3>
                {outgoingRequests.map((req) => (
                  <div
                    key={req.requestId}
                    className="flex items-center justify-between gap-2 text-xs p-2.5 rounded-lg bg-[#F8F9FA] border border-[#E8EAED]"
                  >
                    <span className="font-semibold text-[#1A1A2E]">{req.teamName}</span>
                    <div className="flex items-center gap-2">
                      <span className="uppercase font-bold text-[10px] px-2 py-0.5 rounded-full bg-white border border-[#E8EAED] text-[#5F6368]">
                        {req.status}
                      </span>
                      {req.status === 'pending' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => runAction(
                            () => teamService.reviewJoinRequest({ requestId: req.requestId, action: 'cancel' }).then(() => {}),
                            'Join request cancelled.'
                          )}
                          className="text-[#EA4335] font-semibold hover:underline"
                        >
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-sm p-6 space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap border-b border-[#E8EAED] pb-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-xl font-bold text-[#1A1A2E]">{team.teamName}</h2>
            <span className={`text-[11px] font-bold uppercase px-2.5 py-0.5 rounded-full border ${STATUS_BADGE[team.status] || STATUS_BADGE.forming}`}>
              {team.status}
            </span>
          </div>
          <p className="text-xs text-[#5F6368] mt-1">
            {team.members.length} / {team.maxSize} members (min {team.minSize})
            {team.track ? ` • Track: ${team.track}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isLeader && team.status === 'forming' && (
            <>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy || team.members.length < team.minSize}
                onClick={() => runAction(
                  () => teamService.manageTeam({ teamId: team.teamId, action: 'lockTeam' }).then(() => {}),
                  'Team locked successfully.'
                )}
              >
                <Lock size={13} className="mr-1" /> Lock Team
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  if (window.confirm('Disband this team and remove all members?')) {
                    void runAction(
                      () => teamService.manageTeam({ teamId: team.teamId, action: 'disband' }).then(() => {}),
                      'Team disbanded.'
                    );
                  }
                }}
              >
                <Trash2 size={13} className="mr-1 text-[#EA4335]" /> Disband
              </Button>
            </>
          )}

          {!isLeader && team.status === 'forming' && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={busy}
              onClick={() => {
                if (window.confirm('Leave this team?')) {
                  void runAction(
                    () => teamService.manageTeam({ teamId: team.teamId, action: 'leave' }).then(() => {}),
                    'You left the team.'
                  );
                }
              }}
            >
              <LogOut size={13} className="mr-1" /> Leave Team
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-xl text-xs bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] flex items-start gap-2">
          <AlertCircle size={15} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-xl text-xs bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9]">
          {notice}
        </div>
      )}

      {/* Leader-only Invite Code Panel */}
      {isLeader && team.status === 'forming' && team.inviteCode && (
        <div className="bg-[#F8F9FA] border border-dashed border-[#4285F4]/40 rounded-xl p-4 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368]">
              Private Invite Code (Leader Only)
            </p>
            <p className="text-lg font-mono font-extrabold text-[#1A1A2E] tracking-widest mt-0.5">
              {team.inviteCode}
            </p>
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={handleCopyInvite}>
              {copied ? <Check size={13} className="mr-1 text-[#34A853]" /> : <Copy size={13} className="mr-1" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => runAction(
                () => teamService.manageTeam({ teamId: team.teamId, action: 'regenerateInvite' }).then(() => {}),
                'Invite code regenerated. Previous code is revoked.'
              )}
            >
              <RefreshCw size={13} className="mr-1" /> Regenerate
            </Button>
          </div>
        </div>
      )}

      {/* Leader-only Pending Join Requests */}
      {isLeader && team.status === 'forming' && incomingRequests.length > 0 && (
        <div className="bg-[#FFF8E1]/50 border border-[#FFE082] rounded-xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#B78103]">
              Pending Join Requests ({incomingRequests.length})
            </h3>
            {team.members.length >= team.maxSize && (
              <span className="text-[11px] font-semibold text-[#C62828]">
                Team is full ({team.members.length}/{team.maxSize})
              </span>
            )}
          </div>
          <div className="space-y-2">
            {incomingRequests.map((req) => (
              <div
                key={req.requestId}
                className="bg-white rounded-xl border border-[#E8EAED] p-3 flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#1A1A2E] truncate">{req.requesterName}</p>
                  <p className="text-xs text-[#5F6368] truncate">{req.requesterEmail}</p>
                  {req.message && (
                    <p className="text-xs text-[#5F6368] italic mt-1">&ldquo;{req.message}&rdquo;</p>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    disabled={busy || team.members.length >= team.maxSize}
                    onClick={() => runAction(
                      () => teamService.reviewJoinRequest({ requestId: req.requestId, action: 'approve' }).then(() => {}),
                      `${req.requesterName} approved and added to the team!`
                    )}
                  >
                    <CheckCircle2 size={13} className="mr-1" /> Approve
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => runAction(
                      () => teamService.reviewJoinRequest({ requestId: req.requestId, action: 'reject' }).then(() => {}),
                      `Rejected request from ${req.requesterName}.`
                    )}
                  >
                    <XCircle size={13} className="mr-1 text-[#EA4335]" /> Reject
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Roster */}
      <div className="space-y-2.5">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[#5F6368]">Team Roster</h3>
        {team.members.map((member) => (
          <div
            key={member.uid}
            className="flex items-center justify-between gap-3 p-3 rounded-xl border border-[#E8EAED] bg-[#FAFAFA]"
          >
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#1A1A2E] flex items-center gap-1.5 truncate">
                {member.displayName}
                {member.role === 'leader' && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] px-1.5 py-0.5 rounded-md">
                    <Crown size={10} /> Leader
                  </span>
                )}
                {member.uid === currentUid && (
                  <span className="text-[10px] font-semibold text-[#5F6368]">(You)</span>
                )}
              </p>
              <p className="text-xs text-[#5F6368] truncate">{member.email}</p>
            </div>
            {isLeader && member.role !== 'leader' && team.status === 'forming' && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => runAction(
                  () => teamService.manageTeam({
                    teamId: team.teamId,
                    action: 'removeMember',
                    targetUid: member.uid,
                  }).then(() => {}),
                  `${member.displayName} removed from the team.`
                )}
              >
                <UserMinus size={14} className="text-[#EA4335]" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
