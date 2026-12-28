import React, { useState } from 'react';
import { Rocket, ExternalLink, AlertCircle, CheckCircle2, Clock } from 'lucide-react';
import type { Event, HackathonSubmission, TeamRecord } from '../../types';
import { Button } from '../ui';
import { teamService } from '../../services/teamService';

interface ProjectSubmissionFormProps {
  event: Event;
  team: TeamRecord;
  submission: HackathonSubmission | null;
  currentUid: string;
  onRefresh: () => Promise<void>;
}

export const ProjectSubmissionForm: React.FC<ProjectSubmissionFormProps> = ({
  event,
  team,
  submission,
  currentUid,
  onRefresh,
}) => {
  const [title, setTitle] = useState(submission?.title || '');
  const [tagline, setTagline] = useState(submission?.tagline || '');
  const [description, setDescription] = useState(submission?.description || '');
  const [track, setTrack] = useState(submission?.track || team.track || event.hackathonConfig?.themes?.[0] || '');
  const [repoUrl, setRepoUrl] = useState(submission?.repoUrl || '');
  const [demoUrl, setDemoUrl] = useState(submission?.demoUrl || '');
  const [videoUrl, setVideoUrl] = useState(submission?.videoUrl || '');
  const [deckUrl, setDeckUrl] = useState(submission?.deckUrl || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [nowMs] = useState(() => Date.now());

  const isLeader = team.leaderUid === currentUid;
  const themes = event.hackathonConfig?.themes || [];
  const deadlineRaw = event.hackathonConfig?.submissionDeadline;
  const deadlineMs = deadlineRaw ? Date.parse(deadlineRaw) : NaN;
  const deadlinePassed = Number.isFinite(deadlineMs) && nowMs > deadlineMs;
  const tooSmall = team.members.length < team.minSize;
  const readOnly = !isLeader || deadlinePassed || tooSmall;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSuccess('');
    setSaving(true);
    try {
      await teamService.submitProject({
        teamId: team.teamId,
        title: title.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        track: track || undefined,
        repoUrl: repoUrl.trim(),
        demoUrl: demoUrl.trim() || undefined,
        videoUrl: videoUrl.trim() || undefined,
        deckUrl: deckUrl.trim() || undefined,
      });
      await onRefresh();
      setSuccess(submission ? 'Project submission updated!' : 'Project submitted successfully!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save project submission.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-sm p-6 space-y-5">
      <div className="flex items-start justify-between gap-4 flex-wrap border-b border-[#E8EAED] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[#1A1A2E] flex items-center gap-2">
            <Rocket size={20} className="text-[#34A853]" />
            Project Submission
          </h2>
          {deadlineRaw && Number.isFinite(deadlineMs) && (
            <p className={`text-xs mt-1 flex items-center gap-1 ${deadlinePassed ? 'text-[#EA4335] font-semibold' : 'text-[#5F6368]'}`}>
              <Clock size={12} />
              Deadline: {new Date(deadlineMs).toLocaleString('en-IN')} {deadlinePassed ? '(Closed)' : ''}
            </p>
          )}
        </div>
        {submission && (
          <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] px-3 py-1 rounded-full">
            <CheckCircle2 size={13} /> Submitted
          </span>
        )}
      </div>

      {!isLeader && (
        <div className="p-3 rounded-xl text-xs bg-[#EBF3FF] text-[#1967D2] border border-[#BFDBFE]">
          Only the team leader can create or update the project submission.
        </div>
      )}
      {tooSmall && (
        <div className="p-3 rounded-xl text-xs bg-[#FFF8E1] text-[#B78103] border border-[#FFE082]">
          Your team needs at least {team.minSize} member{team.minSize === 1 ? '' : 's'} before submitting.
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl text-xs bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] flex items-start gap-2">
          <AlertCircle size={15} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div className="p-3 rounded-xl text-xs bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9]">
          {success}
        </div>
      )}

      {!isLeader && submission ? (
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-bold uppercase text-[#5F6368]">Project</p>
            <p className="font-bold text-[#1A1A2E]">{submission.title}</p>
            <p className="text-xs text-[#5F6368]">{submission.tagline}</p>
          </div>
          <p className="text-xs text-[#5F6368] whitespace-pre-line">{submission.description}</p>
          <div className="flex flex-wrap gap-3 pt-2">
            {submission.repoUrl && (
              <a href={submission.repoUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1">
                GitHub Repo <ExternalLink size={12} />
              </a>
            )}
            {submission.demoUrl && (
              <a href={submission.demoUrl} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1">
                Live Demo <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <fieldset disabled={readOnly || saving} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Project Title <span className="text-[#EA4335]">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={3}
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter your project title"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                />
              </div>
              {themes.length > 0 && (
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                    Track
                  </label>
                  <select
                    value={track}
                    onChange={(e) => setTrack(e.target.value)}
                    className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                  >
                    {themes.map((t) => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Tagline <span className="text-[#EA4335]">*</span>
              </label>
              <input
                type="text"
                required
                minLength={5}
                maxLength={180}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="One-line pitch describing what you built"
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Description <span className="text-[#EA4335]">*</span>
              </label>
              <textarea
                required
                minLength={20}
                maxLength={3000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Problem statement, architecture, and key features..."
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Repository URL (https://) <span className="text-[#EA4335]">*</span>
                </label>
                <input
                  type="url"
                  required
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/team/project"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Live Demo URL (Optional, https://)
                </label>
                <input
                  type="url"
                  value={demoUrl}
                  onChange={(e) => setDemoUrl(e.target.value)}
                  placeholder="https://your-demo.vercel.app"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Demo Video URL (Optional, https://)
                </label>
                <input
                  type="url"
                  value={videoUrl}
                  onChange={(e) => setVideoUrl(e.target.value)}
                  placeholder="https://youtu.be/..."
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Pitch Deck URL (Optional, https://)
                </label>
                <input
                  type="url"
                  value={deckUrl}
                  onChange={(e) => setDeckUrl(e.target.value)}
                  placeholder="https://docs.google.com/presentation/..."
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
                />
              </div>
            </div>

            {isLeader && !deadlinePassed && (
              <Button type="submit" variant="primary" size="lg" loading={saving} disabled={saving || tooSmall}>
                {submission ? 'Update Submission' : 'Submit Project'}
              </Button>
            )}
          </fieldset>
        </form>
      )}
    </div>
  );
};
