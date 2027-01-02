import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ChevronLeft, Trophy, AlertCircle, Globe, Award } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { announcementService } from '../services/announcementService';
import { eventCatalogService, getEventType } from '../services/eventCatalogService';
import { teamService } from '../services/teamService';
import type {
  AnnouncementRecord,
  Event,
  HackathonSubmission,
  OpenTeamSummary,
  TeamJoinRequest,
  TeamRecord,
} from '../types';
import { Button, EmptyState, Skeleton } from '../components/ui';
import { AnnouncementsFeed } from '../components/announcements/AnnouncementsFeed';
import { TeamManagerCard } from '../components/hackathon/TeamManagerCard';
import { ProjectSubmissionForm } from '../components/hackathon/ProjectSubmissionForm';
import { ResourcesAndMentorsSection } from '../components/hackathon/ResourcesAndMentorsSection';
import { SEO } from '../components/SEO';

const HackathonWorkspacePage: React.FC = () => {
  const { eventId } = useParams<{ eventId: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [event, setEvent] = useState<Event | null>(null);
  const [team, setTeam] = useState<TeamRecord | null>(null);
  const [submission, setSubmission] = useState<HackathonSubmission | null>(null);
  const [openTeams, setOpenTeams] = useState<OpenTeamSummary[]>([]);
  const [outgoingRequests, setOutgoingRequests] = useState<TeamJoinRequest[]>([]);
  const [incomingRequests, setIncomingRequests] = useState<TeamJoinRequest[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementRecord[]>([]);
  const [announcementsLoading, setAnnouncementsLoading] = useState(true);
  const [announcementsError, setAnnouncementsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState('');

  const loadAnnouncements = useCallback(async (id: string) => {
    setAnnouncementsLoading(true);
    const res = await announcementService.getPublishedAnnouncements({ eventId: id });
    setAnnouncements(res.announcements);
    setAnnouncementsError(res.error);
    setAnnouncementsLoading(false);
  }, []);

  const loadWorkspace = useCallback(async () => {
    if (!eventId) {
      setLoading(false);
      return;
    }
    setApiError('');
    try {
      const evt = await eventCatalogService.loadEventById(eventId);
      setEvent(evt || null);
      if (evt && getEventType(evt) === 'hackathon') {
        void loadAnnouncements(evt.id);
        try {
          const [data, reqs, open] = await Promise.all([
            teamService.getMyTeam(evt.id),
            teamService.getTeamRequests(evt.id).catch(() => ({
              ok: true as const,
              outgoing: [] as TeamJoinRequest[],
              incoming: [] as TeamJoinRequest[],
            })),
            teamService.getOpenTeams(evt.id).catch(() => ({
              ok: true as const,
              openTeams: [] as OpenTeamSummary[],
            })),
          ]);
          setTeam(data.team);
          setSubmission(data.submission);
          setOutgoingRequests(reqs.outgoing);
          setIncomingRequests(reqs.incoming);
          setOpenTeams(open.openTeams);
        } catch (err) {
          setApiError(
            err instanceof Error
              ? err.message
              : 'Team service is currently unavailable. Please try again later.'
          );
        }
      }
    } finally {
      setLoading(false);
    }
  }, [eventId, loadAnnouncements]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      if (!eventId) {
        if (active) setLoading(false);
        return;
      }
      try {
        const evt = await eventCatalogService.loadEventById(eventId);
        if (!active) return;
        setEvent(evt || null);
        if (evt && getEventType(evt) === 'hackathon') {
          void announcementService.getPublishedAnnouncements({ eventId: evt.id }).then((res) => {
            if (!active) return;
            setAnnouncements(res.announcements);
            setAnnouncementsError(res.error);
            setAnnouncementsLoading(false);
          });
          try {
            const [data, reqs, open] = await Promise.all([
              teamService.getMyTeam(evt.id),
              teamService.getTeamRequests(evt.id).catch(() => ({
                ok: true as const,
                outgoing: [] as TeamJoinRequest[],
                incoming: [] as TeamJoinRequest[],
              })),
              teamService.getOpenTeams(evt.id).catch(() => ({
                ok: true as const,
                openTeams: [] as OpenTeamSummary[],
              })),
            ]);
            if (!active) return;
            setTeam(data.team);
            setSubmission(data.submission);
            setOutgoingRequests(reqs.outgoing);
            setIncomingRequests(reqs.incoming);
            setOpenTeams(open.openTeams);
          } catch (err) {
            if (!active) return;
            setApiError(
              err instanceof Error
                ? err.message
                : 'Team service is currently unavailable. Please try again later.'
            );
          }
        } else if (active) {
          setAnnouncementsLoading(false);
        }
      } finally {
        if (active) setLoading(false);
      }
    };
    void run();
    window.scrollTo({ top: 0 });
    return () => {
      active = false;
    };
  }, [eventId]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-12 space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  if (!event) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <EmptyState
          title="Hackathon Not Found"
          description="We could not locate this hackathon event."
          action={<Button variant="primary" onClick={() => navigate('/events')}>Browse Events</Button>}
        />
      </div>
    );
  }

  if (getEventType(event) !== 'hackathon') {
    return (
      <div className="min-h-[60vh] flex items-center justify-center">
        <EmptyState
          title="Not a Hackathon"
          description="Team workspaces are only available for hackathon events."
          action={<Button variant="primary" onClick={() => navigate(`/events/${event.id}`)}>Back to Event</Button>}
        />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F8F9FA] py-8 sm:py-12">
      <SEO
        title={`Team Workspace — ${event.title} | Kaizen Q Events`}
        description={`Manage your hackathon team and submit your project for ${event.title}.`}
        noindex={true}
      />
      <div className="max-w-4xl mx-auto px-4 sm:px-6 space-y-6">
        <button
          type="button"
          onClick={() => navigate(`/events/${event.id}`)}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F6368] hover:text-[#1A1A2E] transition-colors"
        >
          <ChevronLeft size={18} />
          Back to Event Details
        </button>

        <div className="bg-white rounded-2xl border border-[#E8EAED] p-6 shadow-sm flex items-start justify-between gap-4 flex-wrap">
          <div>
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#B78103] bg-[#FFF8E1] border border-[#FFE082] px-2.5 py-0.5 rounded-full">
              <Trophy size={12} /> Hackathon Team Workspace
            </span>
            <h1 className="text-2xl font-extrabold text-[#1A1A2E] mt-2">{event.title}</h1>
            {event.hackathonConfig?.prizePool && (
              <p className="text-xs font-semibold text-[#34A853] mt-1">
                Prize Pool: {event.hackathonConfig.prizePool}
              </p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/events/${event.id}/leaderboard`)}
            >
              <Award size={14} className="mr-1.5" /> Leaderboard
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(`/projects?eventId=${encodeURIComponent(event.id)}`)}
            >
              <Globe size={14} className="mr-1.5" /> Showcase
            </Button>
          </div>
        </div>

        <AnnouncementsFeed
          announcements={announcements}
          loading={announcementsLoading}
          error={announcementsError}
          title="Hackathon Announcements"
          subtitle={`Important notices for ${event.title} and general platform updates.`}
          emptyMessage="No hackathon announcements posted yet."
          onRetry={() => void loadAnnouncements(event.id)}
        />

        {apiError && (
          <div className="p-4 rounded-xl text-xs bg-[#FFEBEE] text-[#C62828] border border-[#FFCDD2] flex items-start gap-2">
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{apiError}</span>
          </div>
        )}

        {user && (
          <TeamManagerCard
            event={event}
            team={team}
            openTeams={openTeams}
            outgoingRequests={outgoingRequests}
            incomingRequests={incomingRequests}
            currentUid={user.uid}
            defaultDisplayName={user.displayName || user.email || ''}
            onRefresh={loadWorkspace}
          />
        )}

        {user && team && (
          <ProjectSubmissionForm
            key={team.teamId}
            event={event}
            team={team}
            submission={submission}
            currentUid={user.uid}
            onRefresh={loadWorkspace}
          />
        )}

        <ResourcesAndMentorsSection eventId={event.id} />
      </div>
    </div>
  );
};

export default HackathonWorkspacePage;
