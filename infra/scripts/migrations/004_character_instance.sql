-- 004_character_instance.sql
-- Per-session character runtime instance — mirrors creature_template → creature_instance.
-- Combat mutates the instance (current_hp, conditions, defeated), never the
-- persistent character sheet. A fresh session starts each hero at full HP;
-- injuries carry across encounters WITHIN a session (one instance per session).
-- Idempotent.

create table if not exists character_instance (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references session(id) on delete cascade,
  character_id  uuid not null references character(id) on delete cascade,
  current_hp    int not null,
  max_hp        int not null,
  conditions    jsonb not null default '[]',
  position      jsonb,
  defeated      boolean not null default false,
  unique (session_id, character_id)
);

-- Backfill: seed instances for characters already attached to a live session,
-- carrying their current sheet HP so any in-progress fight is not disrupted.
insert into character_instance (session_id, character_id, current_hp, max_hp, defeated)
select ps.session_id, c.id, c.current_hp, c.max_hp, (c.current_hp <= 0)
  from character c
  join participant_session ps on ps.player_id = c.player_id
on conflict (session_id, character_id) do nothing;
