/**
 * Azure model-gateway adapter (§10.1). Selected when MODEL_GATEWAY_ENDPOINT is
 * configured. Sends structured prompts to an OpenAI-compatible chat-completions
 * endpoint (Azure AI Foundry / model gateway) and coerces JSON responses into
 * the orchestrator's typed shapes.
 *
 * Kept intentionally thin; the deterministic MockModelGateway is the default and
 * covers local dev + CI. This adapter is exercised only when real credentials
 * are present.
 */

import type {
  IntentParserOutput,
  NarrationOutput,
  RuntimeDMPacket,
} from "@epicweaver/shared-types";
import type { ConfirmedOutcome, ModelGateway, RecapInput } from "./gateway.js";

export interface AzureGatewayConfig {
  endpoint: string;
  apiKey: string;
  deployment: string;
}

const INTENT_SYSTEM = `You are the Intent Parser for a family-safe tabletop RPG.
Given the game state and a player's utterance, output ONLY JSON matching:
{ "actorId": string, "intentType": string, "confidence": number,
  "requiresClarification": boolean, "clarifyingQuestion": string|null,
  "proposedActions": [{ "tool": string, "args": object }] }
Never compute dice or outcomes. Only propose tool calls.`;

const NARRATOR_SYSTEM = `You are the Dungeon Master narrator for a family-safe RPG.
Narrate ONLY the confirmed outcome you are given. Never invent mechanics, never
reveal hidden facts, keep it heroic and low-gore. Output ONLY JSON matching:
{ "narration": string, "publicEvents": string[],
  "privateMessages": [{"toParticipantId": string, "body": string}],
  "nextPrompt": string|null }`;

export class AzureModelGateway implements ModelGateway {
  constructor(private readonly config: AzureGatewayConfig) {}

  async parseIntent(input: {
    packet: RuntimeDMPacket;
    utterance: string;
  }): Promise<IntentParserOutput> {
    const user = JSON.stringify({
      state: redactHiddenFacts(input.packet),
      utterance: input.utterance,
    });
    return this.completeJson<IntentParserOutput>(INTENT_SYSTEM, user);
  }

  async narrate(input: {
    packet: RuntimeDMPacket;
    confirmed: ConfirmedOutcome;
  }): Promise<NarrationOutput> {
    const user = JSON.stringify({
      scene: input.packet.currentScene,
      tone: input.packet.tone,
      safety: input.packet.safety,
      confirmed: input.confirmed,
    });
    return this.completeJson<NarrationOutput>(NARRATOR_SYSTEM, user);
  }

  async writeRecap(input: RecapInput): Promise<{ summary: string; nextHook: string }> {
    const system =
      "Write a warm 2-3 sentence recap and a one-line next hook. Output JSON: { summary, nextHook }.";
    return this.completeJson(system, JSON.stringify(input));
  }

  private async completeJson<T>(system: string, user: string): Promise<T> {
    const res = await fetch(this.config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "api-key": this.config.apiKey,
      },
      body: JSON.stringify({
        model: this.config.deployment,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
    if (!res.ok) {
      throw new Error(`Model gateway error ${res.status}: ${await res.text()}`);
    }
    const body = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const content = body.choices?.[0]?.message?.content;
    if (!content) throw new Error("Model gateway returned no content");
    return JSON.parse(content) as T;
  }
}

/** Strip hidden facts before sending state to the intent parser (defense-in-depth). */
function redactHiddenFacts(packet: RuntimeDMPacket): Omit<RuntimeDMPacket, "hiddenFacts"> {
  const { hiddenFacts: _omit, ...rest } = packet;
  return rest;
}
