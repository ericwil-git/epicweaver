/**
 * Campaign and adventure persistence, including seeding the Ashes adventure.
 */

import type { PoolClient } from "pg";
import {
  ashesAdventure,
  ashesCreatures,
} from "@epicweaver/seed-content";
import type { Campaign } from "@epicweaver/shared-types";
import { queryOne, withTransaction } from "./db.js";

interface CampaignRow {
  id: string;
  owner_user_id: string;
  name: string;
  created_at: Date;
}

function toCampaign(row: CampaignRow): Campaign {
  return {
    id: row.id,
    ownerUserId: row.owner_user_id,
    name: row.name,
    createdAt: row.created_at.toISOString(),
  };
}

export async function createCampaign(
  ownerUserId: string,
  name: string,
): Promise<Campaign> {
  const row = await queryOne<CampaignRow>(
    `insert into campaign (owner_user_id, name) values ($1, $2) returning *`,
    [ownerUserId, name],
  );
  return toCampaign(row!);
}

export async function getCampaign(id: string): Promise<Campaign | null> {
  const row = await queryOne<CampaignRow>(
    `select * from campaign where id = $1`,
    [id],
  );
  return row ? toCampaign(row) : null;
}

/**
 * Ensure the Ashes of the Old Watch adventure exists for a campaign, creating
 * it (and its creature templates) if missing. Returns the adventure id.
 */
export async function ensureAshesAdventure(campaignId: string): Promise<string> {
  const existing = await queryOne<{ id: string }>(
    `select id from adventure where campaign_id = $1 and title = $2`,
    [campaignId, ashesAdventure.title],
  );
  if (existing) return existing.id;

  return withTransaction(async (client: PoolClient) => {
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
         values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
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

    return adventureId;
  });
}
