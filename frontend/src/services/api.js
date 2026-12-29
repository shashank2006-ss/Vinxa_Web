import axios from "axios";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "";

export const apiClient = axios.create({
  baseURL: `${API_BASE}/api`,
  timeout: 60000,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

export function extractApiError(err, fallback = "Request failed") {
  if (err?.response?.data) {
    return {
      message: err.response.data.error || fallback,
      code: err.response.data.code || "API_ERROR",
      status: err.response.status,
    };
  }
  return {
    message: err?.message || fallback,
    code: "NETWORK_ERROR",
    status: 0,
  };
}

export async function fetchHealth() {
  const { data } = await apiClient.get("/health");
  return data;
}

export async function listMeetings(search = "") {
  const { data } = await apiClient.get("/meetings", {
    params: search ? { search } : undefined,
  });
  return data;
}

export async function createMeeting(payload) {
  const { data } = await apiClient.post("/meetings", payload);
  return data.meeting;
}

export async function getMeeting(id) {
  const { data } = await apiClient.get(`/meetings/${id}`);
  return data.meeting;
}

export async function updateMeeting(id, payload) {
  const { data } = await apiClient.patch(`/meetings/${id}`, payload);
  return data.meeting;
}

export async function deleteMeeting(id) {
  const { data } = await apiClient.delete(`/meetings/${id}`);
  return data;
}

export async function startRecordingApi(id, payload = {}) {
  const { data } = await apiClient.post(`/meetings/${id}/start`, payload);
  return data.meeting;
}

export async function stopRecordingApi(id, payload = {}) {
  const { data } = await apiClient.post(`/meetings/${id}/stop`, payload);
  return data.meeting;
}

export async function getTranscript(id) {
  const { data } = await apiClient.get(`/meetings/${id}/transcript`);
  return data;
}

export async function toggleHighlight(meetingId, segmentId) {
  const { data } = await apiClient.patch(`/meetings/${meetingId}/transcript/${segmentId}/highlight`);
  return data;
}

export async function renameSpeaker(meetingId, speakerId, displayName) {
  const { data } = await apiClient.patch(`/meetings/${meetingId}/speakers/${speakerId}`, {
    displayName,
  });
  return data.speaker;
}

export async function createSpeaker(meetingId, payload) {
  const { data } = await apiClient.post(`/meetings/${meetingId}/speakers`, payload);
  return data.speaker;
}

export async function mergeSpeakers(meetingId, sourceSpeakerId, targetSpeakerId) {
  const { data } = await apiClient.post(`/meetings/${meetingId}/speakers/merge`, {
    sourceSpeakerId,
    targetSpeakerId,
  });
  return data;
}

export async function reassignSegmentSpeaker(meetingId, segmentId, targetSpeakerId) {
  const { data } = await apiClient.patch(
    `/meetings/${meetingId}/transcript/${segmentId}/speaker`,
    { targetSpeakerId }
  );
  return data.segment;
}

export async function getPlatformCapabilities() {
  const { data } = await apiClient.get("/platforms/capabilities");
  return data.platforms;
}

export async function ingestPlatformEvent(meetingId, platform, payload) {
  const { data } = await apiClient.post(`/meetings/${meetingId}/platforms/${platform}/ingest`, payload);
  return data;
}

export async function summarizeMeeting(id) {
  const { data } = await apiClient.post(`/meetings/${id}/summarize`);
  return data.summary;
}

export async function getSummary(id) {
  const { data } = await apiClient.get(`/meetings/${id}/summary`);
  return data.summary;
}

export async function updateActionItem(meetingId, actionId, status) {
  const { data } = await apiClient.patch(`/meetings/${meetingId}/action-items/${actionId}`, {
    status,
  });
  return data.actionItem;
}

export async function createShareLink(meetingId, expiresInHours) {
  const { data } = await apiClient.post(`/meetings/${meetingId}/share`, {
    ...(expiresInHours ? { expiresInHours } : {}),
  });
  return data;
}

export async function revokeShareLink(meetingId) {
  const { data } = await apiClient.delete(`/meetings/${meetingId}/share`);
  return data;
}

export async function getSharedMeeting(token) {
  const { data } = await apiClient.get(`/shared/${encodeURIComponent(token)}`);
  return data.meeting;
}

export async function askPastMeetings(question) {
  const { data } = await apiClient.post("/meetings/ask", { question });
  return data;
}


export async function getCurrentUser() {
  const { data } = await apiClient.get("/auth/me");
  return data.user;
}

export async function authenticate(email, password, register = false) {
  const { data } = await apiClient.post(register ? "/auth/register" : "/auth/login", { email, password });
  return data.user;
}

export async function logout() {
  await apiClient.post("/auth/logout");
}
