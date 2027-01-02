import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, Calendar, FolderGit2, BookOpen, Users, ArrowRight } from 'lucide-react';
import { eventCatalogService } from '../../services/eventCatalogService';
import { platformService } from '../../services/platformService';
import type { Event, EventResource, MentorProfile, PublicProjectSummary } from '../../types';

interface Props {
  open: boolean;
  onClose: () => void;
}

export const GlobalSearchModal: React.FC<Props> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const inputRef = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(false);
  const [events, setEvents] = useState<Event[]>([]);
  const [projects, setProjects] = useState<PublicProjectSummary[]>([]);
  const [resources, setResources] = useState<EventResource[]>([]);
  const [mentors, setMentors] = useState<MentorProfile[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 20);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);

    let active = true;
    if (!loaded) {
      Promise.resolve().then(async () => {
        if (!active) return;
        setLoading(true);
        try {
          const [evtRes, projRes, resRes, menRes] = await Promise.all([
            eventCatalogService.loadPublishedEvents().catch(() => ({ events: [] as Event[], error: null })),
            platformService.getPublicProjects().catch(() => ({ ok: true as const, projects: [] as PublicProjectSummary[] })),
            platformService.getResources().catch(() => ({ ok: true as const, resources: [] as EventResource[] })),
            platformService.getMentors().catch(() => ({ ok: true as const, mentors: [] as MentorProfile[] })),
          ]);
          if (!active) return;
          setEvents(evtRes.events || []);
          setProjects(projRes.projects || []);
          setResources(resRes.resources || []);
          setMentors(menRes.mentors || []);
          setLoaded(true);
        } finally {
          if (active) setLoading(false);
        }
      });
    }

    return () => {
      active = false;
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, loaded, onClose]);

  const q = query.trim().toLowerCase();

  const matchedEvents = useMemo(() => {
    if (!q) return events.slice(0, 4);
    return events
      .filter((e) =>
        [e.title, e.category, e.shortDescription, e.city].some((v) => String(v || '').toLowerCase().includes(q))
      )
      .slice(0, 6);
  }, [events, q]);

  const matchedProjects = useMemo(() => {
    if (!q) return projects.slice(0, 3);
    return projects
      .filter((p) =>
        [p.title, p.tagline, p.track, p.teamName, ...(p.techStack || [])].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      )
      .slice(0, 6);
  }, [projects, q]);

  const matchedResources = useMemo(() => {
    if (!q) return resources.slice(0, 3);
    return resources
      .filter((r) =>
        [r.title, r.description, r.category, ...(r.tags || [])].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      )
      .slice(0, 5);
  }, [resources, q]);

  const matchedMentors = useMemo(() => {
    if (!q) return mentors.slice(0, 3);
    return mentors
      .filter((m) =>
        [m.name, m.role, m.company, ...(m.expertise || [])].some((v) =>
          String(v || '').toLowerCase().includes(q)
        )
      )
      .slice(0, 5);
  }, [mentors, q]);

  const totalMatches =
    matchedEvents.length + matchedProjects.length + matchedResources.length + matchedMentors.length;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] bg-black/50 flex items-start justify-center pt-16 sm:pt-24 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
    >
      <div
        className="w-full max-w-2xl bg-white border border-[#E8EAED] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[75vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#E8EAED]">
          <Search size={18} className="text-[#5F6368] shrink-0" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search events, showcase projects, resources, mentors..."
            aria-label="Search Kaizen Q Events"
            className="flex-1 text-sm text-[#1A1A2E] placeholder:text-[#9AA0A6] focus:outline-none bg-transparent"
          />
          <kbd className="hidden sm:inline-block px-2 py-0.5 text-[10px] font-mono text-[#5F6368] bg-[#F1F3F4] rounded border border-[#E8EAED]">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="p-1 rounded-lg text-[#5F6368] hover:bg-[#F8F9FA] cursor-pointer"
          >
            <X size={18} />
          </button>
        </div>

        <div className="overflow-y-auto p-4 space-y-5">
          {loading && (
            <p className="text-xs text-[#5F6368] text-center py-6">Searching live catalog...</p>
          )}

          {!loading && totalMatches === 0 && (
            <div className="text-center py-10 space-y-1">
              <p className="text-sm font-semibold text-[#1A1A2E]">No matches found</p>
              <p className="text-xs text-[#5F6368]">Try a different keyword for events, projects, resources, or mentors.</p>
            </div>
          )}

          {!loading && matchedEvents.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] flex items-center gap-1.5 px-2">
                <Calendar size={12} /> Events &amp; Hackathons
              </h3>
              {matchedEvents.map((evt) => (
                <button
                  key={evt.id}
                  type="button"
                  onClick={() => go(`/events/${evt.id}`)}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F8F9FA] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1A2E] truncate">{evt.title}</p>
                    <p className="text-xs text-[#5F6368] truncate">{evt.category} • {evt.status}</p>
                  </div>
                  <ArrowRight size={14} className="text-[#9AA0A6] shrink-0" />
                </button>
              ))}
            </section>
          )}

          {!loading && matchedProjects.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] flex items-center gap-1.5 px-2">
                <FolderGit2 size={12} /> Public Projects
              </h3>
              {matchedProjects.map((proj) => (
                <button
                  key={proj.submissionId}
                  type="button"
                  onClick={() => go(`/projects/${proj.submissionId}`)}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F8F9FA] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1A2E] truncate">{proj.title}</p>
                    <p className="text-xs text-[#5F6368] truncate">{proj.teamName}{proj.track ? ` • ${proj.track}` : ''}</p>
                  </div>
                  <ArrowRight size={14} className="text-[#9AA0A6] shrink-0" />
                </button>
              ))}
            </section>
          )}

          {!loading && matchedResources.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] flex items-center gap-1.5 px-2">
                <BookOpen size={12} /> Learning Resources
              </h3>
              {matchedResources.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => go(`/events/${r.eventId}/team`)}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F8F9FA] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1A2E] truncate">{r.title}</p>
                    <p className="text-xs text-[#5F6368] truncate capitalize">{r.category} • {r.eventId}</p>
                  </div>
                  <ArrowRight size={14} className="text-[#9AA0A6] shrink-0" />
                </button>
              ))}
            </section>
          )}

          {!loading && matchedMentors.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-[#5F6368] flex items-center gap-1.5 px-2">
                <Users size={12} /> Mentors
              </h3>
              {matchedMentors.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() =>
                    go(m.eventIds && m.eventIds[0] ? `/events/${m.eventIds[0]}/team` : '/events')
                  }
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-[#F8F9FA] flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#1A1A2E] truncate">{m.name}</p>
                    <p className="text-xs text-[#5F6368] truncate">{m.role}{m.company ? ` @ ${m.company}` : ''}</p>
                  </div>
                  <ArrowRight size={14} className="text-[#9AA0A6] shrink-0" />
                </button>
              ))}
            </section>
          )}
        </div>
      </div>
    </div>
  );
};
