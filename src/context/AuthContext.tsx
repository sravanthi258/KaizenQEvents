import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import type { UserProfile } from '../types';
import { auth } from '../services/firebase';
import {
  authService,
  buildProfileFromFirebaseUser,
  type LoginWithEmailParams,
  type RegisterWithEmailParams,
} from '../services/auth';
import { userService } from '../services/userService';
import { verifyCurrentSession, type ServerUserRole } from '../services/apiClient';
import { AuthModal } from '../components/auth/AuthModal';

interface AuthContextType {
  user: UserProfile | null;
  firebaseUser: FirebaseUser | null;
  loading: boolean;
  isLoggedIn: boolean;
  role: ServerUserRole;
  isAdmin: boolean;
  isOrganizer: boolean;
  sessionVerified: boolean;
  authError: string | null;
  clearAuthError: () => void;
  loginWithGoogle: () => Promise<UserProfile>;
  loginWithEmail: (params: LoginWithEmailParams) => Promise<UserProfile>;
  registerWithEmail: (params: RegisterWithEmailParams) => Promise<UserProfile>;
  sendPasswordReset: (email: string) => Promise<void>;
  resendVerificationEmail: () => Promise<void>;
  refreshSession: () => Promise<void>;
  logout: () => Promise<void>;
  openAuthModal: (mode?: 'login' | 'signup', redirectAfter?: string) => void;
  closeAuthModal: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [loading, setLoading] = useState(true);

  // Authoritative role derived ONLY from verified `/api/auth/me` backend response
  const [role, setRole] = useState<ServerUserRole>('student');
  const [isAdmin, setIsAdmin] = useState(false);
  const [isOrganizer, setIsOrganizer] = useState(false);
  const [sessionVerified, setSessionVerified] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Global Auth Modal State
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authModalMode, setAuthModalMode] = useState<'login' | 'signup'>('login');
  const [authModalRedirect, setAuthModalRedirect] = useState<string | undefined>(undefined);

  const resetRoleState = useCallback(() => {
    setRole('student');
    setIsAdmin(false);
    setIsOrganizer(false);
    setSessionVerified(false);
  }, []);

  const verifyBackendSession = useCallback(async (): Promise<boolean> => {
    const result = await verifyCurrentSession();
    if (result.status === 'verified') {
      setRole(result.user.role);
      setIsAdmin(result.user.isAdmin);
      setIsOrganizer(result.user.isOrganizer);
      setSessionVerified(true);
      return true;
    }

    if (result.status === 'rejected') {
      // Backend explicitly rejected expired/revoked/invalid ID token — sign out cleanly
      resetRoleState();
      setAuthError(result.message || 'Your session has expired. Please sign in again.');
      await authService.logout();
      setUser(null);
      setFirebaseUser(null);
      return false;
    }

    // API unavailable (e.g., local `vite dev` without Vercel runtime) — default safely to least privilege
    resetRoleState();
    return true;
  }, [resetRoleState]);

  useEffect(() => {
    let active = true;

    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;

      if (!fbUser) {
        setFirebaseUser(null);
        setUser(null);
        resetRoleState();
        authService.clearLocalAuthCache();
        setLoading(false);
        return;
      }

      setFirebaseUser(fbUser);

      // Hydrate profile from Firestore (preferred) or matching UID cache (non-privileged fields only)
      const cached = authService.getCurrentUser();
      const matchingCache = cached && cached.uid === fbUser.uid ? cached : undefined;
      const firestoreProfile = await userService.getUserProfile(fbUser.uid);

      if (!active) return;

      const resolvedProfile = buildProfileFromFirebaseUser(
        fbUser,
        firestoreProfile || matchingCache
      );
      setUser(resolvedProfile);

      // Verify ID token & custom claims with `/api/auth/me`
      await verifyBackendSession();

      if (active) {
        setLoading(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [resetRoleState, verifyBackendSession]);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const openAuthModal = (mode: 'login' | 'signup' = 'login', redirectAfter?: string) => {
    setAuthModalMode(mode);
    setAuthModalRedirect(redirectAfter);
    setAuthModalOpen(true);
  };

  const closeAuthModal = () => {
    setAuthModalOpen(false);
    setAuthModalRedirect(undefined);
  };

  const loginWithGoogle = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      const loggedInUser = await authService.loginWithGoogle();
      setUser(loggedInUser);
      await verifyBackendSession();
      return loggedInUser;
    } finally {
      setLoading(false);
    }
  };

  const loginWithEmail = async (params: LoginWithEmailParams) => {
    setLoading(true);
    setAuthError(null);
    try {
      const loggedInUser = await authService.loginWithEmail(params);
      setUser(loggedInUser);
      await verifyBackendSession();
      return loggedInUser;
    } finally {
      setLoading(false);
    }
  };

  const registerWithEmail = async (params: RegisterWithEmailParams) => {
    setLoading(true);
    setAuthError(null);
    try {
      const registeredUser = await authService.registerWithEmail(params);
      setUser(registeredUser);
      await verifyBackendSession();
      return registeredUser;
    } finally {
      setLoading(false);
    }
  };

  const sendPasswordReset = async (email: string) => {
    await authService.sendPasswordReset(email);
  };

  const resendVerificationEmail = async () => {
    await authService.resendVerificationEmail();
  };

  const refreshSession = useCallback(async () => {
    if (!auth.currentUser) {
      resetRoleState();
      return;
    }
    await auth.currentUser.getIdToken(true);
    await verifyBackendSession();
  }, [resetRoleState, verifyBackendSession]);

  const logout = async () => {
    setLoading(true);
    setAuthError(null);
    try {
      await authService.logout();
      setUser(null);
      setFirebaseUser(null);
      resetRoleState();
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        firebaseUser,
        loading,
        isLoggedIn: Boolean(user && firebaseUser),
        role,
        isAdmin,
        isOrganizer,
        sessionVerified,
        authError,
        clearAuthError,
        loginWithGoogle,
        loginWithEmail,
        registerWithEmail,
        sendPasswordReset,
        resendVerificationEmail,
        refreshSession,
        logout,
        openAuthModal,
        closeAuthModal,
      }}
    >
      {children}
      <AuthModal
        isOpen={authModalOpen}
        onClose={closeAuthModal}
        initialMode={authModalMode}
        redirectUrl={authModalRedirect}
      />
    </AuthContext.Provider>
  );
};

// oxlint-disable-next-line react/only-export-components
export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
