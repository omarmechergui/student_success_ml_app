import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  BookOpen,
  CheckCircle2,
  Database,
  GitCompare,
  GraduationCap,
  History,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Server,
  Shield,
  SlidersHorizontal,
  Sparkles,
  User,
  X,
} from "lucide-react";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";

const STUDENT_NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/predict", label: "New Prediction", icon: Sparkles },
  { to: "/history", label: "My Prediction History", icon: History },
  { to: "/profile", label: "My Profile", icon: User },
];

const GUEST_NAV = [
  { to: "/", label: "Dashboard", icon: LayoutDashboard },
  { to: "/predict", label: "New Prediction", icon: Sparkles },
];

const ADMIN_GROUPS = [
  {
    heading: "Overview",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard },
      { to: "/predict", label: "New Prediction", icon: Sparkles },
      { to: "/profile", label: "My Profile", icon: User },
    ],
  },
  {
    heading: "Users & History",
    items: [
      { to: "/admin/users", label: "User Management", icon: Shield },
      { to: "/history", label: "Global Prediction History", icon: History },
    ],
  },
  {
    heading: "Models & Dataset",
    items: [
      { to: "/dataset", label: "Dataset Explorer", icon: Database },
      { to: "/models", label: "Model Comparison", icon: GitCompare },
      { to: "/evaluation", label: "Model Evaluation", icon: Activity },
      { to: "/feature-importance", label: "Feature Importance", icon: SlidersHorizontal },
      { to: "/learn", label: "ML Learning Center", icon: BookOpen },
    ],
  },
  {
    heading: "System",
    items: [{ to: "/admin/system", label: "System Monitoring", icon: Server }],
  },
];

const ALL_ROUTE_ITEMS = [
  ...STUDENT_NAV,
  ...ADMIN_GROUPS.flatMap((g) => g.items),
];

const EXTRA_TITLES = {
  "/login": "Sign In",
  "/register": "Create Account",
};

