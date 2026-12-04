import React, { useState } from "react";
import { Loader2, MessageSquareText, Send, Sparkles, X } from "lucide-react";
import { askPastMeetings, extractApiError } from "../services/api";

export function AskMeetingsModal({ open, onClose }) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  if (!open) return null;

  const handleAsk = async (e) => {
    e.preventDefault();
    if (!question.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await askPastMeetings(question.trim());
      setResult(res);
    } catch (err) {
      setError(extractApiError(err, "Unable to query past meetings.").message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-2xl rounded-2xl border border-slate-800 bg-slate-900 p-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-cyan-500/15 text-cyan-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">Ask Past Meetings</h2>
              <p className="text-xs text-slate-400">
                Powered by Gemini 4 Hydrogen across saved transcripts & summaries
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleAsk} className="mt-4 flex gap-2">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder='e.g. "What did we decide about pricing?"'
            className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !question.trim()}
            className="inline-flex items-center gap-2 rounded-xl bg-cyan-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            Ask
          </button>
        </form>

        <div className="mt-3 flex flex-wrap gap-2">
          {[
            "What decisions were finalized in our recent meetings?",
            "List all pending action items and owners",
            "What did we agree on regarding deadlines?",
          ].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setQuestion(sample)}
              className="rounded-lg border border-slate-800 bg-slate-950/60 px-2.5 py-1 text-xs text-slate-300 hover:border-slate-700 hover:text-white"
            >
              {sample}
            </button>
          ))}
        </div>

        {error && (
          <div className="mt-4 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 text-sm text-rose-200">
            {error}
          </div>
        )}

        {result && (
          <div className="mt-4 space-y-4 rounded-xl border border-slate-800 bg-slate-950/70 p-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-cyan-400">
                <MessageSquareText className="h-3.5 w-3.5" />
                Answer
              </div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-200">{result.answer}</p>
            </div>

            {result.citations && result.citations.length > 0 && (
              <div className="border-t border-slate-800 pt-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Meeting Citations
                </p>
                <div className="mt-2 space-y-2">
                  {result.citations.map((c, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg border border-slate-800/80 bg-slate-900/70 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between text-slate-300 font-medium">
                        <span>{c.meetingTitle}</span>
                        {c.timestamp && (
                          <span className="font-mono text-cyan-400">{c.timestamp}</span>
                        )}
                      </div>
                      <p className="mt-1 text-slate-400 italic">&ldquo;{c.quote}&rdquo;</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
