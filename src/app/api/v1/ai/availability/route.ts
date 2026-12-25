import { aiAvailabilitySchema } from "@/domain/generation";
import { createAccountRouteContext } from "@/server/account/route-support";
import {
  DEFAULT_GROQ_MODEL,
  SUPPORTED_GROQ_MODELS,
} from "@/server/ai/groq-provider";
import { handleApiRoute, jsonData } from "@/server/http/responses";

/**
 * FE-12B — AI availability endpoint.
 *
 * GET /api/v1/ai/availability
 * Composes authoritative BE-06 credential availability, personal credential
 * status and usage-policy limits. Sponsored-only access is reported as
 * available for the credential source but not generation-available because
 * the durable worker accepts personal credentials only (no silent fallback).
 * Worker health is not observable through the HTTP API and is reported as such.
 */
export async function GET(request: Request) {
  return handleApiRoute(async () => {
    const { profile, credentials } = await createAccountRouteContext(request);
    const [availability, usage] = await Promise.all([
      credentials.availability(),
      profile.getUsage(),
    ]);

    const providers = availability.items
      .filter((item) => item.provider === "exa" || item.provider === "groq")
      .map((item) => {
        const personal = usage.personalCredentials.find(
          (entry) => entry.provider === item.provider,
        );
        const generationAvailable =
          item.available && item.source === "personal";
        const generationReason = generationAvailable
          ? null
          : item.available && item.source === "sponsored"
            ? "sponsored_generation_unavailable"
            : (item.reason ?? "personal_credential_unavailable");
        return {
          provider: item.provider,
          available: item.available,
          source: item.source,
          reason: item.reason,
          generationAvailable,
          generationReason,
          personalConfigured: personal?.configured ?? false,
        };
      });

    return jsonData(
      aiAvailabilitySchema.parse({
        providers,
        defaultProvider: "groq",
        defaultModel: DEFAULT_GROQ_MODEL,
        supportedModels: [...SUPPORTED_GROQ_MODELS],
        exaRequired: false,
        usage: {
          liveUsageAvailable: usage.liveUsageAvailable,
          period: usage.period,
          limits: usage.limits.map((limit) => ({ ...limit })),
        },
        worker: {
          observable: false,
          note: "Durable generation workers run separately; worker health is not exposed by the HTTP API.",
        },
      }),
    );
  });
}
