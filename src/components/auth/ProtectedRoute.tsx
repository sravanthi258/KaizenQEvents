import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { MailCheck, ShieldAlert } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button } from '../ui';

interface ProtectedRouteProps {
  children: React.ReactNode;
  requireVerifiedEmail?: boolean;
}

/**
 * Route guard backed by Firebase Authentication (`onAuthStateChanged`).
 * Redirects unauthenticated visitors to `/login` preserving the original destination.
 */
export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({
  children,
  requireVerifiedEmail = false,
}) => {
  const { isLoggedIn, firebaseUser, loading, resendVerificationEmail, logout } = useAuth();
  const location = useLocation();
  const [resent, setResent] = React.useState(false);
  const [resendError, setResendError] = React.useState<string | null>(null);

  if (loading) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center gap-3 p-8" role="status" aria-live="polite">
        <div className="w-10 h-10 border-4 border-[#4285F4]/25 border-t-[#4285F4] rounded-full animate-spin" />
        <p className="text-sm font-medium text-[#5F6368]">Verifying your session...</p>
      </div>
    );
  }

  if (!isLoggedIn) {
    const returnTo = `${location.pathname}${location.search}`;
    return <Navigate to="/login" state={{ from: returnTo }} replace />;
  }

  if (requireVerifiedEmail && firebaseUser && !firebaseUser.emailVerified) {
    const handleResend = async () => {
      setResendError(null);
      try {
        await resendVerificationEmail();
        setResent(true);
      } catch (err) {
        setResendError(err instanceof Error ? err.message : 'Unable to send verification email.');
      }
    };

    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white border border-[#E8EAED] rounded-2xl p-8 text-center shadow-sm space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-[#FFF8E1] text-[#D97706] flex items-center justify-center">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-xl font-bold text-[#1A1A2E]">Verify Your Email</h1>
          <p className="text-sm text-[#5F6368]">
            Please verify your email address (<strong>{firebaseUser.email}</strong>) before accessing this page.
          </p>
          {resent && (
            <p className="text-xs font-semibold text-[#2E7D32] flex items-center justify-center gap-1.5">
              <MailCheck size={14} /> Verification email sent! Check your inbox.
            </p>
          )}
          {resendError && (
            <p className="text-xs font-semibold text-[#C62828]">{resendError}</p>
          )}
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            <Button variant="primary" size="sm" onClick={handleResend}>
              Resend Verification Email
            </Button>
            <Button variant="outline" size="sm" onClick={() => void logout()}>
              Sign Out
            </Button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
};
