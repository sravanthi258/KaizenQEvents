import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, Trophy, Award, Medal } from 'lucide-react';
import { platformService } from '../services/platformService';
import type { JudgingCriterion, LeaderboardEntry } from '../types';
import { EmptyState, Skeleton } from '../components/ui';
import { SEO } from '../components/SEO';

const PLACEMENT_META: Record<string, { label: string; badge: string }> = {
  winner: { label: 'Winner', badge: 'bg-[#FFF8E1] text-[#B78103] border-[#FFE082]' },
  runner_up: { label: 'Runner-Up', badge: 'bg-[#F1F3F4] text-[#3C4043] border-[#DADCE0]' },
  second_runner_up: { label: '2nd Runner-Up', badge: 'bg-[#FCE8E6] text-[#C5221F] border-[#FAD2CF]' },
  honorable_mention: { label: 'Honorable Mention', badge: 'bg-[#EBF3FF] text-[#1967D2] border-[#BFDBFE]' },
};

const LeaderboardPage: React.FC = () => {
  const { eventId } = useParams<{ eventId: string }>();
  const [published, setPublished] = useState(false);
  const [eventTitle, setEventTitle] = useState('');
  const [publishedAt, setPublishedAt] = useState<string | null>(null);
  const [criteria, setCriteria] = useState<JudgingCriterion[]>([]);
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [track, setTrack] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!eventId) return;
    let active = true;
    platformService
      .getLeaderboard(eventId, track)
      .then((res) => {
        if (!active) return;
        setPublished(res.published);
        setEventTitle(res.eventTitle);
        setPublishedAt(res.publishedAt || null);
        setCriteria(res.criteria || []);
        setEntries(res.entries || []);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load leaderboard.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [eventId, track]);

  const tracks = Array.from(new Set(entries.map((e) => e.track).filter(Boolean) as string[]));

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-10">
      <SEO title={`Leaderboard — ${eventTitle || eventId} | Kaizen Q Events`} description="Official hackathon results and transparent criterion-wise scoring." />
      <div className="max-w-6xl mx-auto px-4 sm:px-6 space-y-6">
        <Link to={`/events/${eventId}`} className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F6368] hover:text-[#1A1A2E]">
          <ChevronLeft size={18} /> Back to Event
        </Link>

        <div className="bg-white border border-[#E8EAED] rounded-2xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#B78103] bg-[#FFF8E1] border border-[#FFE082] px-3 py-1 rounded-full">
              <Trophy size={13} /> Official Results
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#1A1A2E] mt-2">
              {eventTitle || eventId} — Leaderboard
            </h1>
            {publishedAt && (
              <p className="text-xs text-[#5F6368] mt-1">
                Published: {new Date(publishedAt).toLocaleString('en-IN')}
              </p>
            )}
          </div>
          {tracks.length > 0 && (
            <select value={track} onChange={(e) => setTrack(e.target.value)} className="px-3.5 py-2 border border-[#E8EAED] rounded-xl text-sm bg-white">
              <option value="all">All Tracks</option>
              {tracks.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          )}
        </div>

        {loading ? (
          <Skeleton className="h-72 rounded-2xl" />
        ) : error ? (
          <div className="p-4 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-sm">{error}</div>
        ) : !published ? (
          <div className="bg-white border border-[#E8EAED] rounded-2xl p-12">
            <EmptyState
              icon={<Medal size={42} className="text-[#9AA0A6]" />}
              title="Results Not Published Yet"
              description="Judges are evaluating submissions. The official leaderboard will appear here once approved and published by administrators."
            />
          </div>
        ) : (
          <>
            {/* Top 3 Winners */}
            {entries.slice(0, 3).length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {entries.slice(0, 3).map((e) => (
                  <div key={e.submissionId} className="bg-white border border-[#E8EAED] rounded-2xl p-5 shadow-sm space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-2xl font-extrabold text-[#1A1A2E]">#{e.rank}</span>
                      {e.placement && PLACEMENT_META[e.placement] && (
                        <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border inline-flex items-center gap-1 ${PLACEMENT_META[e.placement].badge}`}>
                          <Award size={12} /> {PLACEMENT_META[e.placement].label}
                        </span>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-[#1A1A2E]">{e.title}</h2>
                    <p className="text-xs text-[#5F6368]">{e.teamName}{e.track ? ` · ${e.track}` : ''}</p>
                    <p className="text-2xl font-extrabold text-[#4285F4]">{e.averageScore.toFixed(2)}<span className="text-xs text-[#5F6368] font-semibold"> / 100</span></p>
                  </div>
                ))}
              </div>
            )}

            {/* Full Transparent Scoring Table */}
            <div className="bg-white border border-[#E8EAED] rounded-2xl overflow-x-auto shadow-sm">
              <table className="w-full text-sm text-left">
                <thead className="bg-[#F8F9FA] text-xs uppercase text-[#5F6368] border-b border-[#E8EAED]">
                  <tr>
                    <th className="px-4 py-3">Rank</th>
                    <th className="px-4 py-3">Project & Team</th>
                    <th className="px-4 py-3">Judges</th>
                    {criteria.map((c) => (
                      <th key={c.id} className="px-4 py-3 whitespace-nowrap">
                        {c.label} <span className="text-[10px]">(/{c.maxScore})</span>
                      </th>
                    ))}
                    <th className="px-4 py-3">Total (100)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E8EAED]">
                  {entries.map((e) => (
                    <tr key={e.submissionId} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-3 font-extrabold text-[#1A1A2E]">
                        #{e.rank}
                        {e.tieBrokenBy && (
                          <div className="text-[10px] font-normal text-[#5F6368]">Tie: {e.tieBrokenBy}</div>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          {e.isPublic ? (
                            <Link to={`/projects/${encodeURIComponent(e.submissionId)}`} className="font-bold text-[#4285F4] hover:underline">
                              {e.title}
                            </Link>
                          ) : (
                            <span className="font-bold text-[#1A1A2E]">{e.title}</span>
                          )}
                          {e.placement && PLACEMENT_META[e.placement] && (
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${PLACEMENT_META[e.placement].badge}`}>
                              {PLACEMENT_META[e.placement].label}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#5F6368]">{e.teamName}{e.track ? ` · ${e.track}` : ''}</div>
                      </td>
                      <td className="px-4 py-3 text-xs text-[#5F6368]">{e.judgeCount}</td>
                      {criteria.map((c) => (
                        <td key={c.id} className="px-4 py-3 text-xs text-[#3C4043]">
                          {(e.criterionAverages?.[c.id] ?? 0).toFixed(2)}
                        </td>
                      ))}
                      <td className="px-4 py-3 font-extrabold text-[#1A1A2E]">{e.averageScore.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default LeaderboardPage;
