import { query, transaction } from "./db.js";
import { newUuid } from "../utils/tokens.js";
import { NotFoundError, ValidationError } from "../utils/errors.js";

const SPEAKER_PALETTE = [
  "#06b6d4", // Cyan
  "#6366f1", // Indigo
  "#10b981", // Emerald
  "#f59e0b", // Amber
  "#ec4899", // Pink
  "#8b5cf6", // Violet
  "#14b8a6", // Teal
  "#f97316", // Orange
];

const UNKNOWN_COLOR = "#94a3b8";

function pickSpeakerColor(speakerLabel) {
  if (/unknown/i.test(String(speakerLabel))) {
    return UNKNOWN_COLOR;
  }
  const numMatch = String(speakerLabel).match(/(\d+)/);
  if (numMatch) {
    const idx = Math.max(0, parseInt(numMatch[1], 10) - 1);
    return SPEAKER_PALETTE[idx % SPEAKER_PALETTE.length];
  }
  let hash = 0;
  for (let i = 0; i < speakerLabel.length; i++) {
    hash = (hash * 31 + speakerLabel.charCodeAt(i)) >>> 0;
  }
  return SPEAKER_PALETTE[hash % SPEAKER_PALETTE.length];
}

function mapSpeakerRow(s) {
  return {
    id: s.id,
    speakerLabel: s.speaker_label,
    displayName: s.display_name,
    colorHex: s.color_hex,
    identificationMethod: s.identification_method || "diarization",
    platformParticipantId: s.platform_participant_id || null,
    platformSource: s.platform_source || null,
    isVerified: Boolean(s.is_verified),
    createdAt: s.created_at,
  };
}

function mapTranscriptRow(t) {
  const startTime = Number(t.start_time);
  const endTime = Number(t.end_time);
  const confidence = t.confidence !== null && t.confidence !== undefined ? Number(t.confidence) : null;
  const identificationMethod = t.identification_method || t.speaker_identification_method || "diarization";

  return {
    id: t.id,
    transcript_id: t.id,
    meetingId: t.meeting_id,
    meeting_id: t.meeting_id,
    speakerId: t.speaker_id,
    speaker_id: t.speaker_id,
    speakerLabel: t.speaker_label,
    speakerName: t.display_name,
    speaker_name: t.display_name,
    colorHex: t.color_hex,
    text: t.text,
    transcript_text: t.text,
    startTime,
    start_time: startTime,
    endTime,
    end_time: endTime,
    identificationMethod,
    identification_method: identificationMethod,
    isFinal: Boolean(t.is_final),
    isHighlighted: Boolean(t.is_highlighted),
    confidence,
    createdAt: t.created_at,
  };
}

