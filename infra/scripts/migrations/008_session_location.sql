-- 008: track the party's current world location (scene-graph travel).
-- A content location key (e.g. "watchtower", "greenhollow"); null = the world's
-- start location. Distinct from current_scene_id (an unused uuid slot).
alter table session add column if not exists current_location text;
