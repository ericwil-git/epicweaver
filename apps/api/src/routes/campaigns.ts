/**
 * Campaign and adventure routes (§19.1).
 */

import type { FastifyInstance } from "fastify";
import type {
  CreateCampaignRequest,
  CreateCampaignResponse,
} from "@epicweaver/shared-types";
import {
  createCampaign,
  ensureAshesAdventure,
  getCampaign,
} from "../persistence/campaigns.js";

export async function campaignRoutes(app: FastifyInstance): Promise<void> {
  app.post<{ Body: CreateCampaignRequest }>("/api/campaigns", async (req, reply) => {
    const { ownerUserId, name } = req.body;
    if (!ownerUserId || !name) {
      return reply.code(400).send({ error: "bad_request", message: "ownerUserId and name are required" });
    }
    const campaign = await createCampaign(ownerUserId, name);
    const response: CreateCampaignResponse = { campaign };
    return reply.code(201).send(response);
  });

  app.get<{ Params: { campaignId: string } }>(
    "/api/campaigns/:campaignId",
    async (req, reply) => {
      const campaign = await getCampaign(req.params.campaignId);
      if (!campaign) {
        return reply.code(404).send({ error: "not_found", message: "Campaign not found" });
      }
      return reply.send({ campaign });
    },
  );

  // Seed the Ashes adventure into a campaign (idempotent).
  app.post<{ Body: { campaignId: string } }>(
    "/api/adventures/seed/ashes-of-old-watch",
    async (req, reply) => {
      const { campaignId } = req.body;
      if (!campaignId) {
        return reply.code(400).send({ error: "bad_request", message: "campaignId is required" });
      }
      const adventureId = await ensureAshesAdventure(campaignId);
      return reply.code(201).send({ adventureId });
    },
  );
}
