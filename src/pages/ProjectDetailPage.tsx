import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronLeft, ExternalLink, Code2, Video, Presentation, Users, Trophy } from 'lucide-react';
import { platformService } from '../services/platformService';
import type { PublicProjectSummary } from '../types';
import { EmptyState, Skeleton } from '../components/ui';
import { SEO } from '../components/SEO';

const safeHttps = (url?: string) => (url && url.startsWith('https://') ? url : '');

const ProjectDetailPage: React.FC = () => {
  const { submissionId } = useParams<{ submissionId: string }>();
  const [project, setProject] = useState<PublicProjectSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!submissionId) return;
    let active = true;
    platformService
      .getPublicProjectById(submissionId)
      .then((res) => {
        if (active) setProject(res.project);
      })
      .catch(() => {
        if (active) setError('Project not found or is private.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [submissionId]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 space-y-6">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (error || !project) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center px-4">
        <EmptyState
          title="Project Not Available"
          description={error || 'This project is private or pending admin showcase approval.'}
          action={
            <Link to="/projects" className="px-4 py-2 rounded-xl bg-[#4285F4] text-white text-sm font-semibold">
              Back to Showcase
            </Link>
          }
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-10">
      <SEO title={`${project.title} | Kaizen Q Showcase`} description={project.tagline} />
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        <Link to="/projects" className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F6368] hover:text-[#1A1A2E]">
          <ChevronLeft size={18} /> Back to Showcase
        </Link>

        <div className="bg-white border border-[#E8EAED] rounded-2xl overflow-hidden shadow-sm">
          {safeHttps(project.imageUrl) && (
            <img src={project.imageUrl} alt={project.title} className="w-full max-h-80 object-cover border-b border-[#E8EAED]" />
          )}
          <div className="p-6 sm:p-8 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-2 mb-2">
                  {project.featured && (
                    <span className="text-[11px] font-bold uppercase bg-[#FFF8E1] text-[#B78103] border border-[#FFE082] px-2.5 py-0.5 rounded-full">
                      Featured
                    </span>
                  )}
                  {project.track && (
                    <span className="text-[11px] font-bold bg-[#EBF3FF] text-[#4285F4] px-2.5 py-0.5 rounded-full">
                      {project.track}
                    </span>
                  )}
                </div>
                <h1 className="text-3xl font-extrabold text-[#1A1A2E]">{project.title}</h1>
                <p className="text-base text-[#5F6368] mt-1">{project.tagline}</p>
              </div>
              <Link
                to={`/events/${project.eventId}/leaderboard`}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#F8F9FA] border border-[#E8EAED] text-xs font-semibold text-[#1A1A2E] hover:bg-[#E8EAED]"
              >
                <Trophy size={14} className="text-[#FBBC05]" /> {project.eventTitle || project.eventId}
              </Link>
            </div>

            <div className="flex flex-wrap gap-3">
              {safeHttps(project.repoUrl) && (
                <a href={project.repoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#1A1A2E] text-white text-sm font-semibold hover:opacity-90">
                  <Code2 size={15} /> Repository
                </a>
              )}
              {safeHttps(project.demoUrl) && (
                <a href={project.demoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-[#4285F4] text-white text-sm font-semibold hover:opacity-90">
                  <ExternalLink size={15} /> Live Demo
                </a>
              )}
              {safeHttps(project.videoUrl) && (
                <a href={project.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E8EAED] bg-white text-[#1A1A2E] text-sm font-semibold hover:bg-[#F8F9FA]">
                  <Video size={15} /> Demo Video
                </a>
              )}
              {safeHttps(project.deckUrl) && (
                <a href={project.deckUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#E8EAED] bg-white text-[#1A1A2E] text-sm font-semibold hover:bg-[#F8F9FA]">
                  <Presentation size={15} /> Pitch Deck
                </a>
              )}
            </div>

            <div className="border-t border-[#E8EAED] pt-5 space-y-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-[#5F6368]">About this project</h2>
              <p className="text-sm text-[#3C4043] whitespace-pre-line leading-relaxed">{project.description}</p>
            </div>

            {project.techStack.length > 0 && (
              <div className="border-t border-[#E8EAED] pt-5 space-y-2">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#5F6368]">Tech Stack</h2>
                <div className="flex flex-wrap gap-2">
                  {project.techStack.map((tech) => (
                    <span key={tech} className="text-xs font-semibold bg-[#F8F9FA] text-[#1A1A2E] border border-[#E8EAED] px-3 py-1 rounded-full">
                      {tech}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="border-t border-[#E8EAED] pt-5 flex items-center gap-3 flex-wrap">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#5F6368]">
                <Users size={14} /> Built by {project.teamName}
              </span>
              {project.memberNames.map((name, i) => (
                <span key={i} className="text-xs font-medium bg-[#E6F4EA] text-[#2E7D32] px-2.5 py-0.5 rounded-full">
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ProjectDetailPage;
