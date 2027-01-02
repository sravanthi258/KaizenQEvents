export interface CertificateData {
  fullName: string;
  certificateId: string;
  completionDate: string;
  course: string;
  organization: string;
  verificationUrl: string;
  pdfUrl: string;
  type?: string;
  placementLabel?: string;
}

export type CertificateVerificationStatus = 'valid' | 'revoked' | 'not_found';

export interface CertificateVerificationResult {
  status: CertificateVerificationStatus;
  certificate: CertificateData | null;
}

const getEnvVar = (key: string, defaultValue: string): string => {
  try {
    if (typeof import.meta !== 'undefined' && import.meta.env && import.meta.env[key]) {
      return import.meta.env[key];
    }
  } catch {
    // Ignore in non-Vite environments
  }
  return defaultValue;
};

const API_BASE_URL = getEnvVar('VITE_API_BASE_URL', '').replace(/\/+$/, '');

// Direct CORS JSON fallback endpoints (used only if `/api/certificates/verify` is unavailable in local dev)
const PRIMARY_CERT_API = getEnvVar(
  'VITE_CERTIFICATE_API_URL',
  'https://script.google.com/macros/s/AKfycbxTKcxuXQeLAV29FmKHvsWL76hdKweJZfnkye8EVdmG4clbMuaL2umKYlaOOFk0-UFU/exec'
);

const PYTHON_CERT_API = getEnvVar(
  'VITE_PYTHON_CERTIFICATE_API_URL',
  'https://script.google.com/macros/s/AKfycbyH1IP4W8EcYLTbHgb7Zr9LCkScGjZsy8zkMN-kieJG8HzogK-YqSlzLsi-Llz524qqng/exec'
);

const GAI_CERT_API = getEnvVar(
  'VITE_GAI_CERTIFICATE_API_URL',
  'https://script.google.com/macros/s/AKfycbwkfRzdstLEN19l99llDuZdv7gSocPsuVdGJrsmO26nvBi_nfK-2fY8_cALbHql2V-E/exec'
);

const LEGACY_CERT_API =
  'https://script.google.com/macros/s/AKfycbxlZtIKCjqnijS0-Iw7GJnm70f0l4ak2OCrQrPX5AXyKYjTbJbefkUm0pGS8zXYvFhY/exec';

/**
 * Direct CORS JSON query (NO JSONP / NO <script> tag injection).
 */
async function queryJsonWithTimeout(url: string, timeoutMs = 7000): Promise<unknown> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const contentType = response.headers.get('content-type') || '';
    if (!contentType.includes('application/json') && !contentType.includes('text/plain')) {
      throw new Error('Non-JSON response');
    }
    const text = await response.text();
    return JSON.parse(text) as unknown;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Normalizes different Google Apps Script and API response schemas into CertificateData.
 */
function normalizeCertificateResponse(raw: unknown, fallbackId: string): CertificateData | null {
  if (!raw || typeof raw !== 'object') return null;
  const record = raw as Record<string, unknown>;

  if (record.success === false || record.result === 'error' || record.found === false) {
    return null;
  }

  const certObj =
    record.certificate && typeof record.certificate === 'object'
      ? (record.certificate as Record<string, unknown>)
      : record;

  const pick = (keys: string[], fallback = ''): string => {
    for (const key of keys) {
      const value = certObj[key];
      if (typeof value === 'string' && value.trim()) return value.trim();
    }
    return fallback;
  };

  const fullName = pick(['fullName', 'Full Name', 'name', 'Name', 'studentName']);
  if (!fullName) return null;

  const certificateId = pick(['certificateId', 'CertificateID', 'Certificate ID', 'id'], fallbackId);

  return {
    fullName,
    certificateId,
    completionDate: pick(['completionDate', 'Completion Date', 'Date', 'date', 'issueDate']),
    course: pick(['course', 'Program', 'courseName', 'eventTitle'], 'Kaizen Q Events Bootcamp'),
    organization: pick(['organization', 'IssuedBy', 'Organization'], 'Kaizen Q Events'),
    verificationUrl: pick(
      ['verificationUrl', 'Verification URL'],
      `https://kaizenqevents.click/verify?cert=${encodeURIComponent(certificateId)}`
    ),
    pdfUrl: pick(['pdfUrl', 'PDF URL', 'pdf_url', 'driveUrl', 'fileUrl']),
  };
}

