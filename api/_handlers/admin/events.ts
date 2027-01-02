// GET /api/admin/events — organizer or admin list of events & hackathons (drafts + published)
// POST /api/admin/events — admin-only create event/hackathon with strict validation & audit log
// PATCH /api/admin/events — admin-only allowlisted update with atomic transaction & audit log

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { FieldValue } from 'firebase-admin/firestore';
import { writeAuditLogInTx } from '../../_lib/audit.js';
import { requireAdmin, requireOrganizerOrAdmin } from '../../_lib/authMiddleware.js';
import { publicCache } from '../../_lib/cache.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  readJsonBody,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import {
  cleanMultilineText,
  cleanText,
  isValidEventId,
  validateHttpsUrl,
} from '../../_lib/validation.js';

const ALLOWED_STATUSES = ['Open', 'Closed', 'Waitlist', 'Coming Soon'] as const;
const ALLOWED_TYPES = ['event', 'hackathon'] as const;
const ALLOWED_MODES = ['online', 'offline', 'hybrid'] as const;

type EventStatusValue = (typeof ALLOWED_STATUSES)[number];
type EventTypeValue = (typeof ALLOWED_TYPES)[number];
type EventModeValue = (typeof ALLOWED_MODES)[number];

function validateHackathonConfig(raw: unknown):
  | { ok: true; value: Record<string, unknown> }
  | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, message: 'hackathonConfig must be an object.' };
  }
  const cfg = raw as Record<string, unknown>;
  const minTeamSize = Math.floor(Number(cfg.minTeamSize));
  const maxTeamSize = Math.floor(Number(cfg.maxTeamSize));
  if (!Number.isFinite(minTeamSize) || minTeamSize < 1 || minTeamSize > 20) {
    return { ok: false, message: 'minTeamSize must be between 1 and 20.' };
  }
  if (!Number.isFinite(maxTeamSize) || maxTeamSize < minTeamSize || maxTeamSize > 20) {
    return { ok: false, message: 'maxTeamSize must be between minTeamSize and 20.' };
  }

  const out: Record<string, unknown> = {
    minTeamSize,
    maxTeamSize,
    allowSolo: minTeamSize === 1 ? Boolean(cfg.allowSolo ?? true) : false,
  };

  if (typeof cfg.prizePool === 'string' && cfg.prizePool.trim()) {
    out.prizePool = cleanText(cfg.prizePool, 100);
  }
  if (Array.isArray(cfg.themes)) {
    out.themes = cfg.themes
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => cleanText(t, 60))
      .slice(0, 12);
  }
  if (typeof cfg.registrationDeadline === 'string' && cfg.registrationDeadline.trim()) {
    if (!Number.isFinite(Date.parse(cfg.registrationDeadline))) {
      return { ok: false, message: 'registrationDeadline must be a valid ISO date string.' };
    }
    out.registrationDeadline = cfg.registrationDeadline.trim();
  }
  if (typeof cfg.submissionDeadline === 'string' && cfg.submissionDeadline.trim()) {
    if (!Number.isFinite(Date.parse(cfg.submissionDeadline))) {
      return { ok: false, message: 'submissionDeadline must be a valid ISO date string.' };
    }
    out.submissionDeadline = cfg.submissionDeadline.trim();
  }
  return { ok: true, value: out };
}

const listEventsHandler = requireOrganizerOrAdmin(async (req, res) => {
  try {
    const rawLimit = Number(Array.isArray(req.query?.limit) ? req.query.limit[0] : req.query?.limit);
    const pageLimit =
      Number.isFinite(rawLimit) && rawLimit >= 1 ? Math.min(100, Math.floor(rawLimit)) : 50;

    const db = getAdminDb();
    const snap = await db.collection('events').limit(pageLimit).get();
    const events = snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));

    res.status(200).json({ ok: true, events });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Admin event service is not configured.');
      return;
    }
    sendError(res, 500, 'EVENTS_LIST_FAILED', 'Unable to list events right now.');
  }
});

type MutateOutcome =
  | { kind: 'ok'; status: number; event: Record<string, unknown> }
  | { kind: 'error'; status: number; code: string; message: string };

const createEventHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidEventId(body.id)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid event id (2-64 chars, no slashes) is required.');
    return;
  }
  const eventId = body.id.trim();
  const title = cleanText(body.title, 120);
  if (title.length < 3) {
    sendError(res, 400, 'INVALID_TITLE', 'Event title must be at least 3 characters.');
    return;
  }

  const typeRaw = String(body.type || 'event') as EventTypeValue;
  if (!ALLOWED_TYPES.includes(typeRaw)) {
    sendError(res, 400, 'INVALID_TYPE', 'Event type must be "event" or "hackathon".');
    return;
  }

  const modeRaw = String(body.mode || 'online') as EventModeValue;
  if (!ALLOWED_MODES.includes(modeRaw)) {
    sendError(res, 400, 'INVALID_MODE', 'Event mode must be "online", "offline", or "hybrid".');
    return;
  }

  const statusRaw = String(body.status || 'Coming Soon') as EventStatusValue;
  if (!ALLOWED_STATUSES.includes(statusRaw)) {
    sendError(res, 400, 'INVALID_STATUS', 'Invalid event status.');
    return;
  }

  if (typeof body.published !== 'boolean') {
    sendError(res, 400, 'INVALID_PUBLISHED', 'Explicit boolean "published" flag is required.');
    return;
  }

  const isPaid = body.isPaid === true;
  const price = isPaid ? Number(body.price) : 0;
  if (isPaid && (!Number.isFinite(price) || price <= 0)) {
    sendError(res, 400, 'INVALID_EVENT_PRICE', 'Paid events require a numeric price strictly greater than 0.');
    return;
  }

  const startDate = cleanText(body.date, 40);
  const endDate = cleanText(body.endDate, 40);
  if (startDate && !Number.isFinite(Date.parse(startDate))) {
    sendError(res, 400, 'INVALID_DATE', 'Start date must be a valid date string.');
    return;
  }
  if (endDate && !Number.isFinite(Date.parse(endDate))) {
    sendError(res, 400, 'INVALID_END_DATE', 'End date must be a valid date string.');
    return;
  }
  if (startDate && endDate && Date.parse(endDate) < Date.parse(startDate)) {
    sendError(res, 400, 'INVALID_DATE_RANGE', 'End date cannot be earlier than start date.');
    return;
  }

  const maxAttendees =
    body.maxAttendees !== undefined && body.maxAttendees !== null && body.maxAttendees !== ''
      ? Math.floor(Number(body.maxAttendees))
      : null;
  if (maxAttendees !== null && (!Number.isFinite(maxAttendees) || maxAttendees < 1)) {
    sendError(res, 400, 'INVALID_CAPACITY', 'maxAttendees must be a positive integer.');
    return;
  }

  const imageCheck = validateHttpsUrl(body.imageUrl);
  if (!imageCheck.ok) {
    sendError(res, 400, 'INVALID_IMAGE_URL', `imageUrl invalid: ${imageCheck.reason}`);
    return;
  }
  const bannerCheck = validateHttpsUrl(body.bannerUrl);
  if (!bannerCheck.ok) {
    sendError(res, 400, 'INVALID_BANNER_URL', `bannerUrl invalid: ${bannerCheck.reason}`);
    return;
  }

  let hackathonConfig: Record<string, unknown> | null = null;
  if (body.hackathonConfig !== undefined && body.hackathonConfig !== null) {
    const hc = validateHackathonConfig(body.hackathonConfig);
    if (!hc.ok) {
      sendError(res, 400, 'INVALID_HACKATHON_CONFIG', hc.message);
      return;
    }
    hackathonConfig = hc.value;
  }

  try {
    const db = getAdminDb();
    const eventRef = db.collection('events').doc(eventId);

    const outcome = await db.runTransaction<MutateOutcome>(async (tx) => {
      const existing = await tx.get(eventRef);
      if (existing.exists) {
        return {
          kind: 'error',
          status: 409,
          code: 'EVENT_EXISTS',
          message: `Event "${eventId}" already exists.`,
        };
      }

      const nowIso = new Date().toISOString();
      const eventDoc: Record<string, unknown> = {
        id: eventId,
        title,
        shortDescription: cleanText(body.shortDescription, 280),
        description: cleanMultilineText(body.description, 5000),
        category: cleanText(body.category, 60) || (typeRaw === 'hackathon' ? 'Hackathon' : 'Bootcamp'),
        type: typeRaw,
        mode: modeRaw,
        status: statusRaw,
        published: body.published,
        date: startDate,
        endDate,
        time: cleanText(body.time, 40),
        endTime: cleanText(body.endTime, 40),
        city: cleanText(body.city, 80) || 'Online Mode',
        state: cleanText(body.state, 80),
        imageUrl: imageCheck.url,
        bannerUrl: bannerCheck.url || imageCheck.url,
        isPaid,
        price: isPaid ? price : 0,
        currentAttendees: 0,
        ...(maxAttendees !== null ? { maxAttendees } : {}),
        ...(hackathonConfig ? { hackathonConfig } : {}),
        organizers: [],
        speakers: [],
        schedule: [],
        partners: [],
        venue: {
          name: cleanText(body.city, 80) || 'Online Live',
          address: '',
          city: cleanText(body.city, 80) || 'Online Mode',
          state: cleanText(body.state, 80),
        },
        discussions: [],
        whatYoullLearn: [],
        whatsIncluded: [],
        tags: typeRaw === 'hackathon' ? ['Hackathon'] : [],
        createdBy: user.uid,
        updatedAt: nowIso,
        createdAtServer: FieldValue.serverTimestamp(),
        updatedAtServer: FieldValue.serverTimestamp(),
      };

      tx.set(eventRef, eventDoc);
      writeAuditLogInTx(db, tx, {
        action: 'event.create',
        actor: user,
        targetType: 'event',
        targetId: eventId,
        summary: `Created ${typeRaw} "${title}" (published=${body.published}, status=${statusRaw})`,
        metadata: {
          type: typeRaw,
          published: Boolean(body.published),
          status: statusRaw,
          isPaid,
          price: isPaid ? price : 0,
        },
      });

      return { kind: 'ok', status: 201, event: eventDoc };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    publicCache.invalidatePrefix('events:');
    res.status(outcome.status).json({ ok: true, event: outcome.event });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Admin event service is not configured.');
      return;
    }
    sendError(res, 500, 'EVENT_CREATE_FAILED', 'Unable to create event right now.');
  }
});

