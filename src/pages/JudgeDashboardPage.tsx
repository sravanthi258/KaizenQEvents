import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, ExternalLink, AlertCircle, Lock, Save, Send } from 'lucide-react';
import { platformService } from '../services/platformService';
import type { JudgeScoreRecord, JudgingCriterion } from '../types';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { SEO } from '../components/SEO';

const JudgeDashboardPage: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [events, setEvents] = useState<{ id: string; title: string; resultsPublished: boolean; criteria: JudgingCriterion[] }[]>([]);
  const [submissions, setSubmissions] = useState<Awaited<ReturnType<typeof platformService.getJudgeAssignments>>['submissions']>([]);
  const [scores, setScores] = useState<JudgeScoreRecord[]>([]);
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);
  const [criteriaInput, setCriteriaInput] = useState<Record<string, string>>({});
  const [feedback, setFeedback] = useState('');
  const [saving, setSaving] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await platformService.getJudgeAssignments();
      setEvents(res.events || []);
      setSubmissions(res.submissions || []);
      setScores(res.scores || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load judge dashboard. Make sure your account has Judge or Admin role.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(async () => {
      if (!active) return;
      await loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const selectedSub = submissions.find((s) => s.submissionId === selectedSubId) || null;
  const selectedEvent = selectedSub ? events.find((e) => e.id === selectedSub.eventId) : null;
  const existingScore = selectedSub ? scores.find((s) => s.submissionId === selectedSub.submissionId) : null;
  const isFinalScore = existingScore?.status === 'final';

  const openScoring = (subId: string) => {
    setSelectedSubId(subId);
    setNotice('');
    setError('');
    const sc = scores.find((s) => s.submissionId === subId);
    const map: Record<string, string> = {};
    if (sc?.criteriaScores) {
      for (const [k, v] of Object.entries(sc.criteriaScores)) {
        map[k] = String(v);
      }
    }
    setCriteriaInput(map);
    setFeedback(sc?.feedback || '');
  };

  const handleSave = async (status: 'draft' | 'final') => {
    if (!selectedSub || !selectedEvent) return;
    if (status === 'final' && !window.confirm('Submit final score? Final scores cannot be edited afterwards.')) {
      return;
    }
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const numericScores: Record<string, number> = {};
      for (const c of selectedEvent.criteria) {
        const raw = criteriaInput[c.id];
        if (raw !== undefined && raw !== '') {
          numericScores[c.id] = Number(raw);
        }
      }
      await platformService.saveJudgeScore({
        eventId: selectedSub.eventId,
        submissionId: selectedSub.submissionId,
        criteriaScores: numericScores,
        feedback: feedback.trim(),
        status,
      });
      setNotice(status === 'final' ? 'Final score submitted and locked.' : 'Draft score saved.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save score.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-10">
      <SEO title="Judge Evaluation Portal | Kaizen Q Events" description="Evaluate assigned hackathon submissions." noindex={true} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        <div className="bg-white border border-[#E8EAED] rounded-2xl p-6 shadow-sm">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4285F4] bg-[#EBF3FF] px-3 py-1 rounded-full">
            <Award size={13} /> Judge Portal
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1A2E] mt-2">Project Evaluation Workspace</h1>
          <p className="text-sm text-[#5F6368] mt-1">
            Review assigned finalized submissions, enter rubric scores and feedback, save drafts, and lock final scores.
          </p>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-sm flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" /> <span>{error}</span>
          </div>
        )}
        {notice && (
          <div className="p-4 rounded-xl bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] text-sm flex items-start gap-2">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" /> <span>{notice}</span>
          </div>
        )}

        {loading ? (
          <Skeleton className="h-72 rounded-2xl" />
        ) : submissions.length === 0 ? (
          <div className="bg-white border border-[#E8EAED] rounded-2xl p-12">
            <EmptyState
              title="No Assigned Submissions"
              description="Once an admin assigns your Judge account to an event with finalized projects, they will appear here."
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-1 space-y-3">
              {submissions.map((sub) => {
                const sc = scores.find((s) => s.submissionId === sub.submissionId);
                return (
                  <button
                    key={sub.submissionId}
                    type="button"
                    onClick={() => openScoring(sub.submissionId)}
                    className={`w-full text-left p-4 rounded-2xl border transition ${
                      selectedSubId === sub.submissionId
                        ? 'bg-[#EBF3FF] border-[#4285F4] shadow-sm'
                        : 'bg-white border-[#E8EAED] hover:border-[#4285F4]/50'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-sm text-[#1A1A2E]">{sub.title}</p>
                      {sub.hasConflict ? (
                        <span className="text-[10px] font-bold bg-[#FFEBEE] text-[#C62828] px-2 py-0.5 rounded-full">Conflict</span>
                      ) : sc?.status === 'final' ? (
                        <span className="text-[10px] font-bold bg-[#E6F4EA] text-[#2E7D32] px-2 py-0.5 rounded-full">Scored ({sc.weightedTotal})</span>
                      ) : sc ? (
                        <span className="text-[10px] font-bold bg-[#FFF8E1] text-[#B78103] px-2 py-0.5 rounded-full">Draft ({sc.weightedTotal})</span>
                      ) : (
                        <span className="text-[10px] font-bold bg-[#F1F3F4] text-[#5F6368] px-2 py-0.5 rounded-full">Pending</span>
                      )}
                    </div>
                    <p className="text-xs text-[#5F6368] mt-1">{sub.teamName} · {sub.eventId}</p>
                  </button>
                );
              })}
            </div>

            <div className="lg:col-span-2">
              {!selectedSub || !selectedEvent ? (
                <div className="bg-white border border-[#E8EAED] rounded-2xl p-10 text-center text-sm text-[#5F6368]">
                  Select a submission on the left to review and score.
                </div>
              ) : (
                <div className="bg-white border border-[#E8EAED] rounded-2xl p-6 shadow-sm space-y-5">
                  <div className="border-b border-[#E8EAED] pb-4">
                    <h2 className="text-xl font-bold text-[#1A1A2E]">{selectedSub.title}</h2>
                    <p className="text-xs text-[#5F6368]">{selectedSub.teamName} · {selectedEvent.title}</p>
                    <p className="text-sm text-[#3C4043] mt-3 whitespace-pre-line">{selectedSub.description}</p>
                    <div className="flex flex-wrap gap-3 mt-3 text-xs font-semibold">
                      {selectedSub.repoUrl?.startsWith('https://') && (
                        <a href={selectedSub.repoUrl} target="_blank" rel="noopener noreferrer" className="text-[#4285F4] hover:underline inline-flex items-center gap-1">
                          Repo <ExternalLink size={12} />
                        </a>
                      )}
                      {selectedSub.demoUrl?.startsWith('https://') && (
                        <a href={selectedSub.demoUrl} target="_blank" rel="noopener noreferrer" className="text-[#4285F4] hover:underline inline-flex items-center gap-1">
                          Demo <ExternalLink size={12} />
                        </a>
                      )}
                      {selectedSub.videoUrl?.startsWith('https://') && (
                        <a href={selectedSub.videoUrl} target="_blank" rel="noopener noreferrer" className="text-[#4285F4] hover:underline inline-flex items-center gap-1">
                          Video <ExternalLink size={12} />
                        </a>
                      )}
                      {selectedSub.deckUrl?.startsWith('https://') && (
                        <a href={selectedSub.deckUrl} target="_blank" rel="noopener noreferrer" className="text-[#4285F4] hover:underline inline-flex items-center gap-1">
                          Deck <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </div>

                  {selectedSub.hasConflict ? (
                    <div className="p-4 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-sm">
                      Conflict of interest detected: you are a member of this team and cannot score this submission.
                    </div>
                  ) : (
                    <fieldset disabled={isFinalScore || saving} className="space-y-4">
                      {isFinalScore && (
                        <div className="p-3 rounded-xl bg-[#E6F4EA] text-[#2E7D32] border border-[#C8E6C9] text-xs flex items-center gap-2">
                          <Lock size={14} /> Final score submitted ({existingScore?.weightedTotal}/100) and locked.
                        </div>
                      )}
                      <div className="space-y-3">
                        {selectedEvent.criteria.map((c) => (
                          <div key={c.id} className="flex items-center justify-between gap-4 p-3 rounded-xl border border-[#E8EAED] bg-[#FAFAFA]">
                            <div>
                              <p className="text-sm font-semibold text-[#1A1A2E]">{c.label}</p>
                              <p className="text-xs text-[#5F6368]">Max: {c.maxScore} · Weight: {c.weight}%</p>
                            </div>
                            <input
                              type="number"
                              min={0}
                              max={c.maxScore}
                              step="0.5"
                              value={criteriaInput[c.id] ?? ''}
                              onChange={(e) => setCriteriaInput((prev) => ({ ...prev, [c.id]: e.target.value }))}
                              className="w-24 px-3 py-2 border border-[#E8EAED] rounded-lg text-sm font-bold text-center bg-white"
                            />
                          </div>
                        ))}
                      </div>
                      <div>
                        <label className="block text-xs font-bold uppercase text-[#5F6368] mb-1.5">Written Feedback</label>
                        <textarea
                          rows={4}
                          maxLength={2000}
                          value={feedback}
                          onChange={(e) => setFeedback(e.target.value)}
                          placeholder="Strengths, technical quality, and suggestions for improvement..."
                          className="w-full px-4 py-2.5 border border-[#E8EAED] rounded-xl text-sm bg-white"
                        />
                      </div>
                      {!isFinalScore && (
                        <div className="flex flex-wrap gap-3">
                          <Button type="button" variant="secondary" loading={saving} disabled={saving} onClick={() => void handleSave('draft')}>
                            <Save size={15} className="mr-1.5" /> Save Draft Score
                          </Button>
                          <Button type="button" variant="primary" loading={saving} disabled={saving} onClick={() => void handleSave('final')}>
                            <Send size={15} className="mr-1.5" /> Submit Final Score
                          </Button>
                        </div>
                      )}
                    </fieldset>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default JudgeDashboardPage;
