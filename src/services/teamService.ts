import { apiFetch } from './apiClient';
import type { HackathonSubmission, TeamRecord } from '../types';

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
  title: string;
  tagline: string;
  description: string;
  track?: string;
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
};
