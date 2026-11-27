import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, configureApiAuth } from "../services/api";

const AuthContext = createContext(null);
const SESSION_HINT_KEY = "ss_has_session";

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [accessToken, setAccessToken] = useState(null);
  const [authReady, setAuthReady] = useState(false);

  const tokenRef = useRef(null);
  const refreshInFlightRef = useRef(null);

  const applySession = useCallback((sessionData) => {
    const nextToken = sessionData?.access_token || null;
    const nextUser = sessionData?.user || null;
    tokenRef.current = nextToken;
    setAccessToken(nextToken);
    setUser(nextUser);
    if (nextToken && nextUser) {
      sessionStorage.setItem(SESSION_HINT_KEY, "1");
    } else {
      sessionStorage.removeItem(SESSION_HINT_KEY);
    }
    window.dispatchEvent(new Event("db-status-changed"));
  }, []);

  const clearSession = useCallback(() => {
    tokenRef.current = null;
    setAccessToken(null);
    setUser(null);
    sessionStorage.removeItem(SESSION_HINT_KEY);
    window.dispatchEvent(new Event("db-status-changed"));
  }, []);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }
    refreshInFlightRef.current = (async () => {
      try {
        const res = await api.refreshSession();
        applySession(res);
        return res.access_token || null;
      } catch {
        clearSession();
        return null;
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    return refreshInFlightRef.current;
  }, [applySession, clearSession]);

  useEffect(() => {
    configureApiAuth({
      getAccessToken: () => tokenRef.current,
      onUnauthorizedRefresh: refresh,
    });
  }, [refresh]);

  useEffect(() => {
    let active = true;
    const bootstrap = async () => {
      // Only attempt silent refresh on page load if a session was previously started in this tab/session
      if (sessionStorage.getItem(SESSION_HINT_KEY) === "1") {
        await refresh();
      }
      if (active) {
        setAuthReady(true);
      }
    };
    bootstrap();
    return () => {
      active = false;
    };
  }, [refresh]);

  const login = useCallback(
    async ({ email, password }) => {
      const res = await api.login({ email, password });
      applySession(res);
      return res.user;
    },
    [applySession]
  );

  const register = useCallback(
    async ({ email, display_name, password }) => {
      const res = await api.register({ email, display_name, password });
      applySession(res);
      return res.user;
    },
    [applySession]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch {
      // Clear client state even if network failed
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const role = user?.role || "guest";
  const value = {
    user,
    accessToken,
    authReady,
    role,
    isAuthenticated: Boolean(user && accessToken),
    isAdmin: role === "admin",
    isUser: role === "user",
    isGuest: role === "guest",
    login,
    register,
    logout,
    refresh,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider.");
  }
  return ctx;
}
