// Shared validation helpers for Team Management & Hackathon APIs (server-only).

export function isValidEventId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  return (
    trimmed.length >= 2 &&
    trimmed.length <= 64 &&
    !trimmed.includes('/') &&
    trimmed !== '.' &&
    trimmed !== '..'
  );
}

export function isValidTeamId(value: unknown): value is string {
  return typeof value === 'string' && /^team_[a-f0-9]{16}$/.test(value.trim());
}

export function normalizeInviteCode(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidInviteCode(code: string): boolean {
  return /^[A-HJ-NP-Z2-9]{6,12}$/.test(code);
}

export function cleanText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().replace(/\s+/g, ' ').slice(0, maxLen);
}

export function cleanMultilineText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

/**
 * Strictly allows `https://` URLs only (blocks `javascript:`, `data:`, `http:`, malformed URLs).
 */
export function validateHttpsUrl(
  value: unknown,
  options: { required?: boolean } = {}
): { ok: true; url: string } | { ok: false; reason: string } {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) {
    if (options.required) {
      return { ok: false, reason: 'A valid https:// URL is required.' };
    }
    return { ok: true, url: '' };
  }

  if (raw.length > 500) {
    return { ok: false, reason: 'URL exceeds maximum allowed length.' };
  }

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') {
      return { ok: false, reason: 'Only https:// URLs are allowed.' };
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
      return { ok: false, reason: 'URL must include a valid domain name.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, reason: 'Malformed URL.' };
  }
}

export function isHackathonEvent(eventData: Record<string, unknown>): boolean {
  if (eventData.type === 'hackathon') return true;
  if (eventData.category === 'Hackathon') return true;
  if (
    Array.isArray(eventData.tags) &&
    eventData.tags.some((t) => typeof t === 'string' && t.toLowerCase().includes('hackathon'))
  ) {
    return true;
  }
  return false;
}

export function resolveTeamSizeLimits(eventData: Record<string, unknown>): {
  minSize: number;
  maxSize: number;
  themes: string[];
} {
  const cfg =
    eventData.hackathonConfig && typeof eventData.hackathonConfig === 'object'
      ? (eventData.hackathonConfig as Record<string, unknown>)
      : {};

  const rawMax = Number(cfg.maxTeamSize);
  const maxSize = Number.isFinite(rawMax) && rawMax >= 1 ? Math.min(20, Math.floor(rawMax)) : 4;

  const rawMin = Number(cfg.minTeamSize);
  const minSize =
    Number.isFinite(rawMin) && rawMin >= 1 ? Math.min(maxSize, Math.floor(rawMin)) : 1;

  const themes = Array.isArray(cfg.themes)
    ? cfg.themes.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
    : [];

  return { minSize, maxSize, themes };
}

export function toMillis(value: unknown): number | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (
    typeof value === 'object' &&
    value !== null &&
    'toMillis' in value &&
    typeof (value as { toMillis: unknown }).toMillis === 'function'
  ) {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function isPastDeadline(value: unknown, nowMs = Date.now()): boolean {
  const ms = toMillis(value);
  return ms !== null && nowMs > ms;
}
