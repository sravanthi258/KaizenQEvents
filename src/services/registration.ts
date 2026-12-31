import { generateTicketId } from '../utils/security';
import { adminApiService } from './adminApiService';
import { apiFetch } from './apiClient';

// ============================================================
// Registration Service (High-Scale Firestore Implementation)
// ============================================================

export const EVENT_WEBHOOKS: Record<string, string> = {
  // Git & GitHub BootCamp
  'GITHUB': 'https://script.google.com/macros/s/AKfycbySfa02cR53F4uyoJDLzW6Az6RGlXrL8AeC9BvNX3NmGEXiPFam8aO4PIg_RurA7VmioA/exec',
  // Python With AI BootCamp
  'PYTHON': 'https://script.google.com/macros/s/AKfycbyK4enFPCsbcm_r9m2Ed_ojqoB_AqGlObq2B6SEsvGfI__OIQvu6-BU_h0tPAM_wTM_hA/exec',
  // Java With AI BootCamp
  'JAVA': 'https://script.google.com/macros/s/AKfycbz1T30uvSEc5TPxUjHbBvO9Fl4kBV9-bp95r82qyEr8PSwGbPfgc7-ouw6KvuH3PAEs/exec',
  // Generative AI BootCamp
  'GENERATIVE AI': 'https://script.google.com/macros/s/AKfycbyfQkaJ7i5Flo_W3LajRbSNH2ay53vRjAT5zKbra9uIvXtfhbrMLhU_x9Xwa2myfy43/exec',
  // Agentic AI BootCamp
  'AGENTIC_AI': 'https://script.google.com/macros/s/AKfycbyfQkaJ7i5Flo_W3LajRbSNH2ay53vRjAT5zKbra9uIvXtfhbrMLhU_x9Xwa2myfy43/exec',
};

export const getWebhookForTitle = (title: string): string | undefined => {
  const t = title.toLowerCase();
  if (t.includes('github')) return EVENT_WEBHOOKS['GITHUB'];
  if (t.includes('python')) return EVENT_WEBHOOKS['PYTHON'];
  if (t.includes('java')) return EVENT_WEBHOOKS['JAVA'];
  if (t.includes('agentic')) return EVENT_WEBHOOKS['AGENTIC_AI'];
  if (t.includes('generative ai')) return EVENT_WEBHOOKS['GENERATIVE AI'];
  return undefined;
};

export interface RegistrationPayload {
  eventId: string;
  eventTitle: string;
  fullName: string;
  email: string;
  phone: string;
  year: string;
  college: string;
  branch: string;
  timestamp?: string;
  ticketId?: string;
}

export interface FreeRegistrationServerResponse {
  ok: true;
  registrationId: string;
  ticketId: string;
  eventId: string;
  eventTitle: string;
  status: 'confirmed';
  paymentStatus: 'free';
  amountPaid: 0;
  couponCode: string;
}

export interface MyRegistrationsServerResponse {
  ok: true;
  registrations: Array<
    RegistrationPayload & {
      status?: string;
      paymentStatus?: string;
      amountPaid?: number;
    }
  >;
}

