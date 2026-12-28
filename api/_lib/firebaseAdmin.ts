// Singleton Firebase Admin SDK initializer (server-only).
// Never import this module from frontend code under `src/`.

import { initializeApp, getApps, getApp, cert, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import { getFirebaseAdminEnv } from './env.js';

if ('window' in globalThis) {
  throw new Error('api/_lib/firebaseAdmin.ts is server-only and must not run in a browser.');
}

function getOrInitAdminApp(): App {
  if (getApps().length > 0) {
    return getApp();
  }

  const { projectId, clientEmail, privateKey } = getFirebaseAdminEnv();

  return initializeApp({
    credential: cert({
      projectId,
      clientEmail,
      privateKey,
    }),
    projectId,
  });
}

export function getAdminAuth(): Auth {
  return getAuth(getOrInitAdminApp());
}

export function getAdminDb(): Firestore {
  return getFirestore(getOrInitAdminApp());
}
