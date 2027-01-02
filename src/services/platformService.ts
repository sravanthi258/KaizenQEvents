import { apiFetch, ApiClientError } from './apiClient';
import type {
  AnalyticsOverview,
  CertificateType,
  EventResource,
  EventResultsRecord,
  IssuedCertificate,
  JudgeAssignment,
  JudgeScoreRecord,
  JudgingCriterion,
  LeaderboardEntry,
  MentorProfile,
  MentorRequest,
  MentorRequestStatus,
  NotificationPreferences,
  NotificationRecord,
  PublicProjectSummary,
  ResourceCategory,
  ScoreStatus,
} from '../types';

const API_BASE_URL = (() => {
  try {
    const raw = import.meta.env.VITE_API_BASE_URL;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
})();

async function publicFetch<T>(path: string): Promise<T> {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  const response = await fetch(`${API_BASE_URL}${normalized}`, { method: 'GET' });
  if (!response.ok) {
    let code = 'API_ERROR';
    let message = `Request failed with status ${response.status}.`;
    try {
      const data = (await response.json()) as { error?: { code?: string; message?: string } };
      if (data?.error?.code && data?.error?.message) {
        code = data.error.code;
        message = data.error.message;
      }
    } catch {
      // Ignore non-JSON error body
    }
    throw new ApiClientError(response.status, code, message);
  }
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new ApiClientError(503, 'API_UNAVAILABLE', 'Backend API endpoint is unavailable in this environment.');
  }
  return (await response.json()) as T;
}

