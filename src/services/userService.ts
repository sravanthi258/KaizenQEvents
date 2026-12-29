import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase';
import type { UserProfile } from '../types';

/**
 * Normalizes Firestore `Timestamp` instances, serialized `{ seconds, nanoseconds }`
 * objects, `Date` values, epoch milliseconds, or ISO date strings into an ISO-8601 string.
 */
export function normalizeTimestampToIso(value: unknown, fallback?: string): string {
  if (value && typeof value === 'object') {
    const maybeTimestamp = value as { toDate?: unknown; seconds?: unknown; nanoseconds?: unknown };
    if (typeof maybeTimestamp.toDate === 'function') {
      const converted = (maybeTimestamp.toDate as () => unknown)();
      if (converted instanceof Date && !Number.isNaN(converted.getTime())) {
        return converted.toISOString();
      }
    }
    if (typeof maybeTimestamp.seconds === 'number' && Number.isFinite(maybeTimestamp.seconds)) {
      const nanos =
        typeof maybeTimestamp.nanoseconds === 'number' && Number.isFinite(maybeTimestamp.nanoseconds)
          ? maybeTimestamp.nanoseconds
          : 0;
      const ms = maybeTimestamp.seconds * 1000 + Math.floor(nanos / 1_000_000);
      const d = new Date(ms);
      if (!Number.isNaN(d.getTime())) {
        return d.toISOString();
      }
    }
  }

  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) {
      return d.toISOString();
    }
  }

  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Date.parse(value);
    if (!Number.isNaN(parsed)) {
      return new Date(parsed).toISOString();
    }
  }

  return fallback || new Date().toISOString();
}

/**
 * Safely read and upsert non-privileged student profile data in Firestore `users/{uid}`.
 *
 * Security notes:
 * - Strictly writes ONLY allowlisted profile fields matching `firestore.rules`.
 * - NEVER writes `role`, `admin`, or password fields.
 * - Non-destructive: existing non-empty profile fields are preserved when not provided.
 */
export const userService = {
  getUserProfile: async (uid: string): Promise<UserProfile | null> => {
    if (!uid) return null;
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists()) return null;
      const data = snap.data() as Record<string, unknown>;
      return {
        uid: typeof data.uid === 'string' ? data.uid : uid,
        displayName: typeof data.displayName === 'string' ? data.displayName : 'User',
        email: typeof data.email === 'string' ? data.email : '',
        photoURL: typeof data.photoURL === 'string' ? data.photoURL : undefined,
        authProvider: data.authProvider === 'google' ? 'google' : 'email',
        phone: typeof data.phone === 'string' ? data.phone : undefined,
        college: typeof data.college === 'string' ? data.college : undefined,
        branch: typeof data.branch === 'string' ? data.branch : undefined,
        year: typeof data.year === 'string' ? data.year : undefined,
        createdAt: normalizeTimestampToIso(data.createdAt),
      };
    } catch (err) {
      console.warn('Could not fetch Firestore user profile:', err);
      return null;
    }
  },

  upsertUserProfile: async (profile: UserProfile): Promise<UserProfile> => {
    if (!profile.uid) return profile;

    try {
      const userRef = doc(db, 'users', profile.uid);
      const existingSnap = await getDoc(userRef);
      const existing = existingSnap.exists()
        ? (existingSnap.data() as Record<string, unknown>)
        : null;

      // Preserve existing non-empty values so Google/Email logins never wipe profile details
      const pick = (incoming?: string, prev?: unknown): string | undefined => {
        if (incoming && incoming.trim() !== '') return incoming.trim();
        if (typeof prev === 'string' && prev.trim() !== '') return prev.trim();
        return undefined;
      };

      const safeDisplayName = pick(profile.displayName, existing?.displayName) || 'User';
      const safeEmail = (pick(profile.email, existing?.email) || '').toLowerCase();
      const safePhotoURL = pick(profile.photoURL, existing?.photoURL);
      const safePhone = pick(profile.phone, existing?.phone);
      const safeCollege = pick(profile.college, existing?.college);
      const safeBranch = pick(profile.branch, existing?.branch);
      const safeYear = pick(profile.year, existing?.year);

      const docPayload: Record<string, unknown> = {
        uid: profile.uid,
        displayName: safeDisplayName,
        email: safeEmail,
        authProvider: profile.authProvider,
        updatedAt: serverTimestamp(),
      };

      if (safePhotoURL !== undefined) docPayload.photoURL = safePhotoURL;
      if (safePhone !== undefined) docPayload.phone = safePhone;
      if (safeCollege !== undefined) docPayload.college = safeCollege;
      if (safeBranch !== undefined) docPayload.branch = safeBranch;
      if (safeYear !== undefined) docPayload.year = safeYear;

      if (!existing) {
        docPayload.createdAt = serverTimestamp();
        await setDoc(userRef, docPayload);
      } else {
        // Update ONLY mutable safe profile fields (matches `firestore.rules` update allowlist)
        const updatePayload: Record<string, unknown> = {
          displayName: safeDisplayName,
          updatedAt: serverTimestamp(),
        };
        if (safePhotoURL !== undefined) updatePayload.photoURL = safePhotoURL;
        if (safePhone !== undefined) updatePayload.phone = safePhone;
        if (safeCollege !== undefined) updatePayload.college = safeCollege;
        if (safeBranch !== undefined) updatePayload.branch = safeBranch;
        if (safeYear !== undefined) updatePayload.year = safeYear;
        await setDoc(userRef, updatePayload, { merge: true });
      }

      return {
        uid: profile.uid,
        displayName: safeDisplayName,
        email: safeEmail,
        photoURL: safePhotoURL,
        authProvider: profile.authProvider,
        phone: safePhone,
        college: safeCollege,
        branch: safeBranch,
        year: safeYear,
        createdAt: existing
          ? normalizeTimestampToIso(existing.createdAt, profile.createdAt)
          : normalizeTimestampToIso(profile.createdAt),
      };
    } catch (err) {
      // Do not break existing login/signup flows if Firestore rules block client writes
      console.warn('Could not sync Firestore user profile:', err);
      return profile;
    }
  },
};
