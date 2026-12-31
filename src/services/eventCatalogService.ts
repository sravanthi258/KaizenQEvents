import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { events as staticEvents } from '../data/events';
import { parseLocalDate } from '../utils';
import type { Event, EventMode, EventType, SearchFilters } from '../types';

export type EventDataSource = 'firestore' | 'merged' | 'config-fallback';

export interface EventCatalogResult {
  events: Event[];
  source: EventDataSource;
  firestoreCount: number;
  error: string | null;
}

/**
 * Determine whether an event is a hackathon.
 */
export function getEventType(event: Event): EventType {
  if (event.type === 'hackathon') return 'hackathon';
  if (event.category === 'Hackathon') return 'hackathon';
  if (event.tags?.some((t) => t.toLowerCase().includes('hackathon'))) return 'hackathon';
  return 'event';
}

/**
 * Derive Online / Offline / Hybrid delivery mode from event metadata.
 */
export function getEventMode(event: Event): EventMode {
  if (event.mode === 'online' || event.mode === 'offline' || event.mode === 'hybrid') {
    return event.mode;
  }
  const locationText = `${event.city || ''} ${event.state || ''} ${event.venue?.name || ''} ${event.venue?.address || ''}`.toLowerCase();
  const isOnline =
    locationText.includes('online') ||
    locationText.includes('virtual') ||
    locationText.includes('google meet') ||
    locationText.includes('zoom');
  const isHybrid = locationText.includes('hybrid');
  if (isHybrid) return 'hybrid';
  return isOnline ? 'online' : 'offline';
}

/**
 * Human-readable duration label derived from event date range or schedule length.
 * Fixes the legacy `event.id === 'evt-001'` check and avoids UTC date shifts.
 */
export function getEventDurationLabel(event: Event): string {
  const isHackathon = getEventType(event) === 'hackathon';
  const noun = isHackathon ? 'Hackathon' : event.category === 'Workshop' ? 'Workshop' : 'Bootcamp';
  const start = parseLocalDate(event.date);
  const end = parseLocalDate(event.endDate || event.date);

  if (start && end) {
    const diffDays = Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
    const scheduleDays = event.schedule?.length || 0;
    const days = scheduleDays > diffDays && scheduleDays <= 14 ? scheduleDays : diffDays;
    if (Number.isFinite(days) && days > 0) {
      return `${days} ${days === 1 ? 'Day' : 'Days'} ${noun}`;
    }
  }
  if (isHackathon) return 'Hackathon';
  return event.category;
}

/**
 * Consistent human-readable venue/mode label derived from the event document.
 */
export function getEventLocationLabel(event: Event): string {
  const mode = getEventMode(event);
  if (event.venue?.name && event.venue.name.trim() && event.venue.name.trim() !== 'TBA') {
    return event.venue.name.trim();
  }
  if (mode === 'online') {
    return 'Online Live Workshop (Google Meet / Zoom)';
  }
  if (mode === 'hybrid') {
    return event.city ? `Hybrid (${event.city})` : 'Hybrid Mode';
  }
  return event.city || 'In-Person Event';
}

/**
 * Authoritative paid-event price validation helper.
 * Never falls back to a hardcoded price (e.g. ₹1).
 */
export function isEventPriceValid(event: Event): boolean {
  if (!event.isPaid) return true;
  return typeof event.price === 'number' && Number.isFinite(event.price) && event.price > 0;
}

/**
 * Safely map a Firestore document to the Event domain type.
 */
