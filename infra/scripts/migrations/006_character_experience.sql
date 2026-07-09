-- 006_character_experience.sql
-- Persistent XP total on the character sheet. Levels are derived from XP (xp
-- progression) or bumped at narrative beats (milestone); either way XP always
-- accrues. Idempotent.

alter table character add column if not exists experience int not null default 0;
