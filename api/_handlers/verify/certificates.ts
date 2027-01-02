// GET /api/certificates/verify?cert=<CERTIFICATE_ID>
// Public, edge-cached server proxy for certificate verification.
// Eliminates insecure browser-side JSONP <script> injection and normalizes responses.

import type { VercelRequest, VercelResponse } from '@vercel/node';
import { publicCache, sendNotModifiedIfMatch } from '../../_lib/cache.js';
import { isFirebaseAdminConfigured } from '../../_lib/env.js';
import { getAdminDb } from '../../_lib/firebaseAdmin.js';
import { applySecurityHeaders, handleCors, requireMethod, sendError } from '../../_lib/http.js';
import { enforceRateLimit } from '../../_lib/rateLimit.js';
import { withRetry } from '../../_lib/retry.js';
import { attachRequestId, recordMetric } from '../../_lib/telemetry.js';

const CERT_ID_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

const PRIMARY_CERT_API =
  process.env.CERT_API_URL ||
  process.env.VITE_CERTIFICATE_API_URL ||
  'https://script.google.com/macros/s/AKfycbxTKcxuXQeLAV29FmKHvsWL76hdKweJZfnkye8EVdmG4clbMuaL2umKYlaOOFk0-UFU/exec';

const PYTHON_CERT_API =
  process.env.PYTHON_CERT_API_URL ||
  process.env.VITE_PYTHON_CERTIFICATE_API_URL ||
  'https://script.google.com/macros/s/AKfycbyH1IP4W8EcYLTbHgb7Zr9LCkScGjZsy8zkMN-kieJG8HzogK-YqSlzLsi-Llz524qqng/exec';

const GAI_CERT_API =
  process.env.GAI_CERT_API_URL ||
  process.env.VITE_GAI_CERTIFICATE_API_URL ||
  'https://script.google.com/macros/s/AKfycbwkfRzdstLEN19l99llDuZdv7gSocPsuVdGJrsmO26nvBi_nfK-2fY8_cALbHql2V-E/exec';

const LEGACY_CERT_API =
  process.env.LEGACY_CERT_API_URL ||
  'https://script.google.com/macros/s/AKfycbxlZtIKCjqnijS0-Iw7GJnm70f0l4ak2OCrQrPX5AXyKYjTbJbefkUm0pGS8zXYvFhY/exec';

export interface NormalizedCertificate {
  fullName: string;
  certificateId: string;
  completionDate: string;
  course: string;
  organization: string;
  verificationUrl: string;
  pdfUrl: string;
}

function getCandidateEndpoints(certId: string): string[] {
  const upperId = certId.toUpperCase();
  const candidates: string[] = [];

  if (upperId.startsWith('KQE-PY-')) {
    candidates.push(PYTHON_CERT_API);
    if (PRIMARY_CERT_API !== PYTHON_CERT_API) candidates.push(PRIMARY_CERT_API);
  } else if (
    upperId.startsWith('KQE-GAI-') ||
    upperId.startsWith('KQE-GENAI-') ||
    upperId.startsWith('KQE-AAI-')
  ) {
    candidates.push(GAI_CERT_API);
    if (PRIMARY_CERT_API !== GAI_CERT_API) candidates.push(PRIMARY_CERT_API);
  } else {
    candidates.push(PRIMARY_CERT_API);
    if (LEGACY_CERT_API !== PRIMARY_CERT_API) candidates.push(LEGACY_CERT_API);
  }

  return candidates;
}

function normalizeCertificate(raw: unknown, fallbackId: string): NormalizedCertificate | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (record.success === false || record.result === 'error' || record.found === false) {
    return null;
  }

  const certObj =
    record.certificate && typeof record.certificate === 'object'
      ? (record.certificate as Record<string, unknown>)
      : record;

  const str = (keys: string[], fallback = ''): string => {
    for (const key of keys) {
      const val = certObj[key];
      if (typeof val === 'string' && val.trim()) return val.trim();
    }
    return fallback;
  };

  const fullName = str(['fullName', 'Full Name', 'name', 'Name', 'studentName']);
  if (!fullName) return null;

  const certificateId = str(['certificateId', 'CertificateID', 'Certificate ID', 'id'], fallbackId);

  return {
    fullName,
    certificateId,
    completionDate: str(['completionDate', 'Completion Date', 'Date', 'date', 'issueDate']),
    course: str(['course', 'Program', 'courseName', 'eventTitle'], 'Kaizen Q Events Bootcamp'),
    organization: str(['organization', 'IssuedBy', 'Organization'], 'Kaizen Q Events'),
    verificationUrl: str(
      ['verificationUrl', 'Verification URL'],
      `https://kaizenqevents.click/verify?cert=${encodeURIComponent(certificateId)}`
    ),
    pdfUrl: str(['pdfUrl', 'PDF URL', 'pdf_url', 'driveUrl', 'fileUrl']),
  };
}

