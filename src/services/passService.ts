export interface VerifiedPass {
  eventId: string;
  eventTitle: string;
  fullName: string;
  ticketId: string;
  status: string;
  admissionType: 'FREE' | 'PAID' | 'UNKNOWN';
  issuedAt: string | null;
}

export type PassLookupResult =
  | { status: 'found'; pass: VerifiedPass }
  | { status: 'not_found' }
  | { status: 'unavailable'; message: string };

const API_BASE_URL = (() => {
  try {
    const raw = import.meta.env.VITE_API_BASE_URL;
    return typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  } catch {
    return '';
  }
})();

const TICKET_ID_PATTERN = /^[A-Za-z0-9-]{4,40}$/;

/**
 * Verifies an event pass strictly through the redacted server-side Admin SDK endpoint
 * (`GET /api/passes/verify?ticketId=...`). Never queries Firestore directly from the
 * browser and never falls back to Google Sheets.
 */
export async function verifyPassByTicketId(rawTicketId: string): Promise<PassLookupResult> {
  const targetId = (rawTicketId || '').trim().toUpperCase();
  if (!targetId || !TICKET_ID_PATTERN.test(targetId)) {
    return { status: 'not_found' };
  }

  try {
    const res = await fetch(
      `${API_BASE_URL}/api/passes/verify?ticketId=${encodeURIComponent(targetId)}`,
      { method: 'GET', headers: { Accept: 'application/json' } }
    );
    const contentType = res.headers.get('content-type') || '';

    if (!contentType.includes('application/json')) {
      return {
        status: 'unavailable',
        message: 'Pass verification service is temporarily unavailable.',
      };
    }

    if (res.status === 400 || res.status === 404) {
      return { status: 'not_found' };
    }

    if (!res.ok) {
      return {
        status: 'unavailable',
        message: 'Unable to verify pass right now. Please try again later.',
      };
    }

    const payload = (await res.json()) as {
      found?: boolean;
      pass?: {
        ticketId: string;
        eventId: string;
        eventTitle: string;
        fullName: string;
        status: string;
        admissionType?: 'FREE' | 'PAID' | 'UNKNOWN';
        issuedAt?: string | null;
      } | null;
    };

    if (!payload.found || !payload.pass) {
      return { status: 'not_found' };
    }

    return {
      status: 'found',
      pass: {
        ticketId: payload.pass.ticketId,
        eventId: payload.pass.eventId,
        eventTitle: payload.pass.eventTitle,
        fullName: payload.pass.fullName,
        status: payload.pass.status || 'CONFIRMED',
        admissionType: payload.pass.admissionType || 'UNKNOWN',
        issuedAt: payload.pass.issuedAt || null,
      },
    };
  } catch {
    return {
      status: 'unavailable',
      message: 'Pass verification service could not be reached. Please check your connection and try again.',
    };
  }
}
