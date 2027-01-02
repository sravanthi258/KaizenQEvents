import { apiFetch } from './apiClient';
import type {
  AnnouncementPriority,
  AnnouncementRecord,
  AnnouncementScope,
  Event,
  EventMode,
  EventStatus,
  EventType,
  HackathonConfig,
} from '../types';

export interface AdminEventInput {
  id: string;
  title: string;
  shortDescription?: string;
  description?: string;
  category?: string;
  type: EventType;
  mode: EventMode;
  status: EventStatus;
  published: boolean;
  date?: string;
  endDate?: string;
  time?: string;
  endTime?: string;
  city?: string;
  state?: string;
  imageUrl?: string;
  bannerUrl?: string;
  isPaid: boolean;
  price: number;
  maxAttendees?: number | null;
  hackathonConfig?: HackathonConfig;
}

export interface AdminCoupon {
  code: string;
  active: boolean;
  discountType: 'percent' | 'flat';
  discountValue: number;
  usedCount: number;
  maxUses?: number;
  expiresAt?: string;
  eventIds?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export interface AdminAuditLog {
  id: string;
  action: string;
  actorUid: string;
  actorEmail: string;
  actorRole: string;
  targetType: string;
  targetId: string;
  summary: string;
  metadata?: Record<string, string | number | boolean | null>;
  createdAtIso: string;
}

export type ModerationType = 'teams' | 'submissions' | 'registrations';
export type SubmissionStatusFilter = 'all' | 'draft' | 'final' | 'locked' | 'reopened';
export type ModerationAction =
  | 'lockTeam'
  | 'unlockTeam'
  | 'flagSubmission'
  | 'unflagSubmission'
  | 'lockSubmission'
  | 'unlockSubmission'
  | 'reopenSubmission'
  | 'approveShowcase'
  | 'revokeShowcase'
  | 'featureSubmission'
  | 'unfeatureSubmission'
  | 'cancelRegistration';

/**
 * Authenticated client for Admin/Organizer Event Management, Coupons, Moderation & Audit Logs.
 */
export const adminApiService = {
  listEvents: async (limit = 50): Promise<{ ok: true; events: Event[] }> => {
    return apiFetch(`/api/admin/events?limit=${encodeURIComponent(String(limit))}`, {
      method: 'GET',
    });
  },

  createEvent: async (input: AdminEventInput): Promise<{ ok: true; event: Event }> => {
    return apiFetch('/api/admin/events', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateEvent: async (
    patch: Partial<AdminEventInput> & { id: string }
  ): Promise<{ ok: true; event: Event }> => {
    return apiFetch('/api/admin/events', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteEvent: async (id: string): Promise<{ ok: true; deletedId: string }> => {
    return apiFetch(`/api/admin/events?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  listCoupons: async (limit = 50): Promise<{ ok: true; coupons: AdminCoupon[] }> => {
    return apiFetch(`/api/admin/coupons?limit=${encodeURIComponent(String(limit))}`, {
      method: 'GET',
    });
  },

  createCoupon: async (input: {
    code: string;
    discountType: 'percent' | 'flat';
    discountValue: number;
    maxUses?: number | null;
    expiresAt?: string | null;
    eventIds?: string[];
    active?: boolean;
  }): Promise<{ ok: true; coupon: AdminCoupon }> => {
    return apiFetch('/api/admin/coupons', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateCoupon: async (patch: {
    code: string;
    active?: boolean;
    maxUses?: number | null;
    expiresAt?: string | null;
    eventIds?: string[];
  }): Promise<{ ok: true; coupon: AdminCoupon }> => {
    return apiFetch('/api/admin/coupons', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  listModeration: async (
    type: ModerationType,
    eventId?: string,
    limit = 50,
    submissionStatus?: SubmissionStatusFilter,
    cursor?: string | null
  ): Promise<{
    ok: true;
    type: ModerationType;
    items: Record<string, unknown>[];
    hasMore?: boolean;
    nextCursor?: string | null;
    truncated?: boolean;
  }> => {
    const qs = new URLSearchParams({ type, limit: String(limit) });
    if (eventId?.trim()) qs.set('eventId', eventId.trim());
    if (type === 'submissions' && submissionStatus && submissionStatus !== 'all') {
      qs.set('submissionStatus', submissionStatus);
    }
    if (cursor?.trim()) qs.set('cursor', cursor.trim());
    return apiFetch(`/api/admin/moderation?${qs.toString()}`, { method: 'GET' });
  },

  getSubmissionById: async (
    targetId: string
  ): Promise<{ ok: true; submission: Record<string, unknown> | null; targetFound: boolean }> => {
    const qs = new URLSearchParams({ type: 'submissions', targetId: targetId.trim() });
    const res = await apiFetch<{
      ok: true;
      items: Record<string, unknown>[];
      targetFound?: boolean;
    }>(`/api/admin/moderation?${qs.toString()}`, { method: 'GET' });
    const submission = res.items?.[0] ?? null;
    return {
      ok: true,
      submission,
      targetFound: res.targetFound ?? Boolean(submission),
    };
  },

  moderate: async (params: {
    action: ModerationAction;
    targetId: string;
    note?: string;
  }): Promise<{ ok: true; submission?: Record<string, unknown>; [key: string]: unknown }> => {
    return apiFetch('/api/admin/moderation', {
      method: 'POST',
      body: JSON.stringify(params),
    });
  },

  listAuditLogs: async (
    optionsOrLimit:
      | number
      | { limit?: number; targetType?: string; targetId?: string; cursor?: string | null } = 50
  ): Promise<{
    ok: true;
    logs: AdminAuditLog[];
    hasMore?: boolean;
    nextCursor?: string | null;
    truncated?: boolean;
  }> => {
    const opts = typeof optionsOrLimit === 'number' ? { limit: optionsOrLimit } : optionsOrLimit;
    const qs = new URLSearchParams({ limit: String(opts.limit ?? 50) });
    if (opts.targetType?.trim()) qs.set('targetType', opts.targetType.trim());
    if (opts.targetId?.trim()) qs.set('targetId', opts.targetId.trim());
    if (opts.cursor?.trim()) qs.set('cursor', opts.cursor.trim());
    return apiFetch(`/api/admin/audit-logs?${qs.toString()}`, { method: 'GET' });
  },

  listAnnouncements: async (
    eventId?: string,
    limit = 50
  ): Promise<{ ok: true; announcements: AnnouncementRecord[] }> => {
    const qs = new URLSearchParams({ limit: String(limit) });
    if (eventId?.trim()) qs.set('eventId', eventId.trim());
    return apiFetch(`/api/admin/announcements?${qs.toString()}`, { method: 'GET' });
  },

  createAnnouncement: async (input: {
    title: string;
    body: string;
    scope: AnnouncementScope;
    eventId?: string | null;
    priority?: AnnouncementPriority;
    pinned?: boolean;
    published: boolean;
  }): Promise<{ ok: true; announcement: AnnouncementRecord }> => {
    return apiFetch('/api/admin/announcements', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },

  updateAnnouncement: async (patch: {
    id: string;
    title?: string;
    body?: string;
    scope?: AnnouncementScope;
    eventId?: string | null;
    priority?: AnnouncementPriority;
    pinned?: boolean;
    published?: boolean;
  }): Promise<{ ok: true; announcement: AnnouncementRecord }> => {
    return apiFetch('/api/admin/announcements', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },

  deleteAnnouncement: async (id: string): Promise<{ ok: true; deletedId: string }> => {
    return apiFetch(`/api/admin/announcements?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