async function fetchUpstreamCertificate(endpoint: string, certId: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    const url = `${endpoint}?action=verify&cert=${encodeURIComponent(certId)}`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`Upstream HTTP ${response.status}`);
    }
    const text = await response.text();
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  applySecurityHeaders(res);
  attachRequestId(req, res);

  if (handleCors(req, res, ['GET'])) {
    return;
  }

  if (!requireMethod(req, res, ['GET'])) {
    return;
  }

  if (!enforceRateLimit(req, res, { name: 'cert_verify', limit: 30, windowMs: 60_000 })) {
    return;
  }

  const rawCert = req.query.cert;
  const certId = (Array.isArray(rawCert) ? rawCert[0] : rawCert || '').trim();

  if (!certId || !CERT_ID_PATTERN.test(certId)) {
    sendError(res, 400, 'INVALID_CERTIFICATE_ID', 'Please provide a valid certificate ID.');
    return;
  }

  // Stage 3: Check platform-issued Firestore certificates first (no-store so revocations reflect immediately).
  if (isFirebaseAdminConfigured()) {
    try {
      const db = getAdminDb();
      const certSnap = await db.collection('certificates').doc(certId.toUpperCase()).get();
      if (certSnap.exists) {
        const d = certSnap.data() as Record<string, unknown>;
        res.setHeader('Cache-Control', 'no-store');
        if (d.revoked === true) {
          res.status(404).json({ ok: true, found: false, revoked: true, certificate: null });
          return;
        }
        const certificate: NormalizedCertificate = {
          fullName: String(d.recipientName || ''),
          certificateId: String(d.certificateId || certSnap.id),
          completionDate: String(d.issuedAt || ''),
          course: String(d.eventTitle || 'Kaizen Q Events'),
          organization: 'Kaizen Q Events',
          verificationUrl: String(d.verificationUrl || `/verify?cert=${encodeURIComponent(certSnap.id)}`),
          pdfUrl: '',
        };
        res.status(200).json({ ok: true, found: true, certificate, type: d.type || 'participation', placementLabel: d.placementLabel || '' });
        return;
      }
    } catch {
      // Fall through to legacy registry proxy if Firestore is temporarily unreachable
    }
  }

  const cacheKey = `cert:${certId.toUpperCase()}`;
  const cached = publicCache.get<{ ok: true; found: true; certificate: NormalizedCertificate }>(cacheKey);
  if (cached) {
    recordMetric('cacheHits');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400');
    res.setHeader('X-Cache', 'HIT');
    if (sendNotModifiedIfMatch(req, res, cached.etag)) {
      return;
    }
    res.status(200).json(cached.value);
    return;
  }

  recordMetric('cacheMisses');
  const endpoints = getCandidateEndpoints(certId);
  let errorCount = 0;

  for (const endpoint of endpoints) {
    try {
      const rawResponse = await withRetry(() => fetchUpstreamCertificate(endpoint, certId), {
        maxRetries: 1,
        baseDelayMs: 150,
        maxDelayMs: 600,
      });
      const certificate = normalizeCertificate(rawResponse, certId);
      if (certificate) {
        const body: { ok: true; found: true; certificate: NormalizedCertificate } = {
          ok: true,
          found: true,
          certificate,
        };
        const etag = publicCache.set(cacheKey, body, 5 * 60_000);
        // Safe to cache verified public credentials at the CDN edge
        res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=600, stale-while-revalidate=86400');
        res.setHeader('X-Cache', 'MISS');
        if (sendNotModifiedIfMatch(req, res, etag)) {
          return;
        }
        res.status(200).json(body);
        return;
      }
    } catch {
      errorCount++;
    }
  }

  if (errorCount > 0 && errorCount === endpoints.length) {
    sendError(res, 502, 'CERT_REGISTRY_UNAVAILABLE', 'Certificate verification registry is temporarily unavailable.');
    return;
  }

  res.setHeader('Cache-Control', 'public, max-age=60, s-maxage=120');
  res.status(404).json({ ok: true, found: false, certificate: null });
}
