import type { UserProfile } from '../types';
import {
  sendPasswordResetEmail,
  sendEmailVerification,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  auth,
  googleProvider,
  signInWithPopup,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut as firebaseSignOut,
} from './firebase';
import { userService } from './userService';

const STORAGE_KEY = 'kqe_current_user';
const LEGACY_USERS_DB_KEY = 'kqe_registered_users';
const APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbwxsNaSEYmr4ZIKh3R9GZi70uDHhJ0dB99w8yNafKUzdy27vytz8GkuqH6QS-1wq1lu_Q/exec';

export interface LoginWithEmailParams {
  email: string;
  password?: string;
  otp?: string; // Kept for backwards compatibility in types
}

export interface RegisterWithEmailParams {
  displayName: string;
  email: string;
  password?: string;
  confirmPassword?: string;
  college?: string;
  branch?: string;
  phone?: string;
  year?: string;
}

/**
 * Strip forbidden sensitive fields defensively so passwords or tokens are never sent to logs/sheets.
 */
function sanitizeAuditPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const sanitized = { ...payload };
  delete sanitized.password;
  delete sanitized.confirmPassword;
  delete sanitized.idToken;
  delete sanitized.token;
  delete sanitized.accessToken;
  return sanitized;
}

function getFriendlyAuthError(code?: string, fallback?: string): string {
  switch (code) {
    case 'auth/popup-blocked':
      return 'Google sign-in was blocked by your browser. Please allow pop-ups and try again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was cancelled. Please try again.';
    case 'auth/unauthorized-domain':
      return 'This domain is not authorized for sign-in. Please verify Firebase Auth domain settings.';
    case 'auth/invalid-credential':
    case 'auth/user-not-found':
    case 'auth/wrong-password':
      return 'Invalid email or password. Please try again.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email address.';
    case 'auth/weak-password':
      return 'Password is too weak. Please use at least 6 characters.';
    case 'auth/too-many-requests':
      return 'Too many attempts. Please wait a moment and try again.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Please contact support.';
    case 'auth/network-request-failed':
    case 'auth/internal-error':
      return 'Unable to reach authentication service. Please check your internet connection and try again.';
    default:
      return fallback || 'Authentication could not be completed. Please try again.';
  }
}

export function buildProfileFromFirebaseUser(
  fbUser: FirebaseUser,
  overrides?: Partial<UserProfile>
): UserProfile {
  const providerId = fbUser.providerData[0]?.providerId;
  const authProvider: 'google' | 'email' =
    overrides?.authProvider || (providerId === 'google.com' ? 'google' : 'email');

  return {
    uid: fbUser.uid,
    displayName:
      overrides?.displayName?.trim() ||
      fbUser.displayName?.trim() ||
      fbUser.email?.split('@')[0] ||
      'User',
    email: (overrides?.email || fbUser.email || '').toLowerCase(),
    photoURL: overrides?.photoURL || fbUser.photoURL || undefined,
    authProvider,
    college: overrides?.college?.trim() || undefined,
    branch: overrides?.branch?.trim() || undefined,
    phone: overrides?.phone?.trim() || undefined,
    year: overrides?.year?.trim() || undefined,
    createdAt: overrides?.createdAt || fbUser.metadata.creationTime || new Date().toISOString(),
  };
}

