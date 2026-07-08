/**
 * Model gateway factory. Returns the Azure adapter when configured, otherwise
 * the deterministic mock (default for local dev + CI).
 */

import { loadConfig } from "../config/index.js";
import type { ModelGateway } from "./gateway.js";
import { MockModelGateway } from "./mock-gateway.js";
import { AzureModelGateway } from "./azure-gateway.js";

let cached: ModelGateway | undefined;

export function getModelGateway(): ModelGateway {
  if (cached) return cached;
  const { modelGateway } = loadConfig();
  if (modelGateway.endpoint && modelGateway.apiKey && modelGateway.deployment) {
    cached = new AzureModelGateway({
      endpoint: modelGateway.endpoint,
      apiKey: modelGateway.apiKey,
      deployment: modelGateway.deployment,
    });
  } else {
    cached = new MockModelGateway();
  }
  return cached;
}

/** Override the gateway (used by tests). */
export function setModelGateway(gateway: ModelGateway): void {
  cached = gateway;
}