export const certificateService = {
  /**
   * Verify a Certificate ID via the server-side proxy (`/api/certificates/verify`).
   * JSONP <script> injection has been completely removed for security.
   * Falls back to direct CORS JSON fetch only when `/api/*` is unavailable (e.g., local Vite dev).
   */
  verifyCertificateById: async (certificateId: string): Promise<CertificateVerificationResult> => {
    const trimmedId = certificateId.trim();
    if (!trimmedId) return { status: 'not_found', certificate: null };

    // 1. Primary secure path: Vercel Serverless proxy (Firestore-first no-store + legacy fallback)
    try {
      const apiUrl = `${API_BASE_URL}/api/certificates/verify?cert=${encodeURIComponent(trimmedId)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = await fetch(apiUrl, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const contentType = response.headers.get('content-type') || '';

        if (contentType.includes('application/json')) {
          if (response.status === 404) {
            const errPayload = (await response.json().catch(() => ({}))) as {
              revoked?: boolean;
            };
            if (errPayload?.revoked === true) {
              return { status: 'revoked', certificate: null };
            }
            return { status: 'not_found', certificate: null };
          }
          if (response.status === 400) {
            return { status: 'not_found', certificate: null };
          }
          if (response.ok) {
            const payload = (await response.json()) as {
              found?: boolean;
              revoked?: boolean;
              type?: string;
              placementLabel?: string;
              certificate?: CertificateData | null;
            };
            if (payload.revoked === true) {
              return { status: 'revoked', certificate: null };
            }
            if (payload.found === false || !payload.certificate) {
              return { status: 'not_found', certificate: null };
            }
            const normalized = normalizeCertificateResponse(payload.certificate, trimmedId);
            if (!normalized) {
              return { status: 'not_found', certificate: null };
            }
            return {
              status: 'valid',
              certificate: {
                ...normalized,
                ...(payload.type ? { type: payload.type } : {}),
                ...(payload.placementLabel ? { placementLabel: payload.placementLabel } : {}),
              },
            };
          }
          if (response.status >= 500) {
            throw new Error(`Certificate verification API error (${response.status})`);
          }
        }
      } finally {
        clearTimeout(timer);
      }
    } catch {
      // Fall through to direct CORS JSON endpoints if proxy is unavailable in local dev
    }

    // 2. Fallback: direct CORS JSON fetch ONLY (never JSONP)
    const upperId = trimmedId.toUpperCase();
    const candidateEndpoints: string[] = [];

    if (upperId.startsWith('KQE-PY-')) {
      candidateEndpoints.push(PYTHON_CERT_API);
      if (PRIMARY_CERT_API !== PYTHON_CERT_API) candidateEndpoints.push(PRIMARY_CERT_API);
    } else if (
      upperId.startsWith('KQE-GAI-') ||
      upperId.startsWith('KQE-GENAI-') ||
      upperId.startsWith('KQE-AAI-')
    ) {
      candidateEndpoints.push(GAI_CERT_API);
      if (PRIMARY_CERT_API !== GAI_CERT_API) candidateEndpoints.push(PRIMARY_CERT_API);
    } else {
      candidateEndpoints.push(PRIMARY_CERT_API);
      if (LEGACY_CERT_API !== PRIMARY_CERT_API) candidateEndpoints.push(LEGACY_CERT_API);
    }

    let lastError: Error | null = null;

    for (const endpoint of candidateEndpoints) {
      try {
        const queryUrl = `${endpoint}?action=verify&cert=${encodeURIComponent(trimmedId)}`;
        const rawResponse = await queryJsonWithTimeout(queryUrl, 7000);
        const cert = normalizeCertificateResponse(rawResponse, trimmedId);
        if (cert) return { status: 'valid', certificate: cert };
      } catch (err) {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
    }

    if (lastError && candidateEndpoints.length === 1) {
      throw lastError;
    }

    return { status: 'not_found', certificate: null };
  },

  getCertificateById: async (certificateId: string): Promise<CertificateData | null> => {
    const result = await certificateService.verifyCertificateById(certificateId);
    return result.status === 'valid' ? result.certificate : null;
  },
};
