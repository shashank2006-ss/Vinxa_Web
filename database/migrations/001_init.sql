-- Vinxa Web — Normalized PostgreSQL Database Schema
-- Migration 001: Initial schema for meetings, speakers, transcripts, summaries, action_items, share_links

CREATE TABLE IF NOT EXISTS schema_migrations (
  version VARCHAR(64) PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS meetings (
  id UUID PRIMARY KEY,
  title VARCHAR(255) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  duration INTEGER NOT NULL DEFAULT 0, -- duration in seconds
  recording_status VARCHAR(32) NOT NULL DEFAULT 'idle'
    CHECK (recording_status IN ('idle', 'recording', 'paused', 'stopped', 'completed', 'error')),
  audio_source VARCHAR(32) NOT NULL DEFAULT 'microphone'
    CHECK (audio_source IN ('microphone', 'browser_tab', 'both')),
  language VARCHAR(16) NOT NULL DEFAULT 'en-US',
  owner_id VARCHAR(128) NOT NULL DEFAULT 'default-owner'
);

CREATE TABLE IF NOT EXISTS speakers (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker_label VARCHAR(64) NOT NULL,
  display_name VARCHAR(128) NOT NULL,
  color_hex VARCHAR(16) NOT NULL DEFAULT '#06b6d4',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (meeting_id, speaker_label)
);

CREATE TABLE IF NOT EXISTS transcripts (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  speaker_id UUID NOT NULL REFERENCES speakers(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  start_time DOUBLE PRECISION NOT NULL DEFAULT 0, -- seconds from meeting start
  end_time DOUBLE PRECISION NOT NULL DEFAULT 0,   -- seconds from meeting start
  is_final BOOLEAN NOT NULL DEFAULT TRUE,
  is_highlighted BOOLEAN NOT NULL DEFAULT FALSE,
  confidence DOUBLE PRECISION,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS summaries (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL UNIQUE REFERENCES meetings(id) ON DELETE CASCADE,
  summary TEXT NOT NULL,
  key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
  provider VARCHAR(64) NOT NULL DEFAULT 'gemini',
  model VARCHAR(64) NOT NULL DEFAULT 'gemini-4-hydrogen',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS action_items (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  task TEXT NOT NULL,
  assignee VARCHAR(128),
  deadline VARCHAR(128),
  status VARCHAR(32) NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'in_progress', 'completed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS share_links (
  id UUID PRIMARY KEY,
  meeting_id UUID NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
  token_hash VARCHAR(128) NOT NULL UNIQUE,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ
);

-- Indexes for fast retrieval & search
CREATE INDEX IF NOT EXISTS idx_meetings_created_at ON meetings(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_speakers_meeting_id ON speakers(meeting_id);
CREATE INDEX IF NOT EXISTS idx_transcripts_meeting_time ON transcripts(meeting_id, start_time ASC);
CREATE INDEX IF NOT EXISTS idx_action_items_meeting_id ON action_items(meeting_id);
CREATE INDEX IF NOT EXISTS idx_share_links_token_hash ON share_links(token_hash) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_share_links_meeting_id ON share_links(meeting_id);
