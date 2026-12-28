import React from 'react';
import { Navigate, Outlet, useLocation, Link } from 'react-router-dom';
import { ShieldAlert, ServerCrash, RefreshCw, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useAdminAuth } from '../../context/AdminAuthContext';
import type { ServerUserRole } from '../../services/apiClient';
import { AdminLayout } from './AdminLayout';

interface AdminRouteProps {
  allowedRoles?: ServerUserRole[];
  children?: React.ReactNode;
}

/**
 * Role-based route protection for `/admin/*`.
 * Fails closed: requires live Firebase Auth + server-verified custom claim from `/api/auth/me`.
 */
export const AdminRoute: React.FC<AdminRouteProps> = ({
  allowedRoles = ['admin', 'organizer'],
  children,
}) => {
  const { firebaseUser } = useAuth();
  const { isLoading, sessionVerified, role, hasPermission, logout, revalidate } = useAdminAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gray-50 gap-3" role="status" aria-live="polite">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-[#4285F4]" />
        <p className="text-sm text-gray-500 font-medium">Verifying permissions...</p>
      </div>
    );
  }

  // Not signed into Firebase Auth
  if (!firebaseUser) {
    return <Navigate to="/admin/login" state={{ from: `${location.pathname}${location.search}` }} replace />;
  }

  // Signed in, but backend token verification endpoint could not be reached (fail closed!)
  if (!sessionVerified) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-amber-200 p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-amber-50 text-amber-600 flex items-center justify-center">
            <ServerCrash size={28} />
          </div>
          <h1 className="text-xl font-bold text-gray-900">Verification Unavailable</h1>
          <p className="text-sm text-gray-600 leading-relaxed">
            Your administrator role could not be verified with the backend API. Access is denied until server-side verification succeeds.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            <button
              type="button"
              onClick={() => void revalidate()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <RefreshCw size={15} /> Retry Verification
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-sm font-medium rounded-lg transition-colors"
            >
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Authenticated & verified, but lacks required role (403 Forbidden)
  if (!hasPermission(allowedRoles)) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-red-200 p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-full bg-red-50 text-red-600 flex items-center justify-center">
            <ShieldAlert size={28} />
          </div>
          <h1 className="text-xl font-bold text-gray-900">403 — Access Denied</h1>
          <p className="text-sm text-gray-600 leading-relaxed">
            Your current role (<strong className="uppercase">{role}</strong>) does not have permission to access this area.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-2">
            <Link
              to="/"
              className="inline-flex items-center justify-center px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              Return Home
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-800 text-sm font-medium rounded-lg transition-colors"
            >
              <LogOut size={15} /> Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (children) {
    return <>{children}</>;
  }

  return (
    <AdminLayout>
      <Outlet />
    </AdminLayout>
  );
};
