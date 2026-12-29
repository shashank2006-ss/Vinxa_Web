import React, { useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { extractApiError } from "../services/api";

export function LoginPage() {
  const { user, signIn, loading } = useAuth();
  const location = useLocation();
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const candidate = location.state?.from;
  const destination = typeof candidate === "string" && /^\/(dashboard|meetings\/)/.test(candidate) ? candidate : "/dashboard";
  if (user) return <Navigate to={destination} replace />;
  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try { await signIn(email, password, register); }
    catch (err) { setError(extractApiError(err, "Unable to sign in.").message); }
    finally { setBusy(false); }
  };
  return <section className="mx-auto max-w-md px-5 py-16">
    <div className="rounded-2xl border border-slate-700/70 bg-slate-900/80 p-7 shadow-xl">
      <h1 className="mb-2 text-2xl font-bold text-white">{register ? "Create your Vinxa account" : "Welcome back"}</h1>
      <p className="mb-6 text-sm text-slate-400">Your meetings and transcripts stay private unless you share them.</p>
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-sm font-medium">Email
          <input type="email" required autoComplete="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3" />
        </label>
        <label className="block text-sm font-medium">Password
          <input type="password" required minLength={register ? 12 : 1} maxLength={128} autoComplete={register ? "new-password" : "current-password"} value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-3" />
        </label>
        {register && <p className="text-xs text-slate-400">Use at least 12 characters.</p>}
        {error && <p role="alert" className="text-sm text-rose-400">{error}</p>}
        <button disabled={busy || loading} className="w-full rounded-xl bg-cyan-500 p-3 font-semibold text-slate-950 disabled:opacity-50">
          {busy ? "Please wait…" : register ? "Create account" : "Sign in"}
        </button>
      </form>
      <button type="button" disabled={busy} onClick={() => { setRegister(!register); setError(""); setPassword(""); }} className="mt-5 text-sm text-cyan-400 hover:underline">
        {register ? "Already registered? Sign in" : "New to Vinxa? Create an account"}
      </button>
    </div>
  </section>;
}
