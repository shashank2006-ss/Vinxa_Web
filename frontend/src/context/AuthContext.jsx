import React, { createContext, useContext, useEffect, useState } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";
import { apiClient, authenticate, getCurrentUser, logout } from "../services/api";

const AuthContext = createContext(null);
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const refresh = async () => {
    setLoading(true);
    setError(null);
    try {
      setUser(await getCurrentUser());
    } catch (err) {
      setUser(null);
      if (err?.response?.status !== 401) setError("Could not connect to Vinxa. Try again.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    refresh();
    const interceptor = apiClient.interceptors.response.use((response) => response, (err) => {
      if (err.response?.status === 401 && !err.config?.url?.startsWith("/auth/")) setUser(null);
      return Promise.reject(err);
    });
    return () => apiClient.interceptors.response.eject(interceptor);
  }, []);
  const signIn = async (email, password, register) => {
    const next = await authenticate(email, password, register);
    setUser(next);
    setError(null);
  };
  const signOut = async () => {
    await logout();
    setUser(null);
  };
  return <AuthContext.Provider value={{ user, loading, error, refresh, signIn, signOut }}>{children}</AuthContext.Provider>;
}

export function useAuth() { return useContext(AuthContext); }

export function RequireAuth() {
  const { user, loading, error, refresh } = useAuth();
  const location = useLocation();
  if (loading) return <p className="p-8 text-center text-slate-300">Checking your session…</p>;
  if (error) return <div className="p-8 text-center text-slate-300">{error} <button onClick={refresh} className="text-cyan-400 underline">Retry</button></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}
