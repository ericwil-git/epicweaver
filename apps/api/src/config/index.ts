/**
 * Application configuration loaded from the environment.
 */

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string | undefined;
  appInsightsConnectionString: string | undefined;
  modelGateway: {
    endpoint: string | undefined;
    apiKey: string | undefined;
    deployment: string | undefined;
  };
  speech: {
    key: string | undefined;
    region: string | undefined;
    voice: string;
  };
}

export function loadConfig(): AppConfig {
  return {
    port: Number.parseInt(process.env.PORT ?? "8080", 10),
    nodeEnv: process.env.NODE_ENV ?? "development",
    databaseUrl: process.env.DATABASE_URL,
    appInsightsConnectionString: process.env.APPLICATIONINSIGHTS_CONNECTION_STRING,
    modelGateway: {
      endpoint: process.env.MODEL_GATEWAY_ENDPOINT,
      apiKey: process.env.MODEL_GATEWAY_API_KEY,
      deployment: process.env.MODEL_GATEWAY_DEPLOYMENT,
    },
    speech: {
      key: process.env.SPEECH_KEY,
      region: process.env.SPEECH_REGION,
      voice: process.env.SPEECH_VOICE ?? "en-US-AndrewMultilingualNeural",
    },
  };
}
