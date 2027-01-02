import { apiFetch } from './apiClient';
import type {
  HackathonSubmission,
  OpenTeamSummary,
  SubmissionStatus,
  TeamJoinRequest,
  TeamRecord,
} from '../types';

export interface SelfTeamResponse {
  ok: true;
  scope: 'self';
  team: TeamRecord | null;
  submission: HackathonSubmission | null;
}

export interface AllTeamsResponse {
  ok: true;
  scope: 'all';
  teams: TeamRecord[];
  submissions: HackathonSubmission[];
}

export type TeamManageAction =
  | 'leave'
  | 'removeMember'
  | 'regenerateInvite'
  | 'lockTeam'
  | 'disband';

export interface ProjectSubmissionInput {
  teamId: string;
  submissionStatus?: SubmissionStatus;
  isPublic?: boolean;
  title: string;
  tagline: string;
  description: string;
  track?: string;
  techStack?: string[];
  imageUrl?: string;
  repoUrl: string;
  demoUrl?: string;
  videoUrl?: string;
  deckUrl?: string;
}

/**
 * Authenticated client for server-side Hackathon Team Management & Submissions (`/api/*`).
 * All team joins, invite codes, leader actions, and submissions are enforced server-side.
 */
export const teamService = {
  getMyTeam: async (eventId: string): Promise<SelfTeamResponse> => {
    const query = new URLSearchParams({ eventId });
    return apiFetch<SelfTeamResponse>(`/api/hackathons/teams?${query.toString()}`, {
      method: 'GET',
    });
  },

  getAllTeams: async (eventId: string, limit = 50): Promise<AllTeamsResponse> => {
    const query = new URLSearchParams({
      eventId,
      scope: 'all',
      limit: String(limit),
    });
    return apiFetch<AllTeamsResponse>(`/api/hackathons/teams?${query.toString()}`, {
      method: 'GET',
    });
  },

  createTeam: async (params: {
    eventId: string;
    teamName: string;
    track?: string;
    memberName?: string;
  }): Promise<{ ok: true; team: TeamRecord }> => {
    return apiFetch<{ ok: true; team: TeamRecord }>('/api/teams/create', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  joinTeam: async (params: {
    inviteCode: string;
    memberName?: string;
  }): Promise<{ ok: true; team: TeamRecord }> => {
    return apiFetch<{ ok: true; team: TeamRecord }>('/api/teams/join', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  manageTeam: async (params: {
    teamId: string;
    action: TeamManageAction;
    targetUid?: string;
  }): Promise<{ ok: true; action: TeamManageAction; [key: string]: unknown }> => {
    return apiFetch<{ ok: true; action: TeamManageAction; [key: string]: unknown }>(
      '/api/teams/manage',
      {
        method: 'POST',
        body: JSON.stringify(params),
      }
    );
  },

  submitProject: async (
    payload: ProjectSubmissionInput
  ): Promise<{ ok: true; submission: HackathonSubmission }> => {
    return apiFetch<{ ok: true; submission: HackathonSubmission }>('/api/hackathons/submit', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  getOpenTeams: async (eventId: string): Promise<{ ok: true; openTeams: OpenTeamSummary[] }> => {
    const query = new URLSearchParams({ eventId, discover: 'true' });
    return apiFetch<{ ok: true; openTeams: OpenTeamSummary[] }>(
      `/api/teams/requests?${query.toString()}`,
      { method: 'GET' }
    );
  },

  getTeamRequests: async (
    eventId: string
  ): Promise<{ ok: true; outgoing: TeamJoinRequest[]; incoming: TeamJoinRequest[] }> => {
    const query = new URLSearchParams({ eventId });
    return apiFetch<{ ok: true; outgoing: TeamJoinRequest[]; incoming: TeamJoinRequest[] }>(
      `/api/teams/requests?${query.toString()}`,
      { method: 'GET' }
    );
  },

  requestToJoinTeam: async (params: {
    teamId: string;
    message?: string;
    memberName?: string;
  }): Promise<{ ok: true; request: TeamJoinRequest }> => {
    return apiFetch<{ ok: true; request: TeamJoinRequest }>('/api/teams/requests', {
      method: 'POST',
      body: JSON.stringify({ action: 'request', ...params }),
    });
  },

  reviewJoinRequest: async (params: {
    requestId: string;
    action: 'approve' | 'reject' | 'cancel';
  }): Promise<{ ok: true; requestId: string; status: string }> => {
    return apiFetch<{ ok: true; requestId: string; status: string }>('/api/teams/requests', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },
};
