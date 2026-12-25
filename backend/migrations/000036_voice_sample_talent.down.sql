ALTER TABLE audiobook_projects DROP COLUMN IF EXISTS pronunciation_notes;
ALTER TABLE illustrator_profiles
  DROP COLUMN IF EXISTS turnaround_days,
  DROP COLUMN IF EXISTS accepting_jobs,
  DROP COLUMN IF EXISTS rate_note;
ALTER TABLE voice_profiles
  DROP COLUMN IF EXISTS turnaround_days,
  DROP COLUMN IF EXISTS accepting_jobs,
  DROP COLUMN IF EXISTS rate_note,
  DROP COLUMN IF EXISTS equipment,
  DROP COLUMN IF EXISTS accent,
  DROP COLUMN IF EXISTS vocal_range,
  DROP COLUMN IF EXISTS sample_audio_name;
