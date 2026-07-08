-- 002: stable per-device client identity for participants.
-- Lets a device that refreshes or reconnects reuse its existing participant
-- instead of creating a duplicate (§16, participant dedupe).

alter table participant_session
  add column if not exists client_id text;

create unique index if not exists participant_session_session_client_uq
  on participant_session (session_id, client_id)
  where client_id is not null;
