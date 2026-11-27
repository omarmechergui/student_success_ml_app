import { useCallback, useEffect, useState } from "react";
import { Database, RefreshCw, Search, Shield, Users } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { api } from "../services/api";
import { EmptyState, ErrorState, KpiCard, LoadingState } from "../components/StateViews";

export default function AdminUsersPage() {
  const { user: currentUser } = useAuth();
  const [usersData, setUsersData] = useState(null);
  const [dbStatus, setDbStatus] = useState(null);
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionMsg, setActionMsg] = useState("");
  const [busyId, setBusyId] = useState("");

  const load = useCallback(async (reconnect = false) => {
    setLoading(true);
    setError("");
    try {
      const [usersRes, dbRes] = await Promise.all([
        api.getAdminUsers({ search, role: roleFilter, status: statusFilter }),
        api.getDatabaseStatus({ reconnect }),
      ]);
      setUsersData(usersRes);
      setDbStatus(dbRes);
    } catch (err) {
      setError(err.message || "Failed to load admin console.");
    } finally {
      setLoading(false);
    }
  }, [search, roleFilter, statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleRoleToggle = async (target) => {
    const nextRole = target.role === "admin" ? "user" : "admin";
    setBusyId(target.user_id);
    setActionMsg("");
    setError("");
    try {
      await api.updateAdminUserRole(target.user_id, nextRole);
      setActionMsg(`Updated ${target.email} role to '${nextRole}'.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  };

  const handleStatusToggle = async (target) => {
    const nextStatus = target.status === "active" ? "disabled" : "active";
    setBusyId(target.user_id);
    setActionMsg("");
    setError("");
    try {
      await api.updateAdminUserStatus(target.user_id, nextStatus);
      setActionMsg(`Updated ${target.email} status to '${nextStatus}'.`);
      await load();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusyId("");
    }
  };

  if (loading && !usersData) {
    return <LoadingState message="Loading Admin Console..." />;
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <Shield className="h-5 w-5 text-blue-600" />
            <h2 className="text-lg font-bold text-slate-900">Administration Console</h2>
          </div>
          <p className="mt-1 text-xs text-slate-600">
            Manage platform accounts, RBAC roles, account status, and MongoDB infrastructure health.
          </p>
        </div>
        <button
          type="button"
          onClick={() => load(true)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh &amp; Reconnect DB
        </button>
      </div>

      {usersData && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
          <KpiCard label="Registered Accounts" value={usersData.total} subtext="Matched users" icon={Users} accent="blue" />
          <KpiCard
            label="History DB Status"
            value={dbStatus?.connected ? "Connected" : dbStatus?.status || "Offline"}
            subtext={dbStatus?.database || "student_success_predictor"}
            icon={Database}
            accent={dbStatus?.connected ? "green" : "amber"}
          />
          <KpiCard
            label="Signed-In Admin"
            value={currentUser?.display_name || "Admin"}
            subtext={currentUser?.email}
            accent="slate"
          />
        </div>
      )}

      {actionMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          {actionMsg}
        </div>
      )}
      {error && <ErrorState error={error} onRetry={() => load()} />}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 p-4 grid grid-cols-1 gap-3 sm:grid-cols-3 bg-slate-50/50">
          <div className="relative">
            <Search className="h-4 w-4 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search email, name, user ID..."
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900"
            />
          </div>
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
          >
            <option value="">All Roles</option>
            <option value="user">User</option>
            <option value="admin">Admin</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800"
          >
            <option value="">All Statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </div>

        {!usersData?.items?.length ? (
          <div className="p-6">
            <EmptyState title="No accounts found" description="Try clearing your search or role filters." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left font-semibold uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Role</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {usersData.items.map((u) => {
                  const isSelf = u.user_id === currentUser?.user_id;
                  return (
                    <tr key={u.user_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">{u.display_name}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            u.role === "admin"
                              ? "border-blue-200 bg-blue-50 text-blue-700"
                              : "border-slate-200 bg-slate-100 text-slate-700"
                          }`}
                        >
                          {u.role}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                            u.status === "active"
                              ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                              : "border-red-200 bg-red-50 text-red-700"
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-slate-600 whitespace-nowrap">
                        {String(u.created_at || "").slice(0, 10)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2">
                        <button
                          type="button"
                          disabled={isSelf || busyId === u.user_id}
                          onClick={() => handleRoleToggle(u)}
                          title={isSelf ? "Cannot demote yourself" : "Toggle user/admin role"}
                          className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          {u.role === "admin" ? "Demote to User" : "Promote to Admin"}
                        </button>
                        <button
                          type="button"
                          disabled={isSelf || busyId === u.user_id}
                          onClick={() => handleStatusToggle(u)}
                          title={isSelf ? "Cannot disable yourself" : "Enable or disable account"}
                          className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold disabled:opacity-40 ${
                            u.status === "active"
                              ? "border-red-200 bg-red-50 text-red-700 hover:bg-red-100"
                              : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {u.status === "active" ? "Disable" : "Enable"}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
