import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAnalytics, isSupported, type Analytics } from 'firebase/analytics';
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const PROD_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDJGP2zQUG8Ps09Z-GiSv4VbySbh2vvTbo",
  authDomain: "auth.kaizenqevents.click",
  projectId: "kaizen-q-events",
  storageBucket: "kaizen-q-events.firebasestorage.app",
  messagingSenderId: "629050383580",
  appId: "1:629050383580:web:11a72574300891314ae819",
  measurementId: "G-R6LJR5S5X0",
};

function resolveFirebaseConfig() {
  const coreEnv = {
    VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY?.trim() || '',
    VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || '',
    VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim() || '',
    VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || '',
    VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || '',
    VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID?.trim() || '',
  };
  const measurementId = import.meta.env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || '';

  const isCustomFirebaseProject =
    coreEnv.VITE_FIREBASE_PROJECT_ID !== '' &&
    coreEnv.VITE_FIREBASE_PROJECT_ID !== PROD_FIREBASE_CONFIG.projectId;

  const hasOtherCoreOverride = Boolean(
    coreEnv.VITE_FIREBASE_API_KEY ||
    coreEnv.VITE_FIREBASE_AUTH_DOMAIN ||
    coreEnv.VITE_FIREBASE_STORAGE_BUCKET ||
    coreEnv.VITE_FIREBASE_MESSAGING_SENDER_ID ||
    coreEnv.VITE_FIREBASE_APP_ID
  );

  // Use Production defaults only when no custom project or other core override is set.
  if (!isCustomFirebaseProject && !hasOtherCoreOverride) {
    return {
      ...PROD_FIREBASE_CONFIG,
      measurementId: measurementId || PROD_FIREBASE_CONFIG.measurementId,
    };
  }

  // Fail fast on partial overrides to prevent silently mixing Staging and Production values.
  const missing = (Object.entries(coreEnv) as Array<[keyof typeof coreEnv, string]>)
    .filter(([, value]) => !value)
    .map(([key]) => key);

  if (missing.length > 0) {
    throw new Error(
      `Incomplete Firebase environment configuration. Missing: ${missing.join(', ')}. ` +
      `Provide all 6 core VITE_FIREBASE_* variables or unset them to use Production defaults.`
    );
  }

  return {
    apiKey: coreEnv.VITE_FIREBASE_API_KEY,
    authDomain: coreEnv.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: coreEnv.VITE_FIREBASE_PROJECT_ID,
    storageBucket: coreEnv.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: coreEnv.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: coreEnv.VITE_FIREBASE_APP_ID,
    // Prevent staging/preview builds from sending analytics to Production's GA4 stream
    measurementId:
      measurementId || (isCustomFirebaseProject ? undefined : PROD_FIREBASE_CONFIG.measurementId),
  };
}

export const firebaseConfig = resolveFirebaseConfig();

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export let analytics: Analytics | null = null;

if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
  isSupported()
    .then((supported) => {
      if (supported) {
        analytics = getAnalytics(app);
      }
    })
    .catch(() => {
      // Analytics unsupported in current browser environment
    });
}

export const googleProvider = new GoogleAuthProvider();

// Force Google Account Selector prompt in browser popup
googleProvider.setCustomParameters({
  prompt: 'select_account'
});

export { signInWithPopup, signOut, createUserWithEmailAndPassword, signInWithEmailAndPassword };
