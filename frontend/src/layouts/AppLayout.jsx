import React, { useEffect, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { LayoutDashboard, Sparkles, Activity } from "lucide-react";
import { VinxaLogo } from "../components/VinxaLogo";
import { AskMeetingsModal } from "../components/AskMeetingsModal";
import { useAuth } from "../context/AuthContext";
import { fetchHealth } from "../services/api";

export function AppLayout() {
  const location = useLocation();
  const { user, signOut } = useAuth();
  const [signOutError, setSignOutError] = useState(null);
  const [health, setHealth] = useState(null);
  const [askOpen, setAskOpen] = useState(false);

  useEffect(() => {
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null));
  }, [location.pathname]);

  const sttReady = health?.capabilities?.stt?.ready;
  const aiReady = health?.capabilities?.ai?.ready;

  return (
    <div className="min-h-screen bg-[#070d18] text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#070d18]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link to="/" className="focus:outline-none">
            <VinxaLogo />
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <div
              className="hidden md:flex items-center gap-2 rounded-full border border-slate-800 bg-slate-900/70 px-3 py-1 text-xs"
              title="Backend service readiness"
            >
              <Activity
                className={`h-3.5 w-3.5 ${
                  health?.status === "ok" ? "text-emerald-400" : "text-amber-400"
                }`}
              />
              <span className="text-slate-300">
                DB: {health?.database?.connected ? "Ready" : "Offline"}
              </span>
              <span className="text-slate-600">|</span>
              <span className={sttReady ? "text-emerald-400" : "text-amber-400"}>
                STT: {sttReady ? "Live" : "Needs Key"}
              </span>
              <span className="text-slate-600">|</span>
              <span className={aiReady ? "text-emerald-400" : "text-amber-400"}>
                Gemini: {aiReady ? "Ready" : "Needs Key"}
              </span>
            </div>

            {user && <button
              type="button"
              onClick={() => setAskOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200 hover:border-cyan-500/50 hover:text-white transition-colors"
            >
              <Sparkles className="h-3.5 w-3.5 text-cyan-400" />
              <span className="hidden sm:inline">Ask Past Meetings</span>
            </button>}

            <Link
              to="/dashboard"
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                location.pathname.startsWith("/dashboard")
                  ? "bg-cyan-500 text-slate-950"
                  : "bg-cyan-600 text-white hover:bg-cyan-500"
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              Dashboard
            </Link>
            {user ? <button type="button" onClick={async () => {
              try { await signOut(); setAskOpen(false); setSignOutError(null); }
              catch { setSignOutError("Could not sign out. Please retry."); }
            }} className="text-xs text-slate-300 hover:text-white">Sign out</button> :
              <Link to="/login" className="text-xs text-cyan-400">Sign in</Link>}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {signOutError && <p role="alert" className="text-center text-rose-400">{signOutError}</p>}
        <Outlet context={{ health }} />
      </main>

      {user && <AskMeetingsModal open={askOpen} onClose={() => setAskOpen(false)} />}
    </div>
  );
}
