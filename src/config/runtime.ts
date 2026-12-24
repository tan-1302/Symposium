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

/**
 * HTTP wiring may only run in API mode with an explicit base URL. Production
 * deployments must use HTTPS or a same-origin relative API path so session
 * cookies and CSRF protections are meaningful.
 */
export function assertApiWiringAllowed(
  configuration: RuntimeConfiguration = getRuntimeConfiguration(),
): void {
  if (configuration.mode !== "api" || !configuration.apiBaseUrl) {
    throw new Error(
      "HTTP application services may only be composed in API mode with NEXT_PUBLIC_SYMPOSIUM_API_BASE_URL configured.",
    );
  }
  if (
    configuration.deployment === "production" &&
    /^http:\/\//i.test(configuration.apiBaseUrl) &&
    !/^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?(?:\/|$)/i.test(
      configuration.apiBaseUrl,
    )
  ) {
    throw new Error(
      "A production API deployment requires an HTTPS (or same-origin relative) API base URL.",
    );
  }
}

export const runtimeModeSchema = z.enum(dataModes);
