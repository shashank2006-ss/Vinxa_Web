-- Migration 003: Support browser-based visual active-speaker + OCR identification provenance

ALTER TABLE speakers DROP CONSTRAINT IF EXISTS speakers_identification_method_check;
ALTER TABLE speakers
  ADD CONSTRAINT speakers_identification_method_check
  CHECK (identification_method IN ('unknown', 'diarization', 'manual_mapping', 'platform_identity', 'visual_ocr'));

ALTER TABLE transcripts DROP CONSTRAINT IF EXISTS transcripts_identification_method_check;
ALTER TABLE transcripts
  ADD CONSTRAINT transcripts_identification_method_check
  CHECK (identification_method IN ('unknown', 'diarization', 'manual_mapping', 'platform_identity', 'visual_ocr'));
