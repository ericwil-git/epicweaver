-- Persist a creature instance's max HP so scaled/tiered HP has a stable
-- denominator for the HP bar (enables enemyScaling.hpMultiplier). Idempotent.

alter table creature_instance add column if not exists max_hp int;

-- Backfill existing rows from their template's base HP.
update creature_instance ci
   set max_hp = ct.base_hp
  from creature_template ct
 where ci.template_id = ct.id
   and ci.max_hp is null;
