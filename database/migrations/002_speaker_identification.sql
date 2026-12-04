-- Migration 002: Speaker Identification, Platform Attribution, and Transcript Provenance

ALTER TABLE speakers
  ADD COLUMN IF NOT EXISTS identification_method VARCHAR(32) NOT NULL DEFAULT 'diarization'
    CHECK (identification_method IN ('unknown', 'diarization', 'manual_mapping', 'platform_identity')),
  ADD COLUMN IF NOT EXISTS platform_participant_id VARCHAR(128),
  ADD COLUMN IF NOT EXISTS platform_source VARCHAR(64),
  ADD COLUMN IF NOT EXISTS is_verified BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE transcripts
  ADD COLUMN IF NOT EXISTS identification_method VARCHAR(32) NOT NULL DEFAULT 'diarization'
    CHECK (identification_method IN ('unknown', 'diarization', 'manual_mapping', 'platform_identity'));

CREATE INDEX IF NOT EXISTS idx_speakers_platform_participant
  ON speakers(meeting_id, platform_participant_id)
  WHERE platform_participant_id IS NOT NULL;
