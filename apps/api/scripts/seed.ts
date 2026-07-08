/**
 * Loads the "Ashes of the Old Watch" seed adventure into the database.
 *
 * Creates a demo campaign, the adventure, and its creature templates so a
 * session can be started against real data (Phase 0 acceptance).
 *
 * Usage: DATABASE_URL=postgres://... pnpm --filter @epicweaver/api seed
 */

import { Client } from "pg";
import {
  ashesAdventure,
  ashesCreatures,
} from "@epicweaver/seed-content";

const DEMO_OWNER_ID = "00000000-0000-0000-0000-000000000001";

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL is required");

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("begin");

    const campaign = await client.query<{ id: string }>(
      `insert into campaign (owner_user_id, name)
       values ($1, $2)
       returning id`,
      [DEMO_OWNER_ID, "Demo Campaign"],
    );
    const campaignId = campaign.rows[0]!.id;

    const adventure = await client.query<{ id: string }>(
      `insert into adventure (campaign_id, title, tone, bible, spine, safety_profile)
       values ($1, $2, $3, $4, $5, $6)
       returning id`,
      [
        campaignId,
        ashesAdventure.title,
        ashesAdventure.tone,
        JSON.stringify(ashesAdventure.bible),
        JSON.stringify(ashesAdventure.spine),
        JSON.stringify(ashesAdventure.safetyProfile),
      ],
    );
    const adventureId = adventure.rows[0]!.id;

    for (const c of ashesCreatures) {
      await client.query(
        `insert into creature_template
           (adventure_id, name, kind, base_hp, defense, movement, attack, abilities, tactics)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [
          adventureId,
          c.name,
          c.kind,
          c.baseHp,
          c.defense,
          c.movement,
          JSON.stringify(c.attack),
          JSON.stringify(c.abilities),
          c.tactics ?? null,
        ],
      );
    }

    await client.query("commit");

    const counts = await client.query<{ creatures: string }>(
      `select count(*)::text as creatures
         from creature_template where adventure_id = $1`,
      [adventureId],
    );

    console.log(
      `Seeded campaign ${campaignId}, adventure ${adventureId} (${ashesAdventure.title}), ` +
        `${counts.rows[0]!.creatures} creature templates.`,
    );
  } catch (err) {
    await client.query("rollback");
    throw err;
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