export const platformService = {
  // Stage 2B — Resources
  getResources: async (params: { eventId?: string; category?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.eventId) qs.set('eventId', params.eventId);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.q?.trim()) qs.set('q', params.q.trim());
    return publicFetch<{ ok: true; resources: EventResource[] }>(
      `/api/hackathons/resources?${qs.toString()}`
    );
  },
  adminListResources: (eventId?: string) => {
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    return apiFetch<{ ok: true; resources: EventResource[] }>(`/api/admin/resources${qs}`, { method: 'GET' });
  },
  adminCreateResource: (input: {
    eventId: string;
    title: string;
    description: string;
    category: ResourceCategory;
    url: string;
    tags?: string[];
    published?: boolean;
    pinned?: boolean;
  }) => apiFetch<{ ok: true; resource: EventResource }>('/api/admin/resources', { method: 'POST', body: JSON.stringify(input) }),
  adminUpdateResource: (patch: Partial<EventResource> & { id: string }) =>
    apiFetch<{ ok: true; resource: EventResource }>('/api/admin/resources', { method: 'PATCH', body: JSON.stringify(patch) }),
  adminDeleteResource: (id: string) =>
    apiFetch<{ ok: true; deletedId: string }>(`/api/admin/resources?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Stage 2B — Mentors & Support Requests
  getMentors: async (params: { eventId?: string; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.eventId) qs.set('eventId', params.eventId);
    if (params.q?.trim()) qs.set('q', params.q.trim());
    return publicFetch<{ ok: true; mentors: MentorProfile[] }>(
      `/api/hackathons/mentors?${qs.toString()}`
    );
  },
  getMentorRequests: (eventId?: string) => {
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    return apiFetch<{ ok: true; requests: MentorRequest[] }>(`/api/hackathons/mentor-requests${qs}`, { method: 'GET' });
  },
  createMentorRequest: (input: {
    eventId: string;
    mentorId: string;
    topic: string;
    message: string;
    preferredSlot?: string;
  }) => apiFetch<{ ok: true; request: MentorRequest }>('/api/hackathons/mentor-requests', { method: 'POST', body: JSON.stringify(input) }),
  updateMentorRequest: (input: { requestId: string; status?: MentorRequestStatus; reply?: string }) =>
    apiFetch<{ ok: true; request: MentorRequest }>('/api/hackathons/mentor-requests', { method: 'PATCH', body: JSON.stringify(input) }),
  adminListMentors: () =>
    apiFetch<{ ok: true; mentors: MentorProfile[] }>('/api/admin/mentors', { method: 'GET' }),
  adminCreateMentor: (input: {
    name: string;
    role: string;
    company: string;
    bio: string;
    expertise: string[];
    availability: string;
    imageUrl?: string;
    linkedin?: string;
    eventIds?: string[];
    uid?: string;
    active?: boolean;
  }) => apiFetch<{ ok: true; mentor: MentorProfile }>('/api/admin/mentors', { method: 'POST', body: JSON.stringify(input) }),
  adminUpdateMentor: (patch: Partial<MentorProfile> & { id: string }) =>
    apiFetch<{ ok: true; mentor: MentorProfile }>('/api/admin/mentors', { method: 'PATCH', body: JSON.stringify(patch) }),
  adminDeleteMentor: (id: string) =>
    apiFetch<{ ok: true; deletedId: string }>(`/api/admin/mentors?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Stage 2C — Public Project Showcase
  getPublicProjects: (params: { eventId?: string; track?: string; featured?: boolean; q?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.eventId) qs.set('eventId', params.eventId);
    if (params.track && params.track !== 'all') qs.set('track', params.track);
    if (params.featured) qs.set('featured', 'true');
    if (params.q?.trim()) qs.set('q', params.q.trim());
    return publicFetch<{ ok: true; projects: PublicProjectSummary[] }>(
      `/api/hackathons/projects?${qs.toString()}`
    );
  },
  getPublicProjectById: (submissionId: string) =>
    publicFetch<{ ok: true; project: PublicProjectSummary }>(
      `/api/hackathons/projects?id=${encodeURIComponent(submissionId)}`
    ),

  // Stage 2D — Judges & Scoring
  getJudgeAssignments: (eventId?: string) => {
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    return apiFetch<{
      ok: true;
      assignments: JudgeAssignment[];
      events: { id: string; title: string; resultsPublished: boolean; criteria: JudgingCriterion[] }[];
      submissions: {
        submissionId: string;
        eventId: string;
        teamId: string;
        teamName: string;
        title: string;
        tagline: string;
        description: string;
        track: string;
        repoUrl: string;
        demoUrl: string;
        videoUrl: string;
        deckUrl: string;
        finalizedAt: string | null;
        hasConflict: boolean;
      }[];
      scores: JudgeScoreRecord[];
    }>(`/api/judge/assignments${qs}`, { method: 'GET' });
  },
  saveJudgeScore: (input: {
    eventId: string;
    submissionId: string;
    criteriaScores: Record<string, number>;
    feedback: string;
    status: ScoreStatus;
  }) => apiFetch<{ ok: true; score: JudgeScoreRecord }>('/api/judge/scores', { method: 'POST', body: JSON.stringify(input) }),
  adminListJudges: (eventId?: string) => {
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    return apiFetch<{ ok: true; assignments: JudgeAssignment[]; scores: JudgeScoreRecord[] }>(`/api/admin/judges${qs}`, { method: 'GET' });
  },
  adminAssignJudge: (input: { eventId: string; judgeEmail: string; judgeName?: string }) =>
    apiFetch<{ ok: true; assignment: JudgeAssignment }>('/api/admin/judges', { method: 'POST', body: JSON.stringify(input) }),
  adminUpdateRubric: (eventId: string, criteria: JudgingCriterion[]) =>
    apiFetch<{ ok: true; eventId: string; criteria: JudgingCriterion[] }>('/api/admin/judges', { method: 'PATCH', body: JSON.stringify({ eventId, criteria }) }),
  adminRemoveJudge: (id: string) =>
    apiFetch<{ ok: true; deletedId: string }>(`/api/admin/judges?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Stage 2E — Leaderboard & Results
  getLeaderboard: (eventId: string, track?: string) => {
    const qs = new URLSearchParams({ eventId });
    if (track && track !== 'all') qs.set('track', track);
    return publicFetch<{
      ok: true;
      published: boolean;
      eventId: string;
      eventTitle: string;
      publishedAt?: string | null;
      criteria: JudgingCriterion[];
      entries: LeaderboardEntry[];
    }>(`/api/hackathons/leaderboard?${qs.toString()}`);
  },
  adminGetResults: (eventId: string) =>
    apiFetch<{ ok: true; results: EventResultsRecord & { eventTitle?: string } }>(`/api/admin/results?eventId=${encodeURIComponent(eventId)}`, { method: 'GET' }),
  adminSaveResults: (input: { eventId: string; placements?: Record<string, string>; approved?: boolean }) =>
    apiFetch<{ ok: true; results: EventResultsRecord }>('/api/admin/results', { method: 'POST', body: JSON.stringify(input) }),
  adminPublishResults: (eventId: string, resultsPublished: boolean) =>
    apiFetch<{ ok: true; eventId: string; resultsPublished: boolean }>('/api/admin/results', { method: 'PATCH', body: JSON.stringify({ eventId, resultsPublished }) }),

  // Stage 3 — Certificates
  getMyCertificates: () =>
    apiFetch<{ ok: true; certificates: IssuedCertificate[] }>('/api/ops/certificates', { method: 'GET' }),
  adminListCertificates: (eventId?: string) => {
    const qs = eventId ? `?eventId=${encodeURIComponent(eventId)}` : '';
    return apiFetch<{ ok: true; certificates: IssuedCertificate[] }>(`/api/admin/certificates${qs}`, { method: 'GET' });
  },
  adminIssueCertificate: (input: {
    eventId: string;
    uid: string;
    recipientName?: string;
    type: CertificateType;
    placementLabel?: string;
    template?: 'classic' | 'modern' | 'winner_gold';
  }) => apiFetch<{ ok: true; certificate: IssuedCertificate }>('/api/admin/certificates', { method: 'POST', body: JSON.stringify(input) }),
  adminToggleCertificateRevoke: (certificateId: string, revoked: boolean) =>
    apiFetch<{ ok: true; certificateId: string; revoked: boolean }>('/api/admin/certificates', { method: 'PATCH', body: JSON.stringify({ certificateId, revoked }) }),

  // Stage 4 — Notifications
  getNotifications: () =>
    apiFetch<{ ok: true; notifications: NotificationRecord[]; unreadCount: number; preferences: NotificationPreferences }>('/api/ops/notifications', { method: 'GET' }),
  markNotificationRead: (id: string, read = true) =>
    apiFetch<{ ok: true; id: string; read: boolean }>('/api/ops/notifications', { method: 'PATCH', body: JSON.stringify({ id, read }) }),
  markAllNotificationsRead: () =>
    apiFetch<{ ok: true; updated: number }>('/api/ops/notifications', { method: 'PATCH', body: JSON.stringify({ markAllRead: true }) }),
  updateNotificationPreferences: (preferences: Partial<NotificationPreferences>) =>
    apiFetch<{ ok: true; preferences: NotificationPreferences }>('/api/ops/notifications', { method: 'PATCH', body: JSON.stringify({ preferences }) }),

  // Stage 5 — Live Analytics
  adminGetAnalytics: (params: { eventId?: string; from?: string; to?: string } = {}) => {
    const qs = new URLSearchParams();
    if (params.eventId) qs.set('eventId', params.eventId);
    if (params.from) qs.set('from', params.from);
    if (params.to) qs.set('to', params.to);
    return apiFetch<{ ok: true; analytics: AnalyticsOverview }>(`/api/admin/analytics?${qs.toString()}`, { method: 'GET' });
  },
};
