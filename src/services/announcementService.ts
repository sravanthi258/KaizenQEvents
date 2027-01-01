import type { AnnouncementRecord } from '../types';

const API_BASE_URL = (() => {
  try {
    const raw = import.meta.env.VITE_API_BASE_URL;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
})();

export interface AnnouncementsFetchResult {
  announcements: AnnouncementRecord[];
  error: string | null;
}

/**
 * Fetch ONLY published announcements from the server-side API (`/api/announcements`).
 * - Without filters: returns general published announcements.
 * - With `eventId`: returns general + that event's published announcements.
 * - With `eventIds`: returns general + all matching events' published announcements.
 */
export const announcementService = {
  getPublishedAnnouncements: async (options?: {
    eventId?: string;
    eventIds?: string[];
  }): Promise<AnnouncementsFetchResult> => {
    const qs = new URLSearchParams();
    if (options?.eventId?.trim()) {
      qs.set('eventId', options.eventId.trim());
    } else if (options?.eventIds && options.eventIds.length > 0) {
      const cleaned = Array.from(new Set(options.eventIds.map((id) => id.trim()).filter(Boolean)));
      if (cleaned.length > 0) {
        qs.set('eventIds', cleaned.slice(0, 20).join(','));
      }
    }

    const queryString = qs.toString();
    const url = `${API_BASE_URL}/api/announcements${queryString ? `?${queryString}` : ''}`;

    try {
      const response = await fetch(url, {
        method: 'GET',
        cache: 'no-store',
        headers: { Accept: 'application/json' },
      });
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        return {
          announcements: [],
          error: 'Announcements service is currently unavailable.',
        };
      }
      const data = (await response.json()) as {
        ok?: boolean;
        announcements?: AnnouncementRecord[];
        error?: { message?: string };
      };
      if (!response.ok || data?.ok !== true || !Array.isArray(data.announcements)) {
        return {
          announcements: [],
          error: data?.error?.message || 'Unable to load announcements right now.',
        };
      }
      return {
        announcements: data.announcements,
        error: null,
      };
    } catch {
      return {
        announcements: [],
        error: 'Unable to reach announcements service right now.',
      };
    }
  },
};
