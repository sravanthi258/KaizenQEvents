// GET /api/hackathons/projects[?eventId=<id>&featured=true&track=<t>&q=<search>&id=<submissionId>]
// Stage 2C strictly redacted Public Project Showcase API.
// ONLY exposes submissions where:
//   - submissionStatus === 'final'
//   - isPublic === true (student opt-in consent)
//   - showcaseApproved === true (admin approval)
//   - flagged !== true
// NEVER exposes leaderUid, memberUids, emails, phone numbers, or internal moderation notes.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import {
  applySecurityHeaders,
  handleCors,
  requireMethod,
  sendError,
} from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { isValidEventId } from '../../_lib/validation.js';

function qp(req: VercelRequest, key: string): string {
  const raw = req.query?.[key];
  return (Array.isArray(raw) ? String(raw[0] || '') : typeof raw === 'string' ? raw : '').trim();
}

function isShowcaseEligible(d: Record<string, unknown>): boolean {
  return (
    d.submissionStatus === 'final' &&
    d.isPublic === true &&
    d.showcaseApproved === true &&
    d.flagged !== true
  );
}

function redactProject(
  id: string,
  d: Record<string, unknown>,
  eventTitle?: string,
  memberNames: string[] = []
) {
  return {
    submissionId: id,
    eventId: String(d.eventId || ''),
    eventTitle: eventTitle || String(d.eventTitle || d.eventId || ''),
    teamName: String(d.teamName || 'Hackathon Team'),
    title: String(d.title || 'Untitled Project'),
    tagline: String(d.tagline || ''),
    description: String(d.description || ''),
    track: String(d.track || ''),
    techStack: Array.isArray(d.techStack)
      ? d.techStack.filter((t): t is string => typeof t === 'string')
      : [],
    imageUrl: typeof d.imageUrl === 'string' ? d.imageUrl : '',
    repoUrl: typeof d.repoUrl === 'string' ? d.repoUrl : '',
    demoUrl: typeof d.demoUrl === 'string' ? d.demoUrl : '',
    videoUrl: typeof d.videoUrl === 'string' ? d.videoUrl : '',
    deckUrl: typeof d.deckUrl === 'string' ? d.deckUrl : '',
    featured: d.featured === true,
    memberNames,
    finalizedAt: typeof d.finalizedAt === 'string' ? d.finalizedAt : null,
  };
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  res.setHeader('Cache-Control', 'no-store');
  if (handleCors(req, res, ['GET'])) return;
  if (!requireMethod(req, res, ['GET'])) return;
  if (!enforceRateLimit(req, res, { name: 'public_projects', limit: 60, windowMs: 60_000 })) return;

  const projectId = qp(req, 'id');
  const eventId = qp(req, 'eventId');
  const track = qp(req, 'track').toLowerCase();
  const featuredOnly = qp(req, 'featured') === 'true';
  const q = qp(req, 'q').toLowerCase();

  if (eventId && !isValidEventId(eventId)) {
    sendError(res, 400, 'INVALID_EVENT_ID', 'Invalid eventId query parameter.');
    return;
  }
  if (projectId && projectId.includes('/')) {
    sendError(res, 400, 'INVALID_PROJECT_ID', 'Invalid project id.');
    return;
  }

  try {
    const db = getAdminDb();

    if (projectId) {
      const snap = await db.collection('submissions').doc(projectId).get();
      if (!snap.exists) {
        sendError(res, 404, 'PROJECT_NOT_FOUND', 'Public project not found.');
        return;
      }
      const d = snap.data() as Record<string, unknown>;
      if (!isShowcaseEligible(d)) {
        sendError(res, 404, 'PROJECT_NOT_FOUND', 'Public project not found.');
        return;
      }
      const [eventSnap, teamSnap] = await Promise.all([
        d.eventId ? db.collection('events').doc(String(d.eventId)).get() : Promise.resolve(null),
        d.teamId ? db.collection('teams').doc(String(d.teamId)).get() : Promise.resolve(null),
      ]);
      const eventTitle = eventSnap?.exists ? String((eventSnap.data() as Record<string, unknown>).title || '') : '';
      const members =
        teamSnap?.exists && Array.isArray((teamSnap.data() as Record<string, unknown>).members)
          ? ((teamSnap.data() as Record<string, unknown>).members as Record<string, unknown>[])
              .map((m) => String(m.displayName || '').trim())
              .filter(Boolean)
          : [];
      res.status(200).json({ ok: true, project: redactProject(snap.id, d, eventTitle, members) });
      return;
    }

    let query: FirebaseFirestore.Query = db
      .collection('submissions')
      .where('showcaseApproved', '==', true);
    if (eventId) {
      query = query.where('eventId', '==', eventId);
    }

    const snap = await query.limit(100).get();
    let projects = snap.docs
      .filter((doc) => isShowcaseEligible(doc.data() as Record<string, unknown>))
      .map((doc) => redactProject(doc.id, doc.data() as Record<string, unknown>));

    if (featuredOnly) {
      projects = projects.filter((p) => p.featured);
    }
    if (track && track !== 'all') {
      projects = projects.filter((p) => p.track.toLowerCase() === track);
    }
    if (q) {
      projects = projects.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.tagline.toLowerCase().includes(q) ||
          p.teamName.toLowerCase().includes(q) ||
          p.techStack.some((t) => t.toLowerCase().includes(q))
      );
    }

    projects.sort((a, b) => {
      const featDiff = Number(b.featured) - Number(a.featured);
      if (featDiff !== 0) return featDiff;
      return Date.parse(b.finalizedAt || '') - Date.parse(a.finalizedAt || '');
    });

    res.status(200).json({ ok: true, projects });
  } catch (err) {
    const message = err instanceof Error ? err.message : '';
    if (message.includes('Missing required server environment variable')) {
      sendError(res, 503, 'SERVER_NOT_CONFIGURED', 'Showcase service is not configured.');
      return;
    }
    sendError(res, 500, 'SHOWCASE_FETCH_FAILED', 'Unable to load public projects right now.');
  }
}
