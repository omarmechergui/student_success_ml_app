import { Link, Navigate, useLocation } from "react-router-dom";
import { ShieldAlert } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { LoadingState } from "./StateViews";

export default function ProtectedRoute({ children, requiredRole = null }) {
  const { authReady, isAuthenticated, role } = useAuth();
  const location = useLocation();

  if (!authReady) {
    return <LoadingState message="Verifying session..." />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  if (requiredRole && role !== requiredRole) {
    return (
      <div className="mx-auto max-w-lg rounded-xl border border-red-200 bg-white p-6 text-center space-y-3">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600">
          <ShieldAlert className="h-6 w-6" />
        </div>
        <h2 className="text-base font-bold text-slate-900">Administrator Access Required</h2>
        <p className="text-xs text-slate-600">
          Your account (<span className="font-semibold">{role}</span>) does not have permission to view this page.
        </p>
        <Link
          to="/"
          className="inline-flex items-center rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          Return to Dashboard
        </Link>
      </div>
    );
  }

  return children;
}
