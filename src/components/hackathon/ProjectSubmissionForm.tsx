import React, { useEffect, useState } from 'react';
import {
  Rocket,
  ExternalLink,
  AlertCircle,
  CheckCircle2,
  Clock,
  Lock,
  Save,
  RotateCcw,
  FileEdit,
  Eye,
  EyeOff,
} from 'lucide-react';
import type { Event, HackathonSubmission, SubmissionStatus, TeamRecord } from '../../types';
import { Button } from '../ui';
import { teamService } from '../../services/teamService';

interface ProjectSubmissionFormProps {
  event: Event;
  team: TeamRecord;
  submission: HackathonSubmission | null;
  currentUid: string;
  onRefresh: () => Promise<void>;
}

function getEffectiveStatus(submission: HackathonSubmission | null): SubmissionStatus | null {
  if (!submission) return null;
  return submission.submissionStatus === 'draft' ? 'draft' : 'final';
}

function isHttpsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' && parsed.hostname.includes('.');
  } catch {
    return false;
  }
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
  const [track, setTrack] = useState(
    submission?.track || team.track || event.hackathonConfig?.themes?.[0] || ''
  );
  const [repoUrl, setRepoUrl] = useState(submission?.repoUrl || '');
  const [demoUrl, setDemoUrl] = useState(submission?.demoUrl || '');
  const [videoUrl, setVideoUrl] = useState(submission?.videoUrl || '');
  const [deckUrl, setDeckUrl] = useState(submission?.deckUrl || '');
  const [techStack, setTechStack] = useState((submission?.techStack || []).join(', '));
  const [imageUrl, setImageUrl] = useState(submission?.imageUrl || '');
  const [isPublic, setIsPublic] = useState(submission?.isPublic === true);
  const [savingMode, setSavingMode] = useState<'draft' | 'final' | null>(null);
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  const isLeader = team.leaderUid === currentUid;
  const themes = event.hackathonConfig?.themes || [];
  const deadlineRaw = event.hackathonConfig?.submissionDeadline;
  const deadlineMs = deadlineRaw ? Date.parse(deadlineRaw) : NaN;
  const deadlinePassed = Number.isFinite(deadlineMs) && nowMs > deadlineMs;
  const tooSmall = team.members.length < team.minSize;

  const effectiveStatus = getEffectiveStatus(submission);
  const isFinalized = effectiveStatus === 'final';
  const isDraft = effectiveStatus === 'draft';
  const isLocked = submission?.locked === true;
  const isReopened = isDraft && submission?.reopened === true;

  const saving = savingMode !== null;
  const formDisabled = !isLeader || deadlinePassed || isFinalized || isLocked;

  // Sync controlled inputs when server refreshes the submission record without remounting
  // (keeps success/error banners visible across Save Draft / Update Draft / Final Submit).
  useEffect(() => {
    setTitle(submission?.title || '');
    setTagline(submission?.tagline || '');
    setDescription(submission?.description || '');
    setTrack(submission?.track || team.track || event.hackathonConfig?.themes?.[0] || '');
    setRepoUrl(submission?.repoUrl || '');
    setDemoUrl(submission?.demoUrl || '');
    setVideoUrl(submission?.videoUrl || '');
    setDeckUrl(submission?.deckUrl || '');
    setTechStack((submission?.techStack || []).join(', '));
    setImageUrl(submission?.imageUrl || '');
    setIsPublic(submission?.isPublic === true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submission?.submissionId, submission?.updatedAt]);

  useEffect(() => {
    if (!Number.isFinite(deadlineMs) || isFinalized || isLocked) return;
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => window.clearInterval(interval);
  }, [deadlineMs, isFinalized, isLocked]);

  const validateUrls = (requireRepo: boolean): string | null => {
    const repo = repoUrl.trim();
    if (requireRepo && !repo) {
      return 'Repository URL (https://) is required for final submission.';
    }
    if (repo && !isHttpsUrl(repo)) {
      return 'Repository URL must be a valid https:// URL.';
    }
    const optionalUrls: [string, string][] = [
      ['Demo URL', demoUrl.trim()],
      ['Demo Video URL', videoUrl.trim()],
      ['Pitch Deck URL', deckUrl.trim()],
      ['Preview Image URL', imageUrl.trim()],
    ];
    for (const [label, val] of optionalUrls) {
      if (val && !isHttpsUrl(val)) {
        return `${label} must be a valid https:// URL.`;
      }
    }
    return null;
  };

  const validateForFinalSubmit = (): string | null => {
    if (tooSmall) {
      return `Your team needs at least ${team.minSize} member${team.minSize === 1 ? '' : 's'} before finalizing.`;
    }
    if (title.trim().length < 3) {
      return 'Project title must be at least 3 characters before final submission.';
    }
    if (tagline.trim().length < 5) {
      return 'Project tagline must be at least 5 characters before final submission.';
    }
    if (description.trim().length < 20) {
      return 'Project description must be at least 20 characters before final submission.';
    }
    return validateUrls(true);
  };

  const handleSave = async (targetStatus: SubmissionStatus) => {
    setError('');
    setSuccess('');

    const validationError =
      targetStatus === 'draft' ? validateUrls(false) : validateForFinalSubmit();
    if (validationError) {
      setError(validationError);
      setShowConfirmModal(false);
      return;
    }

    const parsedTechStack = techStack
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);

    setSavingMode(targetStatus);
    try {
      await teamService.submitProject({
        teamId: team.teamId,
        submissionStatus: targetStatus,
        isPublic,
        title: title.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        track: track || undefined,
        techStack: parsedTechStack.length > 0 ? parsedTechStack : undefined,
        imageUrl: imageUrl.trim() || undefined,
        repoUrl: repoUrl.trim(),
        demoUrl: demoUrl.trim() || undefined,
        videoUrl: videoUrl.trim() || undefined,
        deckUrl: deckUrl.trim() || undefined,
      });
      setShowConfirmModal(false);
      await onRefresh();
      setSuccess(
        targetStatus === 'draft'
          ? 'Draft saved! You can return and continue editing before the deadline.'
          : 'Project finalized and submitted! Ordinary editing is now locked.'
      );
    } catch (err) {
      setShowConfirmModal(false);
      setError(err instanceof Error ? err.message : 'Unable to save project submission.');
    } finally {
      setSavingMode(null);
    }
  };

  const handleOpenFinalizeConfirm = () => {
    setError('');
    setSuccess('');
    const validationError = validateForFinalSubmit();
    if (validationError) {
      setError(validationError);
      return;
    }
    setShowConfirmModal(true);
  };

  return (
    <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-sm p-6 space-y-5">
      {/* Header & Status Badges */}
      <div className="flex items-start justify-between gap-4 flex-wrap border-b border-[#E8EAED] pb-4">
        <div>
          <h2 className="text-xl font-bold text-[#1A1A2E] flex items-center gap-2">
            <Rocket size={20} className="text-[#34A853]" />
            Project Submission
          </h2>
          {deadlineRaw && Number.isFinite(deadlineMs) && (
            <p
              className={`text-xs mt-1 flex items-center gap-1 ${
                deadlinePassed ? 'text-[#EA4335] font-semibold' : 'text-[#5F6368]'
              }`}
            >
              <Clock size={12} />
              Deadline: {new Date(deadlineMs).toLocaleString('en-IN')}{' '}
              {deadlinePassed ? '(Closed)' : ''}
            </p>
          )}
          {submission?.finalizedAt && isFinalized && (
            <p className="text-xs mt-1 text-[#2E7D32] font-medium">
              Finalized: {new Date(submission.finalizedAt).toLocaleString('en-IN')}
            </p>
          )}
          {submission?.updatedAt && isDraft && (
            <p className="text-xs mt-1 text-[#5F6368]">
              Last saved: {new Date(submission.updatedAt).toLocaleString('en-IN')}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isLocked && (
            <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] px-3 py-1 rounded-full">
              <Lock size={12} /> Locked
            </span>
          )}
          {isFinalized && (
            <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] px-3 py-1 rounded-full">
              <CheckCircle2 size={13} /> Final Submitted
            </span>
          )}
          {isReopened && (
            <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] px-3 py-1 rounded-full">
              <RotateCcw size={12} /> Reopened
            </span>
          )}
          {isDraft && !isReopened && (
            <span className="inline-flex items-center gap-1 text-xs font-bold bg-[#EBF3FF] text-[#1967D2] border border-[#BFDBFE] px-3 py-1 rounded-full">
              <FileEdit size={12} /> Draft
            </span>
          )}
        </div>
      </div>

      {/* Contextual Notices */}
      {isLocked && (
        <div className="p-3 rounded-xl text-xs bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] flex items-start gap-2">
          <Lock size={15} className="shrink-0 mt-0.5" />
          <span>
            This submission has been locked by an administrator and cannot be modified.
          </span>
        </div>
      )}
      {isFinalized && !isLocked && (
        <div className="p-3 rounded-xl text-xs bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] flex items-start gap-2">
          <CheckCircle2 size={15} className="shrink-0 mt-0.5" />
          <span>
            This project is <strong>Final Submitted</strong>. Ordinary team edits are disabled.
            Contact an organizer if you need the submission reopened for corrections.
          </span>
        </div>
      )}
      {isReopened && !isLocked && (
        <div className="p-3 rounded-xl text-xs bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] flex items-start gap-2">
          <RotateCcw size={15} className="shrink-0 mt-0.5" />
          <span>
            An administrator reopened your submission for corrections. Update your draft and click{' '}
            <strong>Final Submit</strong> again before the deadline.
          </span>
        </div>
      )}
      {!isLeader && (
        <div className="p-3 rounded-xl text-xs bg-[#EBF3FF] text-[#1967D2] border border-[#BFDBFE]">
          Only the team leader can save drafts or finalize the project submission.
        </div>
      )}
      {isLeader && tooSmall && !isFinalized && !isLocked && (
        <div className="p-3 rounded-xl text-xs bg-[#FFF8E1] text-[#B78103] border border-[#FFE082]">
          You can save a <strong>Draft</strong> now, but your team needs at least{' '}
          <strong>{team.minSize}</strong> member{team.minSize === 1 ? '' : 's'} before finalizing.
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

      {/* Read-only Member View */}
      {!isLeader && submission ? (
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-bold uppercase text-[#5F6368]">Project</p>
            <p className="font-bold text-[#1A1A2E]">{submission.title || 'Untitled Draft'}</p>
            {submission.tagline && <p className="text-xs text-[#5F6368]">{submission.tagline}</p>}
          </div>
          {submission.description && (
            <p className="text-xs text-[#5F6368] whitespace-pre-line">{submission.description}</p>
          )}
          <div className="flex items-center gap-2 text-xs text-[#5F6368]">
            {submission.isPublic ? (
              <span className="inline-flex items-center gap-1 font-medium text-[#1967D2]">
                <Eye size={13} /> Public display opt-in enabled (Stage 2C preview)
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 font-medium text-[#5F6368]">
                <EyeOff size={13} /> Private submission
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            {submission.repoUrl && (
              <a
                href={submission.repoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1"
              >
                GitHub Repo <ExternalLink size={12} />
              </a>
            )}
            {submission.demoUrl && (
              <a
                href={submission.demoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1"
              >
                Live Demo <ExternalLink size={12} />
              </a>
            )}
            {submission.videoUrl && (
              <a
                href={submission.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1"
              >
                Demo Video <ExternalLink size={12} />
              </a>
            )}
            {submission.deckUrl && (
              <a
                href={submission.deckUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-semibold text-[#4285F4] hover:underline flex items-center gap-1"
              >
                Pitch Deck <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleOpenFinalizeConfirm();
          }}
          noValidate
          className="space-y-4"
        >
          <fieldset disabled={formDisabled || saving} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Project Title <span className="text-[#EA4335]">*</span>
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Enter your project title"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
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
                    className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
                  >
                    {themes.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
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
                maxLength={180}
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder="One-line pitch describing what you built"
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                Description <span className="text-[#EA4335]">*</span>
              </label>
              <textarea
                maxLength={3000}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Problem statement, architecture, and key features..."
                className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Repository URL (https://) <span className="text-[#EA4335]">*</span>
                </label>
                <input
                  type="url"
                  value={repoUrl}
                  onChange={(e) => setRepoUrl(e.target.value)}
                  placeholder="https://github.com/team/project"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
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
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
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
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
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
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Tech Stack (Optional, comma-separated)
                </label>
                <input
                  type="text"
                  maxLength={240}
                  value={techStack}
                  onChange={(e) => setTechStack(e.target.value)}
                  placeholder="React, TypeScript, Firebase, Gemini"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
                />
              </div>
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-[#5F6368] mb-1.5">
                  Preview Image URL (Optional, https://)
                </label>
                <input
                  type="url"
                  value={imageUrl}
                  onChange={(e) => setImageUrl(e.target.value)}
                  placeholder="https://.../screenshot.png"
                  className="w-full px-4 py-2.5 bg-white border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4] disabled:bg-[#F8F9FA] disabled:text-[#5F6368]"
                />
              </div>
            </div>

            {/* Public visibility opt-in (default false; no public exposure in Stage 2A) */}
            <div className="p-3.5 rounded-xl border border-[#E8EAED] bg-[#F8F9FA]">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="mt-0.5 rounded border-[#DADCE0] text-[#4285F4] focus:ring-[#4285F4]"
                />
                <span>
                  <span className="block text-sm font-semibold text-[#1A1A2E]">
                    Allow my project to be displayed publicly.
                  </span>
                  <span className="block text-xs text-[#5F6368] mt-0.5">
                    Private by default. Only finalized, opted-in projects approved by an admin
                    appear in the public showcase. Internal IDs, emails, and phone numbers are never
                    exposed.
                  </span>
                </span>
              </label>
            </div>

            {isLeader && !deadlinePassed && !isFinalized && !isLocked && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="lg"
                  loading={savingMode === 'draft'}
                  disabled={saving}
                  onClick={() => void handleSave('draft')}
                >
                  <Save size={16} className="mr-1.5" />
                  {isDraft ? 'Update Draft' : 'Save Draft'}
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={savingMode === 'final'}
                  disabled={saving || tooSmall}
                >
                  <Rocket size={16} className="mr-1.5" />
                  Final Submit
                </Button>
              </div>
            )}
          </fieldset>
        </form>
      )}

      {/* Confirmation Dialog for Final Submission */}
      {showConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="finalize-submission-title"
        >
          <div className="bg-white rounded-2xl border border-[#E8EAED] shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 id="finalize-submission-title" className="text-lg font-bold text-[#1A1A2E]">
              Confirm Final Submission
            </h3>
            <p className="text-xs text-[#5F6368]">
              Once finalized, your team will <strong>not</strong> be able to edit this submission
              unless an administrator reopens it for corrections.
            </p>
            <div className="rounded-xl bg-[#F8F9FA] border border-[#E8EAED] p-3.5 text-xs space-y-1.5">
              <p className="text-[#1A1A2E]">
                <strong>Project:</strong> {title.trim()}
              </p>
              {track && (
                <p className="text-[#1A1A2E]">
                  <strong>Track:</strong> {track}
                </p>
              )}
              <p className="text-[#1A1A2E] break-all">
                <strong>Repository:</strong> {repoUrl.trim()}
              </p>
              <p className="text-[#1A1A2E]">
                <strong>Visibility preference:</strong>{' '}
                {isPublic ? 'Public opt-in (gallery ready)' : 'Private (default)'}
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2.5 pt-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={saving}
                onClick={() => setShowConfirmModal(false)}
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                loading={savingMode === 'final'}
                disabled={saving}
                onClick={() => void handleSave('final')}
              >
                Confirm &amp; Final Submit
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
