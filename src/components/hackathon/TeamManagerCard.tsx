import React, { useState } from 'react';
import {
  Users, Crown, Copy, Check, RefreshCw, Lock, LogOut,
  Trash2, UserMinus, AlertCircle, UserPlus,
} from 'lucide-react';
import type { Event, TeamRecord } from '../../types';
import { Button } from '../ui';
import { teamService } from '../../services/teamService';

interface TeamManagerCardProps {
  event: Event;
  team: TeamRecord | null;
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
  currentUid,
  defaultDisplayName,
  onRefresh,
}) => {
  const [mode, setMode] = useState<'create' | 'join'>('create');
  const [teamName, setTeamName] = useState('');
  const [track, setTrack] = useState(event.hackathonConfig?.themes?.[0] || '');
  const [inviteCodeInput, setInviteCodeInput] = useState('');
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
          <div className="inline-flex rounded-xl border border-[#E8EAED] p-1 bg-[#F8F9FA]">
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
        ) : (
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
