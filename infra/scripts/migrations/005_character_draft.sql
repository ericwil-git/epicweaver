-- 005_character_draft.sql
-- Server-side character-creation draft (§22). One in-progress draft per
-- (session, participant); the guided/manual flow fills it step by step, then
-- finalize inserts a Character and deletes the draft. Idempotent.

create table if not exists character_draft (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references session(id) on delete cascade,
  participant_id uuid not null references participant_session(id) on delete cascade,
  mode           text not null default 'manual' check (mode in ('guided','manual')),
  data           jsonb not null default '{}'::jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (session_id, participant_id)
);