const updateEventHandler = requireAdmin(async (req, res, user) => {
  const body = readJsonBody<Record<string, unknown>>(req);
  if (!body) {
    sendError(res, 400, 'INVALID_BODY', 'Invalid JSON request body.');
    return;
  }

  if (!isValidEventId(body.id)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid event id is required.');
    return;
  }
  const eventId = body.id.trim();

  // Pre-validate optional fields
  const patch: Record<string, unknown> = {};
  const changedKeys: string[] = [];

  if (body.title !== undefined) {
    const t = cleanText(body.title, 120);
    if (t.length < 3) {
      sendError(res, 400, 'INVALID_TITLE', 'Event title must be at least 3 characters.');
      return;
    }
    patch.title = t;
    changedKeys.push('title');
  }
  if (body.shortDescription !== undefined) {
    patch.shortDescription = cleanText(body.shortDescription, 280);
    changedKeys.push('shortDescription');
  }
  if (body.description !== undefined) {
    patch.description = cleanMultilineText(body.description, 5000);
    changedKeys.push('description');
  }
  if (body.category !== undefined) {
    const cat = cleanText(body.category, 60);
    if (!cat) {
      sendError(res, 400, 'INVALID_CATEGORY', 'Event category cannot be empty.');
      return;
    }
    patch.category = cat;
    changedKeys.push('category');
  }
  if (body.date !== undefined) {
    const d = cleanText(body.date, 40);
    if (d && !Number.isFinite(Date.parse(d))) {
      sendError(res, 400, 'INVALID_DATE', 'Start date must be a valid date string.');
      return;
    }
    patch.date = d;
    changedKeys.push('date');
  }
  if (body.endDate !== undefined) {
    const ed = cleanText(body.endDate, 40);
    if (ed && !Number.isFinite(Date.parse(ed))) {
      sendError(res, 400, 'INVALID_END_DATE', 'End date must be a valid date string.');
      return;
    }
    patch.endDate = ed;
    changedKeys.push('endDate');
  }
  if (body.time !== undefined) {
    patch.time = cleanText(body.time, 40);
    changedKeys.push('time');
  }
  if (body.endTime !== undefined) {
    patch.endTime = cleanText(body.endTime, 40);
    changedKeys.push('endTime');
  }
  if (body.city !== undefined) {
    patch.city = cleanText(body.city, 80) || 'Online Mode';
    changedKeys.push('city');
  }
  if (body.state !== undefined) {
    patch.state = cleanText(body.state, 80);
    changedKeys.push('state');
  }
  if (body.status !== undefined) {
    if (!ALLOWED_STATUSES.includes(body.status as EventStatusValue)) {
      sendError(res, 400, 'INVALID_STATUS', 'Invalid event status.');
      return;
    }
    patch.status = body.status;
    changedKeys.push('status');
  }
  if (body.published !== undefined) {
    if (typeof body.published !== 'boolean') {
      sendError(res, 400, 'INVALID_PUBLISHED', '"published" must be a boolean.');
      return;
    }
    patch.published = body.published;
    changedKeys.push('published');
  }
  if (body.mode !== undefined) {
    if (!ALLOWED_MODES.includes(body.mode as EventModeValue)) {
      sendError(res, 400, 'INVALID_MODE', 'Invalid event mode.');
      return;
    }
    patch.mode = body.mode;
    changedKeys.push('mode');
  }
  if (body.type !== undefined) {
    if (!ALLOWED_TYPES.includes(body.type as EventTypeValue)) {
      sendError(res, 400, 'INVALID_TYPE', 'Invalid event type.');
      return;
    }
    patch.type = body.type;
    changedKeys.push('type');
  }
  if (body.maxAttendees !== undefined) {
    if (body.maxAttendees === null || body.maxAttendees === '') {
      patch.maxAttendees = FieldValue.delete();
    } else {
      const cap = Math.floor(Number(body.maxAttendees));
      if (!Number.isFinite(cap) || cap < 1) {
        sendError(res, 400, 'INVALID_CAPACITY', 'maxAttendees must be a positive integer.');
        return;
      }
      patch.maxAttendees = cap;
    }
    changedKeys.push('maxAttendees');
  }
  if (body.imageUrl !== undefined) {
    const check = validateHttpsUrl(body.imageUrl);
    if (!check.ok) {
      sendError(res, 400, 'INVALID_IMAGE_URL', check.reason);
      return;
    }
    patch.imageUrl = check.url;
    changedKeys.push('imageUrl');
  }
  if (body.bannerUrl !== undefined) {
    const check = validateHttpsUrl(body.bannerUrl);
    if (!check.ok) {
      sendError(res, 400, 'INVALID_BANNER_URL', check.reason);
      return;
    }
    patch.bannerUrl = check.url;
    changedKeys.push('bannerUrl');
  }
  if (body.hackathonConfig !== undefined) {
    const hc = validateHackathonConfig(body.hackathonConfig);
    if (!hc.ok) {
      sendError(res, 400, 'INVALID_HACKATHON_CONFIG', hc.message);
      return;
    }
    patch.hackathonConfig = hc.value;
    changedKeys.push('hackathonConfig');
  }
  if (body.isPaid !== undefined) {
    if (typeof body.isPaid !== 'boolean') {
      sendError(res, 400, 'INVALID_IS_PAID', '"isPaid" must be a boolean.');
      return;
    }
    patch.isPaid = body.isPaid;
    changedKeys.push('isPaid');
  }
  if (body.price !== undefined) {
    const numPrice = Number(body.price);
    if (!Number.isFinite(numPrice) || numPrice < 0) {
      sendError(res, 400, 'INVALID_EVENT_PRICE', 'price must be a non-negative number.');
      return;
    }
    patch.price = numPrice;
    changedKeys.push('price');
  }

  if (changedKeys.length === 0) {
    sendError(res, 400, 'EMPTY_UPDATE', 'No valid fields provided to update.');
    return;
  }

  try {
    const db = getAdminDb();
    const eventRef = db.collection('events').doc(eventId);

    const outcome = await db.runTransaction<MutateOutcome>(async (tx) => {
      const snap = await tx.get(eventRef);
      if (!snap.exists) {
        return { kind: 'error', status: 404, code: 'EVENT_NOT_FOUND', message: 'Event not found.' };
      }

      const current = snap.data() as Record<string, unknown>;
      const nextIsPaid = patch.isPaid !== undefined ? Boolean(patch.isPaid) : current.isPaid === true;
      const nextPrice = patch.price !== undefined ? Number(patch.price) : Number(current.price);

      if (nextIsPaid && (!Number.isFinite(nextPrice) || nextPrice <= 0)) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_EVENT_PRICE',
          message: 'Paid events require a numeric price strictly greater than 0.',
        };
      }

      const nextDate = typeof patch.date === 'string' ? patch.date : String(current.date || '');
      const nextEndDate =
        typeof patch.endDate === 'string' ? patch.endDate : String(current.endDate || '');
      if (
        nextDate &&
        nextEndDate &&
        Number.isFinite(Date.parse(nextDate)) &&
        Number.isFinite(Date.parse(nextEndDate)) &&
        Date.parse(nextEndDate) < Date.parse(nextDate)
      ) {
        return {
          kind: 'error',
          status: 400,
          code: 'INVALID_DATE_RANGE',
          message: 'End date cannot be earlier than start date.',
        };
      }

      const nowIso = new Date().toISOString();
      const updateData = {
        ...patch,
        updatedAt: nowIso,
        updatedAtServer: FieldValue.serverTimestamp(),
      };
      tx.update(eventRef, updateData);

      writeAuditLogInTx(db, tx, {
        action: 'event.update',
        actor: user,
        targetType: 'event',
        targetId: eventId,
        summary: `Updated event "${eventId}" fields: ${changedKeys.join(', ')}`,
        metadata: {
          changedFields: changedKeys.join(','),
          ...(patch.published !== undefined ? { published: Boolean(patch.published) } : {}),
          ...(patch.status !== undefined ? { status: String(patch.status) } : {}),
        },
      });

      return { kind: 'ok', status: 200, event: { ...current, ...patch, id: eventId, updatedAt: nowIso } };
    });

    if (outcome.kind === 'error') {
      sendError(res, outcome.status, outcome.code, outcome.message);
      return;
    }

    publicCache.invalidatePrefix('events:');
    res.status(outcome.status).json({ ok: true, event: outcome.event });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Admin event service is not configured.');
      return;
    }
    sendError(res, 500, 'EVENT_UPDATE_FAILED', 'Unable to update event right now.');
  }
});