export const registrationService = {
  /**
   * Authoritative server-side free registration & 100%-off coupon redemption.
   * Uses Vercel Serverless Function (`POST /api/registrations/free`) backed by Firestore transactions.
   */
  submitFreeRegistrationServer: async (
    data: RegistrationPayload & { couponCode?: string }
  ): Promise<{ success: boolean; message: string; ticketId: string; registrationId: string }> => {
    const result = await apiFetch<FreeRegistrationServerResponse>('/api/registrations/free', {
      method: 'POST',
      body: JSON.stringify({
        eventId: data.eventId,
        fullName: data.fullName,
        email: data.email.toLowerCase(),
        phone: data.phone,
        year: data.year,
        college: data.college,
        branch: data.branch,
        couponCode: data.couponCode || '',
      }),
    });

    const cachedPayload: RegistrationPayload = {
      ...data,
      email: data.email.toLowerCase(),
      eventTitle: result.eventTitle || data.eventTitle,
      ticketId: result.ticketId,
      timestamp: new Date().toISOString(),
    };

    try {
      const userKey = `kqe_user_regs_${data.email.toLowerCase()}`;
      const userRegs: RegistrationPayload[] = JSON.parse(localStorage.getItem(userKey) || '[]');
      const filtered = userRegs.filter((r) => r.eventId !== data.eventId);
      filtered.unshift(cachedPayload);
      localStorage.setItem(userKey, JSON.stringify(filtered));
    } catch {
      // Non-blocking local cache update
    }

    return {
      success: true,
      message: `Registration confirmed for ${result.eventTitle || data.eventTitle}! Ticket ID: ${result.ticketId}`,
      ticketId: result.ticketId,
      registrationId: result.registrationId,
    };
  },
  /**
   * Authoritative server-side lookup of the signed-in user's active registrations.
   * Uses `GET /api/registrations/mine` verified by the Firebase ID token UID.
   */
  getMyRegistrationsServer: async (): Promise<RegistrationPayload[]> => {
    const response = await apiFetch<MyRegistrationsServerResponse>('/api/registrations/mine', {
      method: 'GET',
    });
    if (!response || !Array.isArray(response.registrations)) {
      throw new Error('Invalid registrations response from server.');
    }
    return response.registrations.map((reg) => ({
      eventId: reg.eventId,
      eventTitle: reg.eventTitle,
      fullName: reg.fullName || 'Student',
      email: (reg.email || '').toLowerCase(),
      phone: reg.phone || '',
      year: reg.year || '',
      college: reg.college || '',
      branch: reg.branch || '',
      ticketId: reg.ticketId || undefined,
      timestamp: reg.timestamp || undefined,
    }));
  },

  /**
   * Fetch registered events for the signed-in user.
   * 1. Queries the authoritative server-side API (`GET /api/registrations/mine`) scoped by UID
   *    so registrations work across browsers, devices, and Preview URLs (not just per-origin localStorage).
   * 2. Best-effort merges any legacy Google Sheets rows for event IDs not yet present in Firestore.
   * 3. Falls back to localStorage ONLY if the backend API request fails (e.g., offline).
   */
  getUserRegistrations: async (email: string): Promise<RegistrationPayload[]> => {
    const emailLower = (email || '').toLowerCase().trim();
    const cacheKey = emailLower ? `kqe_user_regs_${emailLower}` : '';

    let serverSucceeded = false;
    let serverRegs: RegistrationPayload[] = [];
    try {
      serverRegs = await registrationService.getMyRegistrationsServer();
      serverSucceeded = true;
    } catch (err) {
      console.warn('Unable to load registrations from server API:', err);
    }

    let sheetsRegs: RegistrationPayload[] = [];
    if (emailLower) {
      try {
        const { GoogleSheetsService } = await import('./googleSheetsService');
        const data = await GoogleSheetsService.getAllDashboardData();

        const findRegs = (sheetData: any[], eventId: string, eventTitle: string) => {
          return sheetData
            .filter((row) => {
              const emailKey = Object.keys(row).find((k) => k.toLowerCase().includes('email'));
              if (emailKey && row[emailKey]) {
                return row[emailKey].toLowerCase().trim() === emailLower;
              }
              return false;
            })
            .map((row) => {
              const ticketKey = Object.keys(row).find((k) => k.toLowerCase().includes('ticket'));
              return {
                eventId,
                eventTitle,
                fullName: row['Full Name'] || row['Name'] || 'Student',
                email: emailLower,
                phone: row['Phone'] || row['WhatsApp Number'] || '',
                year: row['Year'] || '',
                college: row['College'] || row['University'] || '',
                branch: row['Branch'] || '',
                ticketId: ticketKey ? row[ticketKey] : undefined,
                timestamp: row['Timestamp'] || new Date().toISOString(),
              } as RegistrationPayload;
            });
        };

        sheetsRegs = [
          ...findRegs(data.genAI, 'GENERATIVE AI', 'Generative AI Masterclass'),
          ...findRegs(data.pythonAI, 'PYTHON', 'Python with AI Bootcamp'),
          ...findRegs(data.gitGitHub, 'GITHUB', 'Git & GitHub Bootcamp'),
          ...findRegs(data.javaAI, 'JAVA', 'Java with AI Bootcamp'),
          ...findRegs(data.agenticAI || [], 'AGENTIC_AI', 'Generative AI + Agentic AI Engineering'),
        ];
      } catch (err) {
        console.warn('Error fetching legacy registrations from Sheets:', err);
      }
    }

    // Merge by eventId: authoritative server Firestore registrations ALWAYS win.
    const uniqueRegsMap = new Map<string, RegistrationPayload>();
    for (const reg of serverRegs) {
      if (reg.eventId && !uniqueRegsMap.has(reg.eventId)) {
        uniqueRegsMap.set(reg.eventId, reg);
      }
    }
    for (const reg of sheetsRegs) {
      if (reg.eventId && !uniqueRegsMap.has(reg.eventId)) {
        uniqueRegsMap.set(reg.eventId, reg);
      }
    }

    const mergedRegs = Array.from(uniqueRegsMap.values());
    mergedRegs.sort((a, b) => {
      const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
      const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
      return timeB - timeA;
    });

    if (serverSucceeded || mergedRegs.length > 0) {
      if (cacheKey) {
        try {
          localStorage.setItem(cacheKey, JSON.stringify(mergedRegs));
        } catch {}
      }
      return mergedRegs;
    }

    // Only fall back to localStorage when the authoritative server API was unreachable.
    if (cacheKey) {
      try {
        const cached = localStorage.getItem(cacheKey);
        if (cached) return JSON.parse(cached);
      } catch {}
    }

    return [];
  },

  /**
   * Migrated to secure server-side registration API (`POST /api/registrations/free`).
   * No longer writes directly to Firestore from the browser or calls unauthenticated webhooks.
   */
  submitRegistration: async (
    data: RegistrationPayload & { couponCode?: string }
  ): Promise<{ success: boolean; message: string; ticketId: string }> => {
    const result = await registrationService.submitFreeRegistrationServer(data);
    return {
      success: result.success,
      message: result.message,
      ticketId: result.ticketId,
    };
  },

  /**
   * Updates local browser cache only (deprecated legacy helper).
   * Authoritative registration writes are executed strictly server-side via
   * `/api/registrations/free` and `/api/payments/*`.
   */
  saveLocalRegistration: async (data: RegistrationPayload): Promise<string> => {
    const ticketId = data.ticketId || generateTicketId();
    const payload: RegistrationPayload = {
      ...data,
      email: data.email.toLowerCase(),
      timestamp: data.timestamp || new Date().toISOString(),
      ticketId,
    };
    try {
      const userKey = `kqe_user_regs_${data.email.toLowerCase()}`;
      const userRegs: RegistrationPayload[] = JSON.parse(localStorage.getItem(userKey) || '[]');
      const filtered = userRegs.filter((r) => r.eventId !== data.eventId);
      filtered.unshift(payload);
      localStorage.setItem(userKey, JSON.stringify(filtered));
    } catch {
      // Non-blocking local cache update
    }
    return ticketId;
  },

  /**
   * Fetch registrations for an event strictly through the server-verified
   * organizer/admin API (`GET /api/admin/moderation?type=registrations&eventId=...`).
   */
  getRegistrationsForEvent: async (eventId: string): Promise<RegistrationPayload[]> => {
    if (!eventId || !eventId.trim()) return [];
    try {
      const response = await adminApiService.listModeration('registrations', eventId.trim(), 100);
      return response.items.map((item) => ({
        eventId: typeof item.eventId === 'string' ? item.eventId : eventId.trim(),
        eventTitle: typeof item.eventTitle === 'string' ? item.eventTitle : '',
        fullName: typeof item.fullName === 'string' ? item.fullName : 'Student',
        email: typeof item.email === 'string' ? item.email : '',
        phone: typeof item.phone === 'string' ? item.phone : '',
        year: typeof item.year === 'string' ? item.year : '',
        college: typeof item.college === 'string' ? item.college : '',
        branch: typeof item.branch === 'string' ? item.branch : '',
        timestamp: typeof item.timestamp === 'string' ? item.timestamp : undefined,
        ticketId: typeof item.ticketId === 'string' ? item.ticketId : undefined,
      }));
    } catch (err) {
      console.error('Error fetching event registrations:', err);
      return [];
    }
  }
};
