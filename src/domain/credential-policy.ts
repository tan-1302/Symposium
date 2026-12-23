/**
 * BE-06 pure credential-selection and provider-key validation policy.
 *
 * The SQL functions `private.resolve_credential_source`,
 * `private.resolve_sponsorship_source` and the service-role-only
 * `account_api.resolve_credential_source` implement the same precedence so the
 * server and database agree. A personal credential is preferred and is never
 * silently replaced by sponsored fallback.
 */
import type {
  AvailabilityReason,
  Provider,
  ProviderMode,
} from "@/domain/account";

export interface CredentialResolutionState {
  readonly providerEnabled: boolean;
  readonly sponsoredEnabled: boolean;
  readonly personalConfigured: boolean;
  readonly sponsoredCredentialConfigured: boolean;
  readonly sponsorGrantActive: boolean;
  readonly usagePolicyEnabled: boolean;
}

export interface CredentialResolution {
  readonly available: boolean;
  readonly source: "personal" | "sponsored" | null;
  readonly reason: AvailabilityReason | null;
}

export interface SponsorshipResolution {
  readonly eligible: boolean;
  readonly reason: AvailabilityReason | null;
}

function unavailable(reason: AvailabilityReason): CredentialResolution {
  return { available: false, source: null, reason };
}

/** Precedence: provider gate -> usage-policy gate -> personal -> sponsored gates. */
export function resolveCredentialSource(
  state: CredentialResolutionState,
): CredentialResolution {
  if (!state.providerEnabled) return unavailable("provider_disabled");
  if (!state.usagePolicyEnabled) return unavailable("usage_policy_disabled");
  if (state.personalConfigured) {
    return { available: true, source: "personal", reason: null };
  }
  if (!state.sponsoredEnabled) return unavailable("sponsored_disabled");
  if (!state.sponsorGrantActive) return unavailable("sponsorship_not_active");
  if (!state.sponsoredCredentialConfigured) {
    return unavailable("sponsored_credential_unavailable");
  }
  return { available: true, source: "sponsored", reason: null };
}

/** Sponsored entitlement availability without considering a personal credential. */
export function resolveSponsorshipSource(
  state: CredentialResolutionState,
): SponsorshipResolution {
  if (!state.providerEnabled) return { eligible: false, reason: "provider_disabled" };
  if (!state.usagePolicyEnabled) {
    return { eligible: false, reason: "usage_policy_disabled" };
  }
  if (!state.sponsoredEnabled) return { eligible: false, reason: "sponsored_disabled" };
  if (!state.sponsorGrantActive) {
    return { eligible: false, reason: "sponsorship_not_active" };
  }
  if (!state.sponsoredCredentialConfigured) {
    return { eligible: false, reason: "sponsored_credential_unavailable" };
  }
  return { eligible: true, reason: null };
}

export interface ProviderKeyValidationResult {
  readonly ok: boolean;
  readonly message?: string;
}

const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;

/**
 * Provider-specific bounds (no network call, no prefix assumption that could
 * reject valid provider keys). Exa keys are bounded at 256 characters and Groq
 * keys at 512; both must be printable ASCII without whitespace.
 */
export function validateApiKeyForProvider(
  provider: Provider,
  rawKey: string,
): ProviderKeyValidationResult {
  const key = rawKey.trim();
  const max = provider === "exa" ? 256 : 512;
  if (key.length < 8) {
    return { ok: false, message: "API key must be at least 8 characters." };
  }
  if (key.length > max) {
    return { ok: false, message: `API key must be at most ${max} characters.` };
  }
  if (!PRINTABLE_ASCII.test(key)) {
    return {
      ok: false,
      message: "API key must contain printable ASCII characters without whitespace.",
    };
  }
  return { ok: true };
}

/** Masked suffix is the last four characters of a validated key. */
export function maskApiKeySuffix(key: string): string {
  const trimmed = key.trim();
  return trimmed.slice(-4);
}

/**
 * Recommended credential source for a requested provider mode. A request for
 * sponsored mode never substitutes a personal credential; a byok request
 * requires a configured personal credential. Resolution/authorization for the
 * actual provider call remains the authoritative DB/worker path.
 */
export function validateRequestedProviderMode(
  state: CredentialResolutionState,
  requested: ProviderMode,
): CredentialResolution {
  if (requested === "byok") {
    if (!state.providerEnabled) return unavailable("provider_disabled");
    if (!state.usagePolicyEnabled) return unavailable("usage_policy_disabled");
    if (!state.personalConfigured) {
      return unavailable("personal_credential_unavailable");
    }
    return { available: true, source: "personal", reason: null };
  }
  return resolveCredentialSource({
    ...state,
    personalConfigured: false,
  });
}