function normalizeFirestoreEvent(id: string, raw: Record<string, unknown>): Event | null {
  if (typeof raw.title !== 'string' || !raw.title.trim()) {
    return null;
  }

  return {
    id,
    type: raw.type === 'hackathon' ? 'hackathon' : 'event',
    mode:
      raw.mode === 'online' || raw.mode === 'offline' || raw.mode === 'hybrid'
        ? raw.mode
        : undefined,
    published: raw.published !== false,
    title: raw.title,
    shortDescription: typeof raw.shortDescription === 'string' ? raw.shortDescription : '',
    description: typeof raw.description === 'string' ? raw.description : '',
    category: (typeof raw.category === 'string' ? raw.category : 'Bootcamp') as Event['category'],
    status: (typeof raw.status === 'string' ? raw.status : 'Coming Soon') as Event['status'],
    date: typeof raw.date === 'string' ? raw.date : '',
    endDate: typeof raw.endDate === 'string' ? raw.endDate : undefined,
    time: typeof raw.time === 'string' ? raw.time : '',
    endTime: typeof raw.endTime === 'string' ? raw.endTime : undefined,
    city: typeof raw.city === 'string' ? raw.city : 'Online Mode',
    state: typeof raw.state === 'string' ? raw.state : '',
    imageUrl: typeof raw.imageUrl === 'string' ? raw.imageUrl : '',
    bannerUrl: typeof raw.bannerUrl === 'string' ? raw.bannerUrl : (typeof raw.imageUrl === 'string' ? raw.imageUrl : ''),
    organizers: Array.isArray(raw.organizers) ? (raw.organizers as Event['organizers']) : [],
    speakers: Array.isArray(raw.speakers) ? (raw.speakers as Event['speakers']) : [],
    schedule: Array.isArray(raw.schedule) ? (raw.schedule as Event['schedule']) : [],
    partners: Array.isArray(raw.partners) ? (raw.partners as Event['partners']) : [],
    venue: (raw.venue && typeof raw.venue === 'object'
      ? raw.venue
      : { name: 'TBA', address: 'TBA', city: typeof raw.city === 'string' ? raw.city : 'Online', state: '' }) as Event['venue'],
    discussions: Array.isArray(raw.discussions) ? (raw.discussions as Event['discussions']) : [],
    tasks: Array.isArray(raw.tasks) ? (raw.tasks as Event['tasks']) : undefined,
    whatYoullLearn: Array.isArray(raw.whatYoullLearn) ? (raw.whatYoullLearn as string[]) : [],
    whatsIncluded: Array.isArray(raw.whatsIncluded) ? (raw.whatsIncluded as string[]) : [],
    tags: Array.isArray(raw.tags) ? (raw.tags as string[]) : [],
    whatsappGroupUrl: typeof raw.whatsappGroupUrl === 'string' ? raw.whatsappGroupUrl : undefined,
    maxAttendees: typeof raw.maxAttendees === 'number' ? raw.maxAttendees : undefined,
    currentAttendees: typeof raw.currentAttendees === 'number' ? raw.currentAttendees : undefined,
    originalPrice: typeof raw.originalPrice === 'number' ? raw.originalPrice : undefined,
    price: typeof raw.price === 'number' ? raw.price : undefined,
    isPaid: raw.isPaid === true,
    hackathonConfig: raw.hackathonConfig && typeof raw.hackathonConfig === 'object'
      ? (raw.hackathonConfig as Event['hackathonConfig'])
      : undefined,
    faqs: Array.isArray(raw.faqs) ? (raw.faqs as Event['faqs']) : undefined,
    createdBy: typeof raw.createdBy === 'string' ? raw.createdBy : undefined,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

/**
 * Filter a list of events by search, category, type, mode, location, date, status, and tab.
 */
export function filterEvents(sourceEvents: Event[], filters: Partial<SearchFilters>): Event[] {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  let result = [...sourceEvents];

  // Tab filter
  if (filters.tab === 'upcoming') {
    result = result.filter((e) => {
      const eventEnd = new Date(e.endDate || e.date);
      return Number.isFinite(eventEnd.getTime()) && eventEnd >= now;
    });
  } else if (filters.tab === 'open') {
    result = result.filter((e) => e.status === 'Open');
  } else if (filters.tab === 'closed') {
    result = result.filter((e) => e.status === 'Closed');
  } else if (filters.tab === 'past') {
    result = result.filter((e) => {
      const eventEnd = new Date(e.endDate || e.date);
      return Number.isFinite(eventEnd.getTime()) && eventEnd < now;
    });
  }

  // Type filter (all / event / hackathon)
  if (filters.eventType && filters.eventType !== 'all') {
    result = result.filter((e) => getEventType(e) === filters.eventType);
  }

  // Mode filter (all / online / offline / hybrid)
  if (filters.mode && filters.mode !== 'all') {
    result = result.filter((e) => getEventMode(e) === filters.mode);
  }

  // Text query
  if (filters.query && filters.query.trim() !== '') {
    const q = filters.query.trim().toLowerCase();
    result = result.filter(
      (e) =>
        e.title.toLowerCase().includes(q) ||
        e.category.toLowerCase().includes(q) ||
        e.city.toLowerCase().includes(q) ||
        e.state.toLowerCase().includes(q) ||
        e.shortDescription.toLowerCase().includes(q) ||
        e.tags?.some((t) => t.toLowerCase().includes(q))
    );
  }

  // Category filter
  if (filters.category && filters.category !== 'All') {
    result = result.filter(
      (e) =>
        e.category === filters.category ||
        (e.tags && filters.category && e.tags.some((t) => t.toLowerCase() === filters.category!.toLowerCase()))
    );
  }

  // Location filter
  if (filters.location && filters.location.trim() !== '') {
    const loc = filters.location.toLowerCase();
    result = result.filter(
      (e) =>
        e.city.toLowerCase().includes(loc) ||
        e.state.toLowerCase().includes(loc)
    );
  }

  // Status filter
  if (filters.status && filters.status !== 'All') {
    result = result.filter((e) => e.status === filters.status);
  }

  // Date range filter
  if (filters.dateRange && filters.dateRange !== 'all') {
    const msPerDay = 86400000;
    result = result.filter((e) => {
      const diff = new Date(e.date).getTime() - now.getTime();
      if (filters.dateRange === 'this-week') return diff >= 0 && diff <= 7 * msPerDay;
      if (filters.dateRange === 'this-month') return diff >= 0 && diff <= 30 * msPerDay;
      if (filters.dateRange === 'next-month') return diff > 30 * msPerDay && diff <= 60 * msPerDay;
      return true;
    });
  }

  // Sort: Open upcoming first (soonest date), then closed/past (most recent first)
  result.sort((a, b) => {
    const aOpen = a.status === 'Open' ? 0 : 1;
    const bOpen = b.status === 'Open' ? 0 : 1;
    if (aOpen !== bOpen) return aOpen - bOpen;
    const aTime = new Date(a.date).getTime() || 0;
    const bTime = new Date(b.date).getTime() || 0;
    return aOpen === 0 ? aTime - bTime : bTime - aTime;
  });

  return result;
}

/**
 * Load published events & hackathons from Cloud Firestore.
 * Preserves existing repository event entries from `src/data/events.ts` for IDs not yet
 * present in Firestore, and surfaces Firestore errors explicitly (never fabricates mock data).
 */
export const eventCatalogService = {
  loadPublishedEvents: async (): Promise<EventCatalogResult> => {
    try {
      const eventsQuery = query(collection(db, 'events'), where('published', '==', true));
      const snapshot = await getDocs(eventsQuery);

      const firestoreEvents: Event[] = [];
      const seenIds = new Set<string>();

      snapshot.forEach((docSnap) => {
        const normalized = normalizeFirestoreEvent(docSnap.id, docSnap.data() as Record<string, unknown>);
        if (normalized) {
          firestoreEvents.push(normalized);
          seenIds.add(normalized.id);
        }
      });

      if (firestoreEvents.length === 0) {
        return {
          events: [...staticEvents],
          source: 'config-fallback',
          firestoreCount: 0,
          error: null,
        };
      }

      // Preserve existing repository events that haven't been migrated into Firestore yet
      const remainingStatic = staticEvents.filter((evt) => !seenIds.has(evt.id));
      return {
        events: [...firestoreEvents, ...remainingStatic],
        source: remainingStatic.length > 0 ? 'merged' : 'firestore',
        firestoreCount: firestoreEvents.length,
        error: null,
      };
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to load live events from Firestore.';
      return {
        events: [...staticEvents],
        source: 'config-fallback',
        firestoreCount: 0,
        error: message,
      };
    }
  },

  /**
   * Load a single published event/hackathon from Cloud Firestore, falling back to
   * existing repository event config (`src/data/events.ts`) if not yet migrated.
   */
  loadEventById: async (eventId: string): Promise<Event | undefined> => {
    const cleanId = eventId.trim();
    if (!cleanId) return undefined;

    try {
      const snap = await getDoc(doc(db, 'events', cleanId));
      if (snap.exists()) {
        const data = snap.data() as Record<string, unknown>;
        if (data.published !== false) {
          const normalized = normalizeFirestoreEvent(snap.id, data);
          if (normalized) return normalized;
        }
      }
    } catch {
      // Fall back gracefully to existing repository catalog entry
    }

    return staticEvents.find((e) => e.id === cleanId);
  },
};
