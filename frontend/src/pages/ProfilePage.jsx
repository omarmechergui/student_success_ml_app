import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, KeyRound, Mail, Shield, User } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { ErrorState, LoadingState } from "../components/StateViews";

export default function ProfilePage() {
  const { user, logout } = useAuth();
  const [profile, setProfile] = useState(user);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [pwError, setPwError] = useState("");
  const [pwSuccess, setPwSuccess] = useState("");

  const fetchProfile = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const res = await api.getMe();
      setProfile(res.user);
    } catch (err) {
      setLoadError(err.message || "Failed to load profile.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchProfile();
  }, [fetchProfile]);

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    setPwError("");
    setPwSuccess("");

    if (!currentPassword) {
      setPwError("Please enter your current password.");
      return;
    }
    if (newPassword.length < 10 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      setPwError("New password must be at least 10 characters and include letters and numbers.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError("New passwords do not match.");
      return;
    }

    setSaving(true);
    try {
      await api.changePassword({ current_password: currentPassword, new_password: newPassword });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwSuccess("Password updated! Signing you out so you can sign back in with your new password...");
      setTimeout(() => {
        logout();
      }, 1800);
    } catch (err) {
      setPwError(err.message || "Could not update password.");
    } finally {
      setSaving(false);
    }
  };

  if (loading && !profile) return <LoadingState message="Loading your profile..." />;
  if (loadError && !profile) return <ErrorState error={loadError} onRetry={fetchProfile} />;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-50 text-blue-600">
            {profile?.role === "admin" ? <Shield className="h-5 w-5" /> : <User className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900">My Profile</h2>
            <p className="text-xs text-slate-500">Manage your account details and password security.</p>
          </div>
        </div>

        <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 border-t border-slate-100 pt-4 text-sm">
          <div>
            <dt className="text-xs font-medium text-slate-500">Display Name</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">{profile?.display_name}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500 flex items-center gap-1">
              <Mail className="h-3.5 w-3.5" /> Email Address
            </dt>
            <dd className="mt-0.5 font-medium text-slate-900">{profile?.email}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Account Type</dt>
            <dd className="mt-1">
              <span
                className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${
                  profile?.role === "admin"
                    ? "border-blue-200 bg-blue-50 text-blue-700"
                    : "border-slate-200 bg-slate-100 text-slate-700"
                }`}
              >
                {profile?.role === "admin" ? "Administrator" : "Student / Standard User"}
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Member Since</dt>
            <dd className="mt-0.5 text-slate-700">
              {profile?.created_at ? String(profile.created_at).slice(0, 10) : "—"}
            </dd>
          </div>
        </dl>
      </div>

      {/* Password Update */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4 text-blue-600" />
          <h3 className="text-base font-bold text-slate-900">Change Password</h3>
        </div>
        <p className="text-xs text-slate-600">
          Updating your password signs out all active sessions for your security.
        </p>

        {pwError && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 mt-0.5 text-red-600" />
            <span>{pwError}</span>
          </div>
        )}
        {pwSuccess && (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-emerald-600" />
            <span>{pwSuccess}</span>
          </div>
        )}

        <form onSubmit={handlePasswordChange} className="space-y-4 max-w-md">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Current Password</label>
            <input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Min 10 characters, letters + numbers"
              autoComplete="new-password"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {saving ? "Updating Password..." : "Update Password"}
          </button>
        </form>
      </div>
    </div>
  );
}
