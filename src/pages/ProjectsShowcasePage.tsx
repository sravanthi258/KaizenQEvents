import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Sparkles, ExternalLink, Code2, Trophy, FolderGit2 } from 'lucide-react';
import { platformService } from '../services/platformService';
import type { PublicProjectSummary } from '../types';
import { EmptyState, Skeleton } from '../components/ui';
import { SEO } from '../components/SEO';

const ProjectsShowcasePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialEventId = searchParams.get('eventId') || '';

  const [projects, setProjects] = useState<PublicProjectSummary[]>([]);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 9;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [eventId, setEventId] = useState(initialEventId);
  const [track, setTrack] = useState('all');
  const [featuredOnly, setFeaturedOnly] = useState(false);

  const loadProjects = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await platformService.getPublicProjects({
        eventId: eventId.trim() || undefined,
        track: track !== 'all' ? track : undefined,
        featured: featuredOnly,
        q: query.trim() || undefined,
      });
      setProjects(res.projects || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load public showcase projects.');
    } finally {
      setLoading(false);
    }
  }, [eventId, track, featuredOnly, query]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadProjects();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [loadProjects]);

  const tracks = Array.from(new Set(projects.map((p) => p.track).filter(Boolean) as string[]));

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-10">
      <SEO
        title="Project Showcase | Kaizen Q Events"
        description="Explore approved public hackathon projects built by students across Kaizen Q Events."
        canonical="/projects"
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="bg-white border border-[#E8EAED] rounded-2xl p-6 sm:p-8 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#4285F4] bg-[#EBF3FF] px-3 py-1 rounded-full">
              <Sparkles size={13} /> Public Showcase
            </span>
            <h1 className="text-3xl font-extrabold text-[#1A1A2E] mt-3">Student Project Showcase</h1>
            <p className="text-sm text-[#5F6368] mt-1 max-w-2xl">
              Discover finalized, admin-approved projects where teams opted in to public display. Private submissions and personal contact details are never exposed.
            </p>
          </div>
          {eventId && (
            <Link
              to={`/events/${eventId}/leaderboard`}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] text-sm font-semibold hover:bg-[#FEF0C7] transition"
            >
              <Trophy size={16} /> View Leaderboard
            </Link>
          )}
        </div>

        <div className="bg-white border border-[#E8EAED] rounded-2xl p-4 shadow-sm flex flex-wrap gap-3 items-center">
          <div className="relative flex-1 min-w-[220px]">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#9AA0A6]" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects, teams, or tech stack..."
              className="w-full pl-10 pr-4 py-2.5 border border-[#E8EAED] rounded-xl text-sm text-[#1A1A2E] focus:outline-none focus:border-[#4285F4]"
            />
          </div>
          <input
            value={eventId}
            onChange={(e) => setEventId(e.target.value)}
            placeholder="Event ID (optional)"
            className="px-3.5 py-2.5 border border-[#E8EAED] rounded-xl text-sm w-44"
          />
          <select
            value={track}
            onChange={(e) => setTrack(e.target.value)}
            className="px-3.5 py-2.5 border border-[#E8EAED] rounded-xl text-sm bg-white"
          >
            <option value="all">All Tracks</option>
            {tracks.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 text-sm font-medium text-[#1A1A2E] px-2 cursor-pointer">
            <input
              type="checkbox"
              checked={featuredOnly}
              onChange={(e) => setFeaturedOnly(e.target.checked)}
            />
            Featured only
          </label>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-64 rounded-2xl" />
            ))}
          </div>
        ) : projects.length === 0 ? (
          <div className="bg-white border border-[#E8EAED] rounded-2xl p-12">
            <EmptyState
              icon={<FolderGit2 size={40} className="text-[#9AA0A6]" />}
              title="No public projects yet"
              description="Approved projects from completed hackathons will appear here once teams opt in and admins approve publication."
            />
          </div>
        ) : (
          <>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {projects.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE).map((p) => (
              <article
                key={p.submissionId}
                className="bg-white border border-[#E8EAED] rounded-2xl overflow-hidden shadow-sm hover:shadow-md transition flex flex-col"
              >
                {p.imageUrl && p.imageUrl.startsWith('https://') && (
                  <img src={p.imageUrl} alt={p.title} className="w-full h-40 object-cover border-b border-[#E8EAED]" />
                )}
                <div className="p-5 flex-1 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <Link
                        to={`/projects/${encodeURIComponent(p.submissionId)}`}
                        className="text-lg font-bold text-[#1A1A2E] hover:text-[#4285F4] line-clamp-1"
                      >
                        {p.title}
                      </Link>
                      <p className="text-xs text-[#5F6368] mt-0.5">
                        {p.teamName} {p.track ? `· ${p.track}` : ''}
                      </p>
                    </div>
                    {p.featured && (
                      <span className="shrink-0 text-[10px] font-bold uppercase bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] px-2 py-0.5 rounded-full">
                        Featured
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#5F6368] line-clamp-2 flex-1">{p.tagline || p.description}</p>
                  {p.techStack.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {p.techStack.slice(0, 4).map((tech) => (
                        <span key={tech} className="text-[11px] font-medium bg-[#F8F9FA] text-[#3C4043] border border-[#E8EAED] px-2 py-0.5 rounded-md">
                          {tech}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-[#E8EAED] text-xs font-semibold">
                    <div className="flex items-center gap-3">
                      {p.repoUrl && p.repoUrl.startsWith('https://') && (
                        <a href={p.repoUrl} target="_blank" rel="noopener noreferrer" className="text-[#5F6368] hover:text-[#1A1A2E] inline-flex items-center gap-1">
                          <Code2 size={13} /> Code
                        </a>
                      )}
                      {p.demoUrl && p.demoUrl.startsWith('https://') && (
                        <a href={p.demoUrl} target="_blank" rel="noopener noreferrer" className="text-[#4285F4] hover:underline inline-flex items-center gap-1">
                          Demo <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                    <Link to={`/projects/${encodeURIComponent(p.submissionId)}`} className="text-[#4285F4] hover:underline">
                      View Details →
                    </Link>
                  </div>
                </div>
              </article>
            ))}
          </div>
          {projects.length > PAGE_SIZE && (
            <div className="flex items-center justify-center gap-3 pt-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3.5 py-2 rounded-xl border border-[#E8EAED] bg-white text-xs font-semibold text-[#1A1A2E] hover:bg-[#F8F9FA] disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <span className="text-xs text-[#5F6368] font-medium">
                Page {page} of {Math.ceil(projects.length / PAGE_SIZE)}
              </span>
              <button
                type="button"
                disabled={page >= Math.ceil(projects.length / PAGE_SIZE)}
                onClick={() => setPage((p) => Math.min(Math.ceil(projects.length / PAGE_SIZE), p + 1))}
                className="px-3.5 py-2 rounded-xl border border-[#E8EAED] bg-white text-xs font-semibold text-[#1A1A2E] hover:bg-[#F8F9FA] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
};

export default ProjectsShowcasePage;
