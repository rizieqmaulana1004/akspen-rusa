-- 000036_voice_sample_talent — voice sample audio + structured
-- talent fields + pronunciation notes on audiobook projects.
ALTER TABLE voice_profiles
  ADD COLUMN sample_audio_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN vocal_range TEXT NOT NULL DEFAULT '',
  ADD COLUMN accent TEXT NOT NULL DEFAULT '',
  ADD COLUMN equipment TEXT NOT NULL DEFAULT '',
  ADD COLUMN rate_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN accepting_jobs BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN turnaround_days INT CHECK (turnaround_days BETWEEN 1 AND 365);
ALTER TABLE illustrator_profiles
  ADD COLUMN rate_note TEXT NOT NULL DEFAULT '',
  ADD COLUMN accepting_jobs BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN turnaround_days INT CHECK (turnaround_days BETWEEN 1 AND 365);
ALTER TABLE audiobook_projects
  ADD COLUMN pronunciation_notes TEXT NOT NULL DEFAULT '';
