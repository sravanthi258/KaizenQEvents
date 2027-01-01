// Utility: combine class names (lightweight clsx substitute)
export function cn(...classes: (string | boolean | undefined | null)[]): string {
  return classes.filter(Boolean).join(' ');
}

const ISO_DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * Parse a date string into a local Date without UTC off-by-one shifts.
 * Date-only `YYYY-MM-DD` strings are constructed in local calendar time.
 */
export function parseLocalDate(dateStr?: string | null): Date | null {
  if (!dateStr || typeof dateStr !== 'string') return null;
  const trimmed = dateStr.trim();
  if (!trimmed) return null;

  const dateOnlyMatch = ISO_DATE_ONLY_RE.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const parsed = new Date(year, month - 1, day);
    if (
      parsed.getFullYear() === year &&
      parsed.getMonth() === month - 1 &&
      parsed.getDate() === day
    ) {
      return parsed;
    }
    return null;
  }

  const parsed = new Date(trimmed);
  return Number.isFinite(parsed.getTime()) ? parsed : null;
}

// Format a date string to readable format
export function formatDate(dateStr: string): string {
  const date = parseLocalDate(dateStr);
  if (!date) return 'Date TBA';
  return date.toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

// Format short date (e.g. "15 Feb 2027")
export function formatShortDate(dateStr: string): string {
  const date = parseLocalDate(dateStr);
  if (!date) return 'Date TBA';
  return date.toLocaleDateString('en-IN', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

// Format date range (e.g. "15 February 2027" or "21 – 23 Sep 2026")
export function formatDateRange(startDateStr?: string, endDateStr?: string): string {
  const start = parseLocalDate(startDateStr);
  if (!start) return 'Date TBA';

  const end = parseLocalDate(endDateStr);
  if (
    !end ||
    (start.getFullYear() === end.getFullYear() &&
      start.getMonth() === end.getMonth() &&
      start.getDate() === end.getDate())
  ) {
    const day = start.getDate();
    const month = start.toLocaleDateString('en-IN', { month: 'long' });
    const year = start.getFullYear();
    return `${day} ${month} ${year}`;
  }

  const startMonth = start.toLocaleDateString('en-IN', { month: 'short' });
  const endMonth = end.toLocaleDateString('en-IN', { month: 'short' });
  const startDay = start.getDate();
  const endDay = end.getDate();
  const startYear = start.getFullYear();
  const endYear = end.getFullYear();

  if (startYear !== endYear) {
    return `${startDay} ${startMonth} ${startYear} – ${endDay} ${endMonth} ${endYear}`;
  }
  if (startMonth === endMonth) {
    const fullMonth = start.toLocaleDateString('en-IN', { month: 'long' });
    return `${startDay}–${endDay} ${fullMonth} ${startYear}`;
  }
  return `${startDay} ${startMonth} – ${endDay} ${endMonth} ${startYear}`;
}

// Format start/end time range consistently (e.g. "06:00 PM – 07:00 PM")
export function formatTimeRange(startTime?: string, endTime?: string): string {
  const start = (startTime || '').trim();
  const end = (endTime || '').trim();
  if (start && end) return `${start} – ${end}`;
  if (start) return start;
  if (end) return end;
  return 'Time TBA';
}

// Format just month + day
export function formatMonthDay(dateStr: string): { month: string; day: string } {
  const date = parseLocalDate(dateStr);
  if (!date) return { month: 'TBA', day: '--' };
  return {
    month: date.toLocaleDateString('en-IN', { month: 'short' }),
    day: date.getDate().toString(),
  };
}

// Get relative time label
export function getEventTimeLabel(dateStr: string): string {
  const eventDate = parseLocalDate(dateStr);
  if (!eventDate) return 'Date TBA';
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const diffMs = eventDate.getTime() - now.getTime();
  const diffDays = Math.ceil(diffMs / 86400000);

  if (diffDays < 0) return 'Past event';
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Tomorrow';
  if (diffDays <= 7) return `In ${diffDays} days`;
  if (diffDays <= 30) return `In ${Math.ceil(diffDays / 7)} weeks`;
  return `In ${Math.ceil(diffDays / 30)} months`;
}

// Truncate text
export function truncate(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength).trimEnd() + '…';
}
