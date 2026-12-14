import { z } from "zod";

export const dataModes = ["demo", "api"] as const;
export type DataMode = (typeof dataModes)[number];

export interface RuntimeConfiguration {
  readonly mode: DataMode;
  readonly apiBaseUrl: string | null;
  readonly deployment: "development" | "production";
}

export function resolveRuntimeConfiguration(
  raw: {
    mode?: string | null;
    apiBaseUrl?: string | null;
    deployment?: string | null;
  } = {},
): RuntimeConfiguration {
  const mode = raw.mode ?? "demo";
  if (!(dataModes as readonly string[]).includes(mode)) {
    throw new Error(
      `Unsupported NEXT_PUBLIC_SYMPOSIUM_DATA_MODE '${mode}'. Expected demo or api.`,
    );
  }

  const deployment = raw.deployment === "production" ? "production" : "development";
  const apiBaseUrl = raw.apiBaseUrl?.trim() || null;

  if (mode === "api" && !apiBaseUrl) {
    throw new Error(
      "API mode requires NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL. Refusing to fall back to demo data.",
    );
  }

  return { mode: mode as DataMode, apiBaseUrl, deployment };
}

export function getRuntimeConfiguration(): RuntimeConfiguration {
  return resolveRuntimeConfiguration({
    mode: process.env.NEXT_PUBLIC_SYMPOSIUM_DATA_MODE,
    apiBaseUrl: process.env.NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL,
    deployment: process.env.SYMPOSIUM_DEPLOYMENT,
  });
}

/**
 * Demo wiring may only run in demo mode. A real deployment configuration must
 * never silently compose IndexedDB/mock services as the production API.
 */
export function assertDemoWiringAllowed(
  configuration: RuntimeConfiguration = getRuntimeConfiguration(),
): void {
  if (configuration.mode !== "demo") {
    throw new Error(
      "Demo/IndexedDB services were composed while data mode is 'api'. Use the HTTP application composition instead.",
    );
  }
  if (configuration.deployment === "production") {
    throw new Error(
      "Refusing to start a production deployment in demo data mode. Configure the HTTP adapter and production environment explicitly.",
    );
  }
}

export const runtimeModeSchema = z.enum(dataModes);
