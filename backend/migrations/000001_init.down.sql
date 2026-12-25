-- 000001_init.down.sql — Rollback core schema. Destroys all Fase 1 data.
DROP TABLE IF EXISTS reading_progress;
DROP TABLE IF EXISTS library_entries;
DROP TABLE IF EXISTS chapters;
DROP TABLE IF EXISTS novels;
DROP TABLE IF EXISTS refresh_tokens;
DROP TABLE IF EXISTS users;
