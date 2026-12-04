import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const removeToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const addToast = useCallback(
    ({ title, message, type = "info", duration = 4500 }) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, title, message, type }]);
      if (duration > 0) {
        setTimeout(() => removeToast(id), duration);
      }
    },
    [removeToast]
  );

  return (
    <ToastContext.Provider value={{ addToast }}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-50 flex w-full max-w-sm flex-col gap-2.5 px-4 sm:px-0 pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const styles =
            t.type === "error"
              ? "border-rose-500/40 bg-slate-900/95 text-rose-100"
              : t.type === "success"
                ? "border-emerald-500/40 bg-slate-900/95 text-emerald-100"
                : "border-cyan-500/35 bg-slate-900/95 text-slate-100";
          const Icon =
            t.type === "error"
              ? AlertCircle
              : t.type === "success"
                ? CheckCircle2
                : Info;
          const iconColor =
            t.type === "error"
              ? "text-rose-400"
              : t.type === "success"
                ? "text-emerald-400"
                : "text-cyan-400";

          return (
            <div
              key={t.id}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border p-3.5 shadow-xl backdrop-blur-md transition-all ${styles}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1 text-sm">
                {t.title && <p className="font-semibold leading-snug">{t.title}</p>}
                {t.message && <p className="mt-0.5 text-xs text-slate-300 leading-relaxed">{t.message}</p>}
              </div>
              <button
                type="button"
                onClick={() => removeToast(t.id)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    throw new Error("useToast must be used within ToastProvider");
  }
  return ctx;
}