function saveCachedProfile(profile: UserProfile): void {
  try {
    // Store ONLY safe display metadata (never passwords, tokens, or roles)
    const safeProfile: UserProfile = {
      uid: profile.uid,
      displayName: profile.displayName,
      email: profile.email,
      photoURL: profile.photoURL,
      authProvider: profile.authProvider,
      college: profile.college,
      branch: profile.branch,
      phone: profile.phone,
      year: profile.year,
      createdAt: profile.createdAt,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(safeProfile));
    // Clean up legacy full-users list cache if present
    localStorage.removeItem(LEGACY_USERS_DB_KEY);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export const authService = {
  getCurrentUser: (): UserProfile | null => {
    try {
      const stored = localStorage.getItem(STORAGE_KEY);
      if (!stored) return null;
      const parsed = JSON.parse(stored) as Partial<UserProfile>;
      if (!parsed || typeof parsed.uid !== 'string' || typeof parsed.email !== 'string') {
        return null;
      }
      return parsed as UserProfile;
    } catch {
      return null;
    }
  },

  clearLocalAuthCache: (): void => {
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_USERS_DB_KEY);
    } catch {
      // Ignore storage errors
    }
  },

  getIdToken: async (forceRefresh = false): Promise<string | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    return current.getIdToken(forceRefresh);
  },

  logActionToSheets: async (payload: Record<string, unknown>) => {
    try {
      // NEVER transmit passwords, tokens, or sensitive credentials to Google Sheets
      const safePayload = sanitizeAuditPayload(payload);
      await fetch(APPS_SCRIPT_URL, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(safePayload),
      });
    } catch (err) {
      console.warn('Failed to log auth event to Google Sheets, continuing...', err);
    }
  },

  loginWithGoogle: async (): Promise<UserProfile> => {
    try {
      const userCredential = await signInWithPopup(auth, googleProvider);
      const fbUser = userCredential.user;

      const baseProfile = buildProfileFromFirebaseUser(fbUser, {
        authProvider: 'google',
      });
      const mergedProfile = await userService.upsertUserProfile(baseProfile);
      saveCachedProfile(mergedProfile);

      void authService.logActionToSheets({
        action: 'login',
        userId: fbUser.uid,
        email: fbUser.email,
        provider: 'Google',
        timestamp: new Date().toISOString(),
      });

      return mergedProfile;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      console.warn('Google sign-in error:', code);
      throw new Error(
        getFriendlyAuthError(code, 'Google sign-in could not be completed. Please try again.')
      );
    }
  },

  loginWithEmail: async ({ email, password }: LoginWithEmailParams): Promise<UserProfile> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      throw new Error('Please enter both email and password.');
    }

    try {
      const userCredential = await signInWithEmailAndPassword(auth, cleanEmail, password);
      const fbUser = userCredential.user;

      const baseProfile = buildProfileFromFirebaseUser(fbUser, {
        email: cleanEmail,
        authProvider: 'email',
      });
      const mergedProfile = await userService.upsertUserProfile(baseProfile);
      saveCachedProfile(mergedProfile);

      void authService.logActionToSheets({
        action: 'login',
        userId: fbUser.uid,
        email: cleanEmail,
        provider: 'Email/Password',
        timestamp: new Date().toISOString(),
      });

      return mergedProfile;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      throw new Error(getFriendlyAuthError(code, 'Failed to sign in with email and password.'));
    }
  },

  registerWithEmail: async (params: RegisterWithEmailParams): Promise<UserProfile> => {
    const cleanEmail = params.email.trim().toLowerCase();
    const cleanName = params.displayName.trim();

    if (!cleanEmail || !cleanName) {
      throw new Error('Full name and email address are required.');
    }
    if (!params.password) {
      throw new Error('Password is required.');
    }
    if (params.password !== params.confirmPassword) {
      throw new Error('Passwords do not match.');
    }
    if (params.password.length < 6) {
      throw new Error('Password must be at least 6 characters.');
    }

    try {
      const userCredential = await createUserWithEmailAndPassword(auth, cleanEmail, params.password);
      const fbUser = userCredential.user;

      // Persist displayName on the Firebase Auth identity record as well
      try {
        await updateProfile(fbUser, { displayName: cleanName });
      } catch {
        // Non-fatal if profile update fails
      }

      // Send verification email (non-blocking)
      try {
        await sendEmailVerification(fbUser);
      } catch {
        // Non-fatal (rate limits / domain settings)
      }

      const newProfile = buildProfileFromFirebaseUser(fbUser, {
        displayName: cleanName,
        email: cleanEmail,
        authProvider: 'email',
        college: params.college,
        branch: params.branch,
        phone: params.phone,
        year: params.year,
        createdAt: new Date().toISOString(),
      });

      const savedProfile = await userService.upsertUserProfile(newProfile);
      saveCachedProfile(savedProfile);

      // SECURITY FIX: NEVER send password or confirmPassword to Google Sheets!
      void authService.logActionToSheets({
        action: 'register',
        userId: fbUser.uid,
        fullName: cleanName,
        email: cleanEmail,
        phone: params.phone?.trim() || '',
        year: params.year?.trim() || '',
        college: params.college?.trim() || '',
        branch: params.branch?.trim() || '',
        provider: 'Email/Password',
        timestamp: new Date().toISOString(),
      });

      return savedProfile;
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      throw new Error(getFriendlyAuthError(code, 'Failed to register with email and password.'));
    }
  },

  sendPasswordReset: async (email: string): Promise<void> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      throw new Error('Please enter your email address.');
    }
    try {
      await sendPasswordResetEmail(auth, cleanEmail);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      if (code === 'auth/user-not-found') {
        // Do not enumerate whether an email account exists
        return;
      }
      throw new Error(getFriendlyAuthError(code, 'Could not send password reset email.'));
    }
  },

  resendVerificationEmail: async (): Promise<void> => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('Please sign in to resend a verification email.');
    }
    if (current.emailVerified) {
      return;
    }
    try {
      await sendEmailVerification(current);
    } catch (err) {
      const code = (err as { code?: string } | null)?.code;
      throw new Error(getFriendlyAuthError(code, 'Could not send verification email.'));
    }
  },

  logout: async (): Promise<void> => {
    try {
      await firebaseSignOut(auth);
    } catch (err) {
      console.warn('Firebase logout issue:', err);
    } finally {
      authService.clearLocalAuthCache();
    }
  },

  /**
   * @deprecated Kept as a no-op stub for backwards compatibility.
   * User lists are no longer stored in browser localStorage.
   */
  getRegisteredUsers: (): UserProfile[] => [],
};