const deleteEventHandler = requireAdmin(async (req, res, user) => {
  const rawId = Array.isArray(req.query?.id) ? req.query.id[0] : req.query?.id;
  const eventId = typeof rawId === 'string' ? rawId.trim() : '';
  if (!isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'A valid event id query parameter is required.');
    return;
  }
  try {
    const db = getAdminDb();
    const eventRef = db.collection('events').doc(eventId);
    const snap = await eventRef.get();
    if (!snap.exists) {
      sendError(res, 404, 'EVENT_NOT_FOUND', 'Event not found.');
      return;
    }
    const eventTitle = String((snap.data() as Record<string, unknown>).title || eventId);
    await db.runTransaction(async (tx) => {
      tx.delete(eventRef);
      writeAuditLogInTx(db, tx, {
        action: 'event.delete',
        actor: user,
        targetType: 'event',
        targetId: eventId,
        summary: `Deleted event "${eventTitle}" (${eventId})`,
      });
    });
    publicCache.invalidatePrefix('events:');
    res.status(200).json({ ok: true, deletedId: eventId });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Admin event service is not configured.');
      return;
    }
    sendError(res, 500, 'EVENT_DELETE_FAILED', 'Unable to delete event right now.');
  }
});

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);

  if (handleCors(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET', 'POST', 'PATCH', 'DELETE'])) {
    return;
  }

  if (req.method === 'GET') {
    await listEventsHandler(req, res);
    return;
  }
  if (req.method === 'POST') {
    await createEventHandler(req, res);
    return;
  }
  if (req.method === 'DELETE') {
    await deleteEventHandler(req, res);
    return;
  }
  await updateEventHandler(req, res);
}