export default function Layout() {
  const { user, isAuthenticated, isAdmin, logout } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [health, setHealth] = useState(null);
  const [healthError, setHealthError] = useState(false);
  const location = useLocation();

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let mounted = true;
    const refreshHealth = () => {
      api
        .getHealth()
        .then((res) => {
          if (mounted) {
            setHealth(res);
            setHealthError(false);
          }
        })
        .catch(() => {
          if (mounted) setHealthError(true);
        });
    };
    refreshHealth();
    window.addEventListener("db-status-changed", refreshHealth);
    return () => {
      mounted = false;
      window.removeEventListener("db-status-changed", refreshHealth);
    };
  }, [location.pathname]);

  const activeNavItems = isAdmin
    ? ADMIN_GROUPS.flatMap((g) => g.items)
    : isAuthenticated
    ? STUDENT_NAV
    : GUEST_NAV;

  const currentTitle =
    activeNavItems.find((item) => item.to === location.pathname)?.label ||
    ALL_ROUTE_ITEMS.find((item) => item.to === location.pathname)?.label ||
    EXTRA_TITLES[location.pathname] ||
    "Student Success Predictor";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 shrink-0 border-r border-slate-200 bg-white flex flex-col transition-transform duration-150 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 items-center justify-between border-b border-slate-200 px-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <GraduationCap className="h-5 w-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-slate-900 leading-tight">Student Success</div>
              <div className="text-[11px] font-medium text-slate-500">
                {isAdmin ? "Admin Analytics Console" : "Student Risk Helper"}
              </div>
            </div>
          </div>
          <button
            type="button"
            className="rounded-md p-1 text-slate-500 hover:bg-slate-100 lg:hidden"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-4 p-3 overflow-y-auto">
          {isAdmin ? (
            ADMIN_GROUPS.map((group) => (
              <div key={group.heading} className="space-y-1">
                <div className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {group.heading}
                </div>
                {group.items.map(({ to, label, icon: Icon }) => (
                  <NavLink
                    key={to}
                    to={to}
                    end={to === "/"}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                        isActive
                          ? "bg-blue-50 text-blue-700 border border-blue-100"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{label}</span>
                  </NavLink>
                ))}
              </div>
            ))
          ) : (
            <div className="space-y-1">
              {(isAuthenticated ? STUDENT_NAV : GUEST_NAV).map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === "/"}
                  className={({ isActive }) =>
                    `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                      isActive
                        ? "bg-blue-50 text-blue-700 border border-blue-100"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </NavLink>
              ))}
            </div>
          )}
        </nav>

        <div className="border-t border-slate-200 p-4 text-xs text-slate-500 space-y-2 bg-slate-50/70">
          {isAuthenticated ? (
            <button
              type="button"
              onClick={logout}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Logout</span>
            </button>
          ) : (
            <div className="flex items-center gap-2 pb-2 border-b border-slate-200 lg:hidden">
              <Link
                to="/login"
                className="flex-1 text-center rounded-md bg-blue-600 px-2.5 py-1.5 font-semibold text-white"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="flex-1 text-center rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-semibold text-slate-700"
              >
                Register
              </Link>
            </div>
          )}

          {isAdmin ? (
            <>
              <div className="font-semibold text-slate-700 flex items-center gap-1.5">
                <BarChart3 className="h-3.5 w-3.5 text-blue-600" />
                Anti-Leakage Standard
              </div>
              <p>Target: Pass (G3 ≥ 10) vs Fail (G3 &lt; 10)</p>
              <p>Early Mode excludes G1, G2, G3.</p>
              <p>Mid-Term Mode excludes G2, G3.</p>
            </>
          ) : (
            <p className="leading-relaxed">
              Get a quick estimate of your academic standing and practical study insights.
            </p>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex flex-1 flex-col min-w-0">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-2 border-b border-slate-200 bg-white px-3 sm:px-6">
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <button
              type="button"
              className="shrink-0 rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="text-base sm:text-lg font-semibold text-slate-900 truncate">
              {currentTitle}
            </h1>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {isAuthenticated ? (
              <div className="inline-flex items-center gap-2">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${
                    isAdmin
                      ? "border-blue-200 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-slate-100 text-slate-800"
                  }`}
                >
                  {isAdmin ? <Shield className="h-3.5 w-3.5 shrink-0" /> : <User className="h-3.5 w-3.5 shrink-0" />}
                  <span className="max-w-[88px] sm:max-w-[120px] truncate">{user?.display_name}</span>
                  <span className="hidden sm:inline uppercase text-[10px] opacity-75">({user?.role})</span>
                </span>
                <button
                  type="button"
                  onClick={logout}
                  aria-label="Sign Out"
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Sign Out</span>
                </button>
              </div>
            ) : (
              <div className="inline-flex items-center gap-2">
                <span className="hidden sm:inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                  Guest
                </span>
                <Link
                  to="/login"
                  className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Sign In</span>
                </Link>
                <Link
                  to="/register"
                  className="hidden sm:inline-flex items-center rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Register
                </Link>
              </div>
            )}
            {isAdmin && health?.database && (
              <div
                title={health.database.message}
                className={`hidden md:inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                  health.database.connected
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                    : "border-amber-200 bg-amber-50 text-amber-800"
                }`}
              >
                <Database className="h-3.5 w-3.5" />
                <span>
                  {health.database.connected
                    ? `MongoDB: ${health.database.database}`
                    : health.database.configured
                    ? "MongoDB Offline"
                    : "MongoDB Unconfigured"}
                </span>
              </div>
            )}
            {isAdmin ? (
              health ? (
                <div className="hidden sm:inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-700">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>{health.dataset}</span>
                  <span>({health.rows} rows)</span>
                </div>
              ) : healthError ? (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-700">
                  Backend Offline
                </div>
              ) : (
                <div className="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 px-3 py-1 text-xs font-medium text-slate-500">
                  Connecting...
                </div>
              )
            ) : healthError ? (
              <div className="inline-flex items-center gap-1.5 rounded-full border border-red-200 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">
                Service Offline
              </div>
            ) : null}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
