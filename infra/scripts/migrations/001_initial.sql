-- EpicWeaver — MVP initial schema (§15.3)
-- Idempotent DDL for the "Ashes of the Old Watch" vertical slice.
-- Conventions: jsonb for semi-structured game data; text + CHECK instead of
-- enums for fast iteration; session_id indexed on hot-path tables.

begin;

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- Authoring
-- ---------------------------------------------------------------------------

create table if not exists campaign (
  id             uuid primary key default gen_random_uuid(),
  owner_user_id  uuid not null,
  name           text not null,
  created_at     timestamptz not null default now()
);

create table if not exists adventure (
  id              uuid primary key default gen_random_uuid(),
  campaign_id     uuid not null references campaign(id) on delete cascade,
  title           text not null,
  tone            text not null check (tone in
                    ('family_adventure','teen_fantasy','classic_heroic','dark_fantasy','macabre_adult')),
  bible           jsonb not null default '{}',
  spine           jsonb not null default '[]',
  safety_profile  jsonb not null default '{}',
  created_at      timestamptz not null default now()
);

create table if not exists creature_template (
  id            uuid primary key default gen_random_uuid(),
  adventure_id  uuid not null references adventure(id) on delete cascade,
  name          text not null,
  kind          text not null check (kind in ('npc','enemy','boss')),
  base_hp       int not null,
  defense       int not null,
  movement      int not null,
  attack        jsonb not null,
  abilities     jsonb not null default '[]',
  tactics       text
);

-- ---------------------------------------------------------------------------
-- Runtime
-- ---------------------------------------------------------------------------

create table if not exists session (
  id                uuid primary key default gen_random_uuid(),
  adventure_id      uuid not null references adventure(id),
  status            text not null check (status in ('active','paused','ended')) default 'active',
  phase             text not null default 'created',
  room_code         text unique not null,
  current_scene_id  uuid,
  last_seq          bigint not null default 0,
  created_at        timestamptz not null default now()
);

create table if not exists scene (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references session(id) on delete cascade,
  title            text not null,
  description      text,
  map_instance_id  uuid,
  created_at       timestamptz not null default now()
);

create table if not exists player (
  id            uuid primary key default gen_random_uuid(),
  campaign_id   uuid not null references campaign(id) on delete cascade,
  display_name  text not null
);

create table if not exists participant_session (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null references session(id) on delete cascade,
  player_id          uuid not null references player(id),
  role               text not null check (role in ('player','human_dm')) default 'player',
  device_type        text not null check (device_type in ('iphone','central','laptop')),
  connection_id      text,
  push_subscription  text,
  joined_at          timestamptz not null default now()
);

create table if not exists character (
  id           uuid primary key default gen_random_uuid(),
  player_id    uuid not null references player(id) on delete cascade,
  campaign_id  uuid not null references campaign(id) on delete cascade,
  name         text not null,
  archetype    text not null,
  attributes   jsonb not null,
  skills       jsonb not null default '{}',
  max_hp       int not null,
  current_hp   int not null,
  defense      int not null,
  movement     int not null,
  abilities    jsonb not null default '[]',
  inventory    jsonb not null default '[]',
  level        int not null default 1
);

create table if not exists creature_instance (
  id            uuid primary key default gen_random_uuid(),
  session_id    uuid not null references session(id) on delete cascade,
  template_id   uuid not null references creature_template(id),
  encounter_id  uuid,
  current_hp    int not null,
  conditions    jsonb not null default '[]',
  position      jsonb,
  defeated      boolean not null default false
);

create table if not exists map_instance (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references session(id) on delete cascade,
  grid_w      int not null,
  grid_h      int not null,
  terrain     jsonb not null default '[]',
  revealed    jsonb not null default '[]'
);

create table if not exists token (
  id               uuid primary key default gen_random_uuid(),
  map_instance_id  uuid not null references map_instance(id) on delete cascade,
  kind             text not null check (kind in ('character','creature')),
  ref_id           uuid not null,
  position         jsonb not null,
  version          int not null default 1
);

create table if not exists combat_state (
  id               uuid primary key default gen_random_uuid(),
  session_id       uuid not null references session(id) on delete cascade,
  round            int not null default 1,
  turn_order       jsonb not null,
  active_actor_id  uuid,
  active           boolean not null default true
);

create table if not exists dice_roll (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references session(id) on delete cascade,
  actor_id    uuid,
  source      text not null check (source in ('digital','physical')),
  faces       int not null,
  raw         int not null,
  modifiers   jsonb not null default '[]',
  total       int not null,
  outcome     text,
  created_at  timestamptz not null default now()
);

create table if not exists message (
  id                 uuid primary key default gen_random_uuid(),
  session_id         uuid not null references session(id) on delete cascade,
  visibility         text not null check (visibility in ('public','private')),
  to_participant_id  uuid references participant_session(id),
  author             text not null check (author in ('ai','system','player')),
  body               text not null,
  created_at         timestamptz not null default now()
);

create table if not exists pending_decision (
  id             uuid primary key default gen_random_uuid(),
  session_id     uuid not null references session(id) on delete cascade,
  kind           text not null check (kind in ('dm_approval','roll','clarification','safety_review')),
  payload        jsonb not null default '{}',
  status         text not null check (status in ('pending','approved','overridden','vetoed','expired')) default 'pending',
  created_at     timestamptz not null default now(),
  resolved_at    timestamptz
);

create table if not exists session_summary (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references session(id) on delete cascade,
  summary     text not null,
  next_hook   text,
  created_at  timestamptz not null default now()
);

create table if not exists game_event (
  session_id  uuid not null references session(id) on delete cascade,
  seq         bigint not null,
  type        text not null,
  payload     jsonb not null,
  created_at  timestamptz not null default now(),
  primary key (session_id, seq)
);

-- ---------------------------------------------------------------------------
-- Hot-path indexes
-- ---------------------------------------------------------------------------

create index if not exists idx_scene_session               on scene (session_id);
create index if not exists idx_participant_session_session on participant_session (session_id);
create index if not exists idx_creature_instance_session   on creature_instance (session_id);
create index if not exists idx_map_instance_session        on map_instance (session_id);
create index if not exists idx_token_map                   on token (map_instance_id);
create index if not exists idx_combat_state_session        on combat_state (session_id);
create index if not exists idx_dice_roll_session           on dice_roll (session_id);
create index if not exists idx_message_session             on message (session_id);
create index if not exists idx_pending_decision_session    on pending_decision (session_id);
create index if not exists idx_session_summary_session     on session_summary (session_id);

commit;
