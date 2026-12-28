// Server-only environment variable validation for Vercel Serverless Functions.
// Never import this module from frontend code under `src/`.

if ('window' in globalThis) {
  throw new Error('api/_lib/env.ts is server-only and must not run in a browser.');
}

export interface FirebaseAdminEnv {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export interface CashfreeEnv {
  appId: string;
  secretKey: string;
  webhookSecret: string;
  env: 'sandbox' | 'production';
}

function readRequired(name: string): string {
  const value = process.env[name];
  if (!value || !value.trim()) {
    throw new Error(`Missing required server environment variable: ${name}`);
  }
  return value.trim();
}

function normalizePrivateKey(raw: string): string {
  // Vercel stores multiline PEM keys with literal `\n` escape sequences.
  return raw.replace(/\\n/g, '\n');
}

export function getFirebaseAdminEnv(): FirebaseAdminEnv {
  const projectId = readRequired('FIREBASE_PROJECT_ID');
  const clientEmail = readRequired('FIREBASE_CLIENT_EMAIL');
  const privateKey = normalizePrivateKey(readRequired('FIREBASE_PRIVATE_KEY'));

  if (!privateKey.includes('BEGIN PRIVATE KEY')) {
    throw new Error('Invalid format for server environment variable: FIREBASE_PRIVATE_KEY');
  }

  return { projectId, clientEmail, privateKey };
}

export function isFirebaseAdminConfigured(): boolean {
  try {
    getFirebaseAdminEnv();
    return true;
  } catch {
    return false;
  }
}

export function getAllowedOrigins(): string[] {
  const configured = (process.env.ALLOWED_ORIGIN || 'https://kaizenqevents.click')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const isLocalDev =
    process.env.VERCEL_ENV === 'development' ||
    (process.env.NODE_ENV !== 'production' && !process.env.VERCEL_ENV);

  if (isLocalDev) {
    return Array.from(
      new Set([
        ...configured,
        'http://localhost:5173',
        'http://127.0.0.1:5173',
      ])
    );
  }

  return configured;
}

export function getCashfreeEnv(): CashfreeEnv {
  const appId = readRequired('CASHFREE_APP_ID');
  const secretKey = readRequired('CASHFREE_SECRET_KEY');
  const webhookSecret = readRequired('CASHFREE_WEBHOOK_SECRET');
  const envRaw = (process.env.CASHFREE_ENV || 'sandbox').trim().toLowerCase();

  if (envRaw !== 'sandbox' && envRaw !== 'production') {
    throw new Error('Invalid server environment variable: CASHFREE_ENV (expected "sandbox" or "production")');
  }

  return { appId, secretKey, webhookSecret, env: envRaw };
}

export function getAppsScriptSharedSecret(): string {
  return readRequired('APPS_SCRIPT_SHARED_SECRET');
}
