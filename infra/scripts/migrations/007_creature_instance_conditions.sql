-- Per-session status effects for creatures (debuffs like "staggered"), mirroring
-- character_instance.conditions. Idempotent.

alter table creature_instance
  add column if not exists conditions jsonb not null default '[]';
