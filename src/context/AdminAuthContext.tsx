import React, { createContext, useContext, useState, useCallback, useEffect } from 'react';
import { useAuth } from './AuthContext';
import { authService } from '../services/auth';
import { verifyCurrentSession, type ServerUserRole } from '../services/apiClient';

interface AdminLoginResult {
  success: boolean;
  error?: string;
}

interface AdminAuthContextType {
  isAdminLoggedIn: boolean;
  isAuthorizedForPortal: boolean;
  isLoading: boolean;
  adminName: string;
  adminEmail: string;
  role: ServerUserRole;
  isAdmin: boolean;
  isOrganizer: boolean;
  sessionVerified: boolean;
  hasPermission: (allowedRoles: ServerUserRole[]) => boolean;
  login: (email: string, password: string) => Promise<AdminLoginResult>;
  loginWithGoogle: () => Promise<AdminLoginResult>;
  logout: () => Promise<void>;
  revalidate: () => Promise<void>;
}

const LEGACY_SESSION_KEY = 'kaizen_admin_session';

const AdminAuthContext = createContext<AdminAuthContextType | undefined>(undefined);

/**
 * Role-based Admin & Organizer authentication backed strictly by Firebase Auth
 * and server-verified Firebase Custom Claims (`GET /api/auth/me`).
 *
 * SECURITY:
 * - Zero hardcoded credentials.
 * - Zero `sessionStorage` / `localStorage` auth bypasses.
 * - Fail-closed: if backend token verification is unavailable, portal access is denied.
 */
export const AdminAuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    firebaseUser,
    loading: authLoading,
    role,
    isAdmin,
    isOrganizer,
    sessionVerified,
    loginWithEmail,
    loginWithGoogle: firebaseLoginWithGoogle,
    logout: firebaseLogout,
    refreshSession,
  } = useAuth();

  const [verifying, setVerifying] = useState(false);

  // Purge legacy insecure sessionStorage flag if left behind in a returning browser
  useEffect(() => {
    try {
      sessionStorage.removeItem(LEGACY_SESSION_KEY);
    } catch {
      // Ignore storage access errors
    }
  }, []);

  const isAuthorizedForPortal = Boolean(
    firebaseUser && sessionVerified && (isAdmin || isOrganizer)
  );

  const hasPermission = useCallback(
    (allowedRoles: ServerUserRole[]) => {
      if (!firebaseUser || !sessionVerified) return false;
      return allowedRoles.includes(role);
    },
    [firebaseUser, sessionVerified, role]
  );

  const enforcePortalClaimAfterSignIn = useCallback(async (): Promise<AdminLoginResult> => {
    const check = await verifyCurrentSession();

    if (check.status === 'unavailable') {
      return {
        success: false,
        error:
          'Unable to verify administrator privileges with the backend API. Please ensure Vercel API functions are running and Firebase Admin environment variables are configured.',
      };
    }

    if (check.status === 'rejected') {
      await firebaseLogout();
      return {
        success: false,
        error: check.message || 'Your authentication token was rejected. Please sign in again.',
      };
    }

    if (!check.user.isAdmin && !check.user.isOrganizer) {
      // Signed-in student account lacks admin/organizer custom claim — deny and sign out
      await firebaseLogout();
      return {
        success: false,
        error: 'Access denied. This account does not have administrator or organizer privileges.',
      };
    }

    return { success: true };
  }, [firebaseLogout]);

  const login = async (email: string, password: string): Promise<AdminLoginResult> => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      return { success: false, error: 'Please enter both email address and password.' };
    }

    setVerifying(true);
    try {
      await loginWithEmail({ email: cleanEmail, password });
      return await enforcePortalClaimAfterSignIn();
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Invalid email or password.',
      };
    } finally {
      setVerifying(false);
    }
  };

  const loginWithGoogle = async (): Promise<AdminLoginResult> => {
    setVerifying(true);
    try {
      await firebaseLoginWithGoogle();
      return await enforcePortalClaimAfterSignIn();
    } catch (err) {
      return {
        success: false,
        error: err instanceof Error ? err.message : 'Google sign-in could not be completed.',
      };
    } finally {
      setVerifying(false);
    }
  };

  const logout = async (): Promise<void> => {
    try {
      sessionStorage.removeItem(LEGACY_SESSION_KEY);
    } catch {
      // Ignore storage access errors
    }
    await firebaseLogout();
    authService.clearLocalAuthCache();
  };

  const revalidate = async (): Promise<void> => {
    setVerifying(true);
    try {
      await refreshSession();
    } finally {
      setVerifying(false);
    }
  };

  return (
    <AdminAuthContext.Provider
      value={{
        isAdminLoggedIn: isAuthorizedForPortal,
        isAuthorizedForPortal,
        isLoading: authLoading || verifying,
        adminName: user?.displayName || firebaseUser?.email?.split('@')[0] || '',
        adminEmail: user?.email || firebaseUser?.email || '',
        role,
        isAdmin,
        isOrganizer,
        sessionVerified,
        hasPermission,
        login,
        loginWithGoogle,
        logout,
        revalidate,
      }}
    >
      {children}
    </AdminAuthContext.Provider>
  );
};

// oxlint-disable-next-line react/only-export-components
export const useAdminAuth = () => {
  const context = useContext(AdminAuthContext);
  if (context === undefined) {
    throw new Error('useAdminAuth must be used within an AdminAuthProvider');
  }
  return context;
};