function parseJsonArray(val) {
  if (Array.isArray(val)) return val;
  if (typeof val === "string") {
    try {
      const parsed = JSON.parse(val);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function mapMeetingRow(row) {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    startedAt: row.started_at,
    endedAt: row.ended_at,
    duration: Number(row.duration || 0),
    recordingStatus: row.recording_status,
    audioSource: row.audio_source,
    language: row.language,
    ownerId: row.owner_id,
  };
}

export async function createMeeting({
  title,
  audioSource = "microphone",
  language = "en-US",
  ownerId = "default-owner",
}) {
  const id = newUuid();
  const res = await query(
    `INSERT INTO meetings (id, title, audio_source, language, owner_id, recording_status)
     VALUES ($1, $2, $3, $4, $5, 'idle')
     RETURNING *`,
    [id, title, audioSource, language, ownerId]
  );
  return mapMeetingRow(res.rows[0]);
}

export async function listMeetings({ ownerId, search = "", limit = 50, offset = 0 }) {
  const hasSearch = Boolean(search && search.trim().length > 0);
  const searchPattern = `%${search.trim()}%`;

  const meetingsRes = await query(
    `SELECT
       m.*,
       (SELECT COUNT(*)::int FROM transcripts t WHERE t.meeting_id = m.id AND t.is_final = TRUE) AS transcript_count,
       (SELECT COUNT(*)::int FROM action_items a WHERE a.meeting_id = m.id) AS action_item_count,
       (SELECT EXISTS(SELECT 1 FROM summaries s WHERE s.meeting_id = m.id)) AS has_summary,
       (SELECT EXISTS(
         SELECT 1 FROM share_links sl
         WHERE sl.meeting_id = m.id AND sl.is_active = TRUE
           AND (sl.expires_at IS NULL OR sl.expires_at > NOW())
       )) AS has_active_share
     FROM meetings m
     WHERE m.owner_id = $1
     ${
       hasSearch
         ? `AND (m.title ILIKE $2
            OR EXISTS (SELECT 1 FROM transcripts t WHERE t.meeting_id = m.id AND t.text ILIKE $2)
            OR EXISTS (SELECT 1 FROM summaries s WHERE s.meeting_id = m.id AND s.summary ILIKE $2))`
         : ""
     }
     ORDER BY m.created_at DESC
     LIMIT $${hasSearch ? 3 : 2} OFFSET $${hasSearch ? 4 : 3}`,
    hasSearch ? [ownerId, searchPattern, limit, offset] : [ownerId, limit, offset]
  );

  const statsRes = await query(
    `SELECT COUNT(*)::int AS total_meetings,
       COALESCE(SUM(duration), 0)::int AS total_duration_seconds
     FROM meetings WHERE owner_id = $1`, [ownerId]
  );

  const stats = statsRes.rows[0] || { total_meetings: 0, total_duration_seconds: 0 };

  return {
    meetings: meetingsRes.rows.map((r) => ({
      ...mapMeetingRow(r),
      transcriptCount: Number(r.transcript_count || 0),
      actionItemCount: Number(r.action_item_count || 0),
      hasSummary: Boolean(r.has_summary),
      hasActiveShare: Boolean(r.has_active_share),
    })),
    stats: {
      totalMeetings: Number(stats.total_meetings || 0),
      totalDurationSeconds: Number(stats.total_duration_seconds || 0),
    },
  };
}

export async function getMeetingRow(id) {
  const res = await query("SELECT * FROM meetings WHERE id = $1", [id]);
  if (res.rows.length === 0) {
    throw new NotFoundError(`Meeting "${id}" not found.`, "MEETING_NOT_FOUND");
  }
  return mapMeetingRow(res.rows[0]);
}

export async function getMeetingById(id) {
  const meeting = await getMeetingRow(id);

  const [speakersRes, transcriptsRes, summaryRes, actionItemsRes, shareRes] = await Promise.all([
    query(
      `SELECT id, speaker_label, display_name, color_hex, identification_method,
              platform_participant_id, platform_source, is_verified, created_at
       FROM speakers WHERE meeting_id = $1 ORDER BY created_at ASC`,
      [id]
    ),
    query(
      `SELECT t.id, t.meeting_id, t.speaker_id, s.speaker_label, s.display_name, s.color_hex,
              s.identification_method AS speaker_identification_method,
              t.text, t.start_time, t.end_time, t.is_final, t.is_highlighted, t.confidence,
              t.identification_method, t.created_at
       FROM transcripts t
       JOIN speakers s ON s.id = t.speaker_id
       WHERE t.meeting_id = $1 AND t.is_final = TRUE
       ORDER BY t.start_time ASC, t.created_at ASC`,
      [id]
    ),
    query("SELECT * FROM summaries WHERE meeting_id = $1", [id]),
    query(
      "SELECT id, task, assignee, deadline, status, created_at FROM action_items WHERE meeting_id = $1 ORDER BY created_at ASC",
      [id]
    ),
    query(
      `SELECT id, is_active, created_at, expires_at
       FROM share_links
       WHERE meeting_id = $1 AND is_active = TRUE
         AND (expires_at IS NULL OR expires_at > NOW())
       ORDER BY created_at DESC LIMIT 1`,
      [id]
    ),
  ]);

  const summaryRow = summaryRes.rows[0] || null;
  const activeShare = shareRes.rows[0] || null;

  return {
    ...meeting,
    speakers: speakersRes.rows.map(mapSpeakerRow),
    transcripts: transcriptsRes.rows.map(mapTranscriptRow),
    summary: summaryRow
      ? {
          id: summaryRow.id,
          summary: summaryRow.summary,
          keyPoints: parseJsonArray(summaryRow.key_points),
          decisions: parseJsonArray(summaryRow.decisions),
          provider: summaryRow.provider,
          model: summaryRow.model,
          createdAt: summaryRow.created_at,
        }
      : null,
    actionItems: actionItemsRes.rows.map((a) => ({
      id: a.id,
      task: a.task,
      assignee: a.assignee,
      deadline: a.deadline,
      status: a.status,
      createdAt: a.created_at,
    })),
    shareStatus: activeShare
      ? {
          isActive: Boolean(activeShare.is_active),
          createdAt: activeShare.created_at,
          expiresAt: activeShare.expires_at,
        }
      : { isActive: false },
  };
}

export async function updateMeeting(id, updates) {
  await getMeetingRow(id);
  const fields = [];
  const params = [];
  let idx = 1;

  if (updates.title !== undefined) {
    fields.push(`title = $${idx++}`);
    params.push(updates.title);
  }
  if (updates.audioSource !== undefined) {
    fields.push(`audio_source = $${idx++}`);
    params.push(updates.audioSource);
  }
  if (updates.language !== undefined) {
    fields.push(`language = $${idx++}`);
    params.push(updates.language);
  }
  if (updates.recordingStatus !== undefined) {
    fields.push(`recording_status = $${idx++}`);
    params.push(updates.recordingStatus);
  }
  if (updates.duration !== undefined) {
    fields.push(`duration = $${idx++}`);
    params.push(Math.max(0, Math.round(updates.duration)));
  }

  if (fields.length === 0) {
    return getMeetingRow(id);
  }

  params.push(id);
  const res = await query(
    `UPDATE meetings SET ${fields.join(", ")} WHERE id = $${idx} RETURNING *`,
    params
  );
  return mapMeetingRow(res.rows[0]);
}

export async function deleteMeeting(id) {
  const res = await query("DELETE FROM meetings WHERE id = $1 RETURNING id", [id]);
  if (res.rows.length === 0) {
    throw new NotFoundError(`Meeting "${id}" not found.`, "MEETING_NOT_FOUND");
  }
  return { deleted: true, id };
}

export async function startMeetingRecording(id, { audioSource, language } = {}) {
  await getMeetingRow(id);
  const res = await query(
    `UPDATE meetings
     SET recording_status = 'recording',
         started_at = COALESCE(started_at, NOW()),
         audio_source = COALESCE($2, audio_source),
         language = COALESCE($3, language)
     WHERE id = $1
     RETURNING *`,
    [id, audioSource ?? null, language ?? null]
  );
  return mapMeetingRow(res.rows[0]);
}

export async function pauseMeetingRecording(id) {
  await getMeetingRow(id);
  const res = await query(
    `UPDATE meetings SET recording_status = 'paused' WHERE id = $1 RETURNING *`,
    [id]
  );
  return mapMeetingRow(res.rows[0]);
}

export async function resumeMeetingRecording(id) {
  await getMeetingRow(id);
  const res = await query(
    `UPDATE meetings SET recording_status = 'recording' WHERE id = $1 RETURNING *`,
    [id]
  );
  return mapMeetingRow(res.rows[0]);
}

export async function stopMeetingRecording(id, { duration } = {}) {
  const existing = await getMeetingRow(id);
  let computedDuration = duration;
  if (computedDuration === undefined || computedDuration === null) {
    if (existing.startedAt) {
      computedDuration = Math.max(
        0,
        Math.round((Date.now() - new Date(existing.startedAt).getTime()) / 1000)
      );
    } else {
      computedDuration = existing.duration || 0;
    }
  }

  const res = await query(
    `UPDATE meetings
     SET recording_status = 'stopped',
         ended_at = NOW(),
         duration = GREATEST(duration, $2)
     WHERE id = $1
     RETURNING *`,
    [id, Math.max(0, Math.round(computedDuration))]
  );
  return mapMeetingRow(res.rows[0]);
}

export async function ensureSpeaker(meetingId, speakerLabel, options = {}) {
  const opts =
    typeof options === "string" ? { displayName: options } : options || {};
  const label = speakerLabel || "Speaker uncertain";
  const isUnknown = /^(unknown|speaker uncertain)/i.test(label);
  const defaultMethod = isUnknown ? "unknown" : opts.identificationMethod || "diarization";

  if (opts.platformParticipantId) {
    const byPlatform = await query(
      `SELECT id, speaker_label, display_name, color_hex, identification_method,
              platform_participant_id, platform_source, is_verified, created_at
       FROM speakers
       WHERE meeting_id = $1 AND platform_participant_id = $2`,
      [meetingId, String(opts.platformParticipantId)]
    );
    if (byPlatform.rows.length > 0) {
      const existing = byPlatform.rows[0];
      if (opts.displayName && existing.display_name !== opts.displayName) {
        const updated = await query(
          `UPDATE speakers SET display_name = $3 WHERE id = $1 AND meeting_id = $2
           RETURNING id, speaker_label, display_name, color_hex, identification_method,
                     platform_participant_id, platform_source, is_verified, created_at`,
          [existing.id, meetingId, opts.displayName]
        );
        return mapSpeakerRow(updated.rows[0]);
      }
      return mapSpeakerRow(existing);
    }
  }

  const existing = await query(
    `SELECT id, speaker_label, display_name, color_hex, identification_method,
            platform_participant_id, platform_source, is_verified, created_at
     FROM speakers WHERE meeting_id = $1 AND speaker_label = $2`,
    [meetingId, label]
  );
  if (existing.rows.length > 0) {
    return mapSpeakerRow(existing.rows[0]);
  }

  const id = newUuid();
  const colorHex = pickSpeakerColor(label);
  const name = opts.displayName || label;
  const inserted = await query(
    `INSERT INTO speakers (
       id, meeting_id, speaker_label, display_name, color_hex,
       identification_method, platform_participant_id, platform_source, is_verified
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (meeting_id, speaker_label) DO UPDATE SET speaker_label = EXCLUDED.speaker_label
     RETURNING id, speaker_label, display_name, color_hex, identification_method,
               platform_participant_id, platform_source, is_verified, created_at`,
    [
      id,
      meetingId,
      label,
      name,
      colorHex,
      defaultMethod,
      opts.platformParticipantId ? String(opts.platformParticipantId) : null,
      opts.platformSource || null,
      Boolean(opts.isVerified),
    ]
  );
  return mapSpeakerRow(inserted.rows[0]);
}

export async function createParticipantSpeaker(
  meetingId,
  {
    displayName,
    speakerLabel = null,
    identificationMethod = "manual_mapping",
    platformParticipantId = null,
    platformSource = null,
    isVerified = false,
  }
) {
  await getMeetingRow(meetingId);
  const countRes = await query("SELECT COUNT(*)::int AS cnt FROM speakers WHERE meeting_id = $1", [
    meetingId,
  ]);
  const nextIndex = Number(countRes.rows[0]?.cnt || 0) + 1;
  const label = speakerLabel || `Participant ${nextIndex}`;
  return ensureSpeaker(meetingId, label, {
    displayName,
    identificationMethod,
    platformParticipantId,
    platformSource,
    isVerified,
  });
}

export async function renameSpeaker(meetingId, speakerId, displayName) {
  return transaction(async (tx) => {
    const existingRes = await tx.query(
      `SELECT id, is_verified, identification_method FROM speakers WHERE id = $1 AND meeting_id = $2`,
      [speakerId, meetingId]
    );
    if (existingRes.rows.length === 0) {
      throw new NotFoundError("Speaker not found in this meeting.", "SPEAKER_NOT_FOUND");
    }
    const current = existingRes.rows[0];
    const nextMethod = current.is_verified ? "platform_identity" : "manual_mapping";

    const res = await tx.query(
      `UPDATE speakers
       SET display_name = $3,
           identification_method = $4
       WHERE id = $1 AND meeting_id = $2
       RETURNING id, speaker_label, display_name, color_hex, identification_method,
                 platform_participant_id, platform_source, is_verified, created_at`,
      [speakerId, meetingId, displayName, nextMethod]
    );

    if (!current.is_verified) {
      await tx.query(
        `UPDATE transcripts
         SET identification_method = 'manual_mapping'
         WHERE meeting_id = $1 AND speaker_id = $2 AND identification_method != 'platform_identity'`,
        [meetingId, speakerId]
      );
    }

    return mapSpeakerRow(res.rows[0]);
  });
}

export async function mergeSpeakers(meetingId, sourceSpeakerId, targetSpeakerId) {
  if (sourceSpeakerId === targetSpeakerId) {
    throw new ValidationError("Source and target speakers must be different.");
  }
  await getMeetingRow(meetingId);

  return transaction(async (tx) => {
    const [srcRes, tgtRes] = await Promise.all([
      tx.query("SELECT * FROM speakers WHERE id = $1 AND meeting_id = $2", [
        sourceSpeakerId,
        meetingId,
      ]),
      tx.query("SELECT * FROM speakers WHERE id = $1 AND meeting_id = $2", [
        targetSpeakerId,
        meetingId,
      ]),
    ]);

    if (srcRes.rows.length === 0 || tgtRes.rows.length === 0) {
      throw new NotFoundError("One or both speakers were not found in this meeting.", "SPEAKER_NOT_FOUND");
    }

    const target = tgtRes.rows[0];
    const nextMethod =
      target.identification_method === "unknown"
        ? "unknown"
        : target.is_verified
          ? "platform_identity"
          : "manual_mapping";

    const moved = await tx.query(
      `UPDATE transcripts
       SET speaker_id = $3,
           identification_method = $4
       WHERE meeting_id = $1 AND speaker_id = $2
       RETURNING id`,
      [meetingId, sourceSpeakerId, targetSpeakerId, nextMethod]
    );

    await tx.query("DELETE FROM speakers WHERE id = $1 AND meeting_id = $2", [
      sourceSpeakerId,
      meetingId,
    ]);

    return {
      mergedInto: mapSpeakerRow(target),
      removedSpeakerId: sourceSpeakerId,
      movedSegmentsCount: moved.rows.length,
    };
  });
}

export async function reassignTranscriptSpeaker(meetingId, transcriptId, targetSpeakerId) {
  await getMeetingRow(meetingId);

  return transaction(async (tx) => {
    const spRes = await tx.query(
      `SELECT id, speaker_label, display_name, color_hex, identification_method,
              platform_participant_id, platform_source, is_verified, created_at
       FROM speakers WHERE id = $1 AND meeting_id = $2`,
      [targetSpeakerId, meetingId]
    );
    if (spRes.rows.length === 0) {
      throw new NotFoundError("Target speaker not found in this meeting.", "SPEAKER_NOT_FOUND");
    }
    const target = spRes.rows[0];
    const nextMethod =
      target.identification_method === "unknown"
        ? "unknown"
        : target.is_verified
          ? "platform_identity"
          : "manual_mapping";

    const updRes = await tx.query(
      `UPDATE transcripts
       SET speaker_id = $3, identification_method = $4
       WHERE id = $1 AND meeting_id = $2
       RETURNING *`,
      [transcriptId, meetingId, targetSpeakerId, nextMethod]
    );
    if (updRes.rows.length === 0) {
      throw new NotFoundError("Transcript segment not found.", "TRANSCRIPT_NOT_FOUND");
    }

    return mapTranscriptRow({
      ...updRes.rows[0],
      speaker_label: target.speaker_label,
      display_name: target.display_name,
      color_hex: target.color_hex,
      speaker_identification_method: target.identification_method,
    });
  });
}

export async function addTranscriptSegment({
  meetingId,
  speakerLabel = "Speaker 1",
  displayName = null,
  identificationMethod = null,
  platformParticipantId = null,
  platformSource = null,
  isVerified = false,
  text,
  startTime = 0,
  endTime = 0,
  isFinal = true,
  isHighlighted = false,
  confidence = null,
}) {
  const speaker = await ensureSpeaker(meetingId, speakerLabel, {
    displayName,
    identificationMethod,
    platformParticipantId,
    platformSource,
    isVerified,
  });

  // Preserve manual mapping or platform identity if speaker was already mapped/verified
  const effectiveMethod =
    identificationMethod === "platform_identity" || speaker.isVerified
      ? "platform_identity"
      : speaker.identificationMethod === "manual_mapping"
        ? "manual_mapping"
        : identificationMethod || speaker.identificationMethod || "diarization";

  const id = newUuid();
  const res = await query(
    `INSERT INTO transcripts (
       id, meeting_id, speaker_id, text, start_time, end_time,
       is_final, is_highlighted, confidence, identification_method
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     RETURNING *`,
    [
      id,
      meetingId,
      speaker.id,
      text,
      Number(startTime) || 0,
      Number(endTime) || Number(startTime) || 0,
      Boolean(isFinal),
      Boolean(isHighlighted),
      confidence,
      effectiveMethod,
    ]
  );

  return mapTranscriptRow({
    ...res.rows[0],
    speaker_label: speaker.speakerLabel,
    display_name: speaker.displayName,
    color_hex: speaker.colorHex,
    speaker_identification_method: speaker.identificationMethod,
  });
}

export async function toggleTranscriptHighlight(meetingId, transcriptId) {
  const res = await query(
    `UPDATE transcripts
     SET is_highlighted = NOT is_highlighted
     WHERE id = $1 AND meeting_id = $2
     RETURNING id, is_highlighted`,
    [transcriptId, meetingId]
  );
  if (res.rows.length === 0) {
    throw new NotFoundError("Transcript segment not found.", "TRANSCRIPT_NOT_FOUND");
  }
  return {
    id: res.rows[0].id,
    isHighlighted: Boolean(res.rows[0].is_highlighted),
  };
}

export async function getMeetingTranscript(meetingId) {
  await getMeetingRow(meetingId);
  const [speakersRes, transcriptsRes] = await Promise.all([
    query(
      `SELECT id, speaker_label, display_name, color_hex, identification_method,
              platform_participant_id, platform_source, is_verified, created_at
       FROM speakers WHERE meeting_id = $1 ORDER BY created_at ASC`,
      [meetingId]
    ),
    query(
      `SELECT t.id, t.meeting_id, t.speaker_id, s.speaker_label, s.display_name, s.color_hex,
              s.identification_method AS speaker_identification_method,
              t.text, t.start_time, t.end_time, t.is_final, t.is_highlighted, t.confidence,
              t.identification_method, t.created_at
       FROM transcripts t
       JOIN speakers s ON s.id = t.speaker_id
       WHERE t.meeting_id = $1 AND t.is_final = TRUE
       ORDER BY t.start_time ASC, t.created_at ASC`,
      [meetingId]
    ),
  ]);

  return {
    meetingId,
    speakers: speakersRes.rows.map(mapSpeakerRow),
    segments: transcriptsRes.rows.map(mapTranscriptRow),
  };
}

export async function saveMeetingIntelligence(
  meetingId,
  { summary, keyPoints, decisions, actionItems, provider = "gemini", model = "gemini-4-hydrogen" }
) {
  await getMeetingRow(meetingId);

  return transaction(async (tx) => {
    const summaryId = newUuid();
    await tx.query(
      `INSERT INTO summaries (id, meeting_id, summary, key_points, decisions, provider, model)
       VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)
       ON CONFLICT (meeting_id) DO UPDATE SET
         summary = EXCLUDED.summary,
         key_points = EXCLUDED.key_points,
         decisions = EXCLUDED.decisions,
         provider = EXCLUDED.provider,
         model = EXCLUDED.model,
         created_at = NOW()`,
      [
        summaryId,
        meetingId,
        summary,
        JSON.stringify(keyPoints || []),
        JSON.stringify(decisions || []),
        provider,
        model,
      ]
    );

    await tx.query("DELETE FROM action_items WHERE meeting_id = $1", [meetingId]);

    const savedActions = [];
    for (const item of actionItems || []) {
      const actionId = newUuid();
      const res = await tx.query(
        `INSERT INTO action_items (id, meeting_id, task, assignee, deadline, status)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, task, assignee, deadline, status, created_at`,
        [
          actionId,
          meetingId,
          item.task,
          item.assignee ?? null,
          item.deadline ?? null,
          item.status || "pending",
        ]
      );
      savedActions.push(res.rows[0]);
    }

    await tx.query(
      `UPDATE meetings
       SET recording_status = CASE WHEN recording_status IN ('stopped', 'idle') THEN 'completed' ELSE recording_status END
       WHERE id = $1`,
      [meetingId]
    );

    return {
      summary,
      keyPoints: keyPoints || [],
      decisions: decisions || [],
      actionItems: savedActions,
      provider,
      model,
    };
  });
}

export async function getMeetingSummary(meetingId) {
  await getMeetingRow(meetingId);
  const [summaryRes, actionRes] = await Promise.all([
    query("SELECT * FROM summaries WHERE meeting_id = $1", [meetingId]),
    query(
      "SELECT id, task, assignee, deadline, status, created_at FROM action_items WHERE meeting_id = $1 ORDER BY created_at ASC",
      [meetingId]
    ),
  ]);

  if (summaryRes.rows.length === 0) {
    return null;
  }

  const row = summaryRes.rows[0];
  return {
    id: row.id,
    meetingId: row.meeting_id,
    summary: row.summary,
    keyPoints: parseJsonArray(row.key_points),
    decisions: parseJsonArray(row.decisions),
    actionItems: actionRes.rows.map((a) => ({
      id: a.id,
      task: a.task,
      assignee: a.assignee,
      deadline: a.deadline,
      status: a.status,
      createdAt: a.created_at,
    })),
    provider: row.provider,
    model: row.model,
    createdAt: row.created_at,
  };
}

export async function updateActionItemStatus(meetingId, actionItemId, status) {
  const res = await query(
    `UPDATE action_items SET status = $3
     WHERE id = $1 AND meeting_id = $2
     RETURNING id, task, assignee, deadline, status, created_at`,
    [actionItemId, meetingId, status]
  );
  if (res.rows.length === 0) {
    throw new NotFoundError("Action item not found.", "ACTION_ITEM_NOT_FOUND");
  }
  return res.rows[0];
}

export async function createShareLink(meetingId, { tokenHash, expiresAt = null }) {
  await getMeetingRow(meetingId);
  return transaction(async (tx) => {
    await tx.query("UPDATE share_links SET is_active = FALSE WHERE meeting_id = $1", [meetingId]);
    const id = newUuid();
    const res = await tx.query(
      `INSERT INTO share_links (id, meeting_id, token_hash, is_active, expires_at)
       VALUES ($1, $2, $3, TRUE, $4)
       RETURNING id, is_active, created_at, expires_at`,
      [id, meetingId, tokenHash, expiresAt]
    );
    return res.rows[0];
  });
}

export async function revokeShareLinks(meetingId) {
  await getMeetingRow(meetingId);
  const res = await query(
    "UPDATE share_links SET is_active = FALSE WHERE meeting_id = $1 AND is_active = TRUE RETURNING id",
    [meetingId]
  );
  return { revokedCount: res.rows.length };
}

export async function getSharedMeetingByTokenHash(tokenHash) {
  const linkRes = await query(
    `SELECT meeting_id, is_active, expires_at, created_at
     FROM share_links
     WHERE token_hash = $1`,
    [tokenHash]
  );

  if (linkRes.rows.length === 0) {
    throw new NotFoundError("Invalid sharing link.", "INVALID_SHARE_TOKEN");
  }

  const link = linkRes.rows[0];
  if (!link.is_active) {
    throw new NotFoundError("This sharing link has been revoked by the meeting owner.", "SHARE_REVOKED");
  }
  if (link.expires_at && new Date(link.expires_at).getTime() <= Date.now()) {
    throw new NotFoundError("This sharing link has expired.", "SHARE_EXPIRED");
  }

  const full = await getMeetingById(link.meeting_id);

  // Public DTO: strip internal database IDs and owner metadata
  return {
    title: full.title,
    createdAt: full.createdAt,
    startedAt: full.startedAt,
    endedAt: full.endedAt,
    duration: full.duration,
    language: full.language,
    sharedAt: link.created_at,
    expiresAt: link.expires_at,
    speakers: full.speakers.map((s) => ({
      speakerLabel: s.speakerLabel,
      displayName: s.displayName,
      colorHex: s.colorHex,
      identificationMethod: s.identificationMethod,
      isVerified: s.isVerified,
    })),
    summary: full.summary
      ? {
          summary: full.summary.summary,
          keyPoints: full.summary.keyPoints,
          decisions: full.summary.decisions,
          createdAt: full.summary.createdAt,
        }
      : null,
    actionItems: full.actionItems.map((a) => ({
      task: a.task,
      assignee: a.assignee,
      deadline: a.deadline,
      status: a.status,
    })),
    transcripts: full.transcripts.map((t) => ({
      speakerLabel: t.speakerLabel,
      speakerName: t.speakerName,
      speaker_name: t.speakerName,
      colorHex: t.colorHex,
      text: t.text,
      transcript_text: t.text,
      startTime: t.startTime,
      start_time: t.startTime,
      endTime: t.endTime,
      end_time: t.endTime,
      identificationMethod: t.identificationMethod,
      identification_method: t.identificationMethod,
      confidence: t.confidence,
      isHighlighted: t.isHighlighted,
    })),
  };
}

export async function getRecentMeetingsContextForQa(question, ownerId, limit = 8) {
  const keywords = String(question || "")
    .toLowerCase()
    .match(/[a-z0-9]{3,}/g) || [];

  const meetingsRes = await query(
    `SELECT m.id, m.title, m.created_at, m.duration,
            s.summary, s.key_points, s.decisions
     FROM meetings m
     LEFT JOIN summaries s ON s.meeting_id = m.id
     WHERE m.owner_id = $1
     ORDER BY m.created_at DESC
     LIMIT 20`, [ownerId]
  );

  const enriched = [];
  for (const m of meetingsRes.rows) {
    const tRes = await query(
      `SELECT s.display_name, t.text, t.start_time
       FROM transcripts t
       JOIN speakers s ON s.id = t.speaker_id
       WHERE t.meeting_id = $1 AND t.is_final = TRUE
       ORDER BY t.start_time ASC`,
      [m.id]
    );
    if (tRes.rows.length === 0 && !m.summary) continue;

    const fullText = [
      m.title,
      m.summary || "",
      ...parseJsonArray(m.decisions),
      ...tRes.rows.map((r) => r.text),
    ]
      .join(" ")
      .toLowerCase();

    let score = 0;
    for (const kw of keywords) {
      if (fullText.includes(kw)) score += 1;
    }

    enriched.push({
      id: m.id,
      title: m.title,
      createdAt: m.created_at,
      summary: m.summary,
      decisions: parseJsonArray(m.decisions),
      transcripts: tRes.rows.map((r) => ({
        speakerName: r.display_name,
        text: r.text,
        startTime: Number(r.start_time),
      })),
      score,
    });
  }

  enriched.sort((a, b) => b.score - a.score || new Date(b.createdAt) - new Date(a.createdAt));
  return enriched.slice(0, limit);
}
