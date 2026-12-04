import React from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { ToastProvider } from "./context/ToastContext";
import { AppLayout } from "./layouts/AppLayout";
import { LandingPage } from "./pages/LandingPage";
import { DashboardPage } from "./pages/DashboardPage";
import { RecordingPage } from "./pages/RecordingPage";
import { LiveTranscriptPage } from "./pages/LiveTranscriptPage";
import { MeetingNotesPage } from "./pages/MeetingNotesPage";
import { SharedNotesPage } from "./pages/SharedNotesPage";

export default function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/dashboard" element={<DashboardPage />} />
            <Route path="/meetings/:id/record" element={<RecordingPage />} />
            <Route path="/meetings/:id/transcript" element={<LiveTranscriptPage />} />
            <Route path="/meetings/:id/notes" element={<MeetingNotesPage />} />
          </Route>
          <Route path="/shared/:token" element={<SharedNotesPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}
