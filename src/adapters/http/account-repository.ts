"use client";

import { z } from "zod";

import {
  parseContract,
  SymposiumError,
  type UUID,
} from "@/domain/contracts";
import {
  credentialProviderInputSchema,
  setCredentialInputSchema,
  updateUserProfileInputSchema,
  updateUserSettingsInputSchema,
  type CredentialProviderInput,
  type SetCredentialInput,
  type UpdateUserProfileInput,
  type UpdateUserSettingsInput,
} from "@/domain/account";
import {
  updateProfileInputSchema,
  type Profile,
} from "@/domain/identity";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { HttpClient } from "@/adapters/http/http-client";
import {
  backendAvailabilityListSchema,
  backendCredentialListSchema,
  backendCredentialRemovedSchema,
  backendCredentialSavedSchema,
  backendCredentialTestSchema,
  backendProfileSchema,
  backendProfileStatisticsSchema,
  backendSettingsEnvelopeSchema,
  backendSponsorshipSchema,
  backendUsageSchema,
} from "@/adapters/http/contracts";
import {
  buildBackendSettingsPatch,
  credentialStatusFromRemoved,
  credentialStatusFromSaved,
  toApiUsageSummary,
  toCredentialList,
  toCredentialTestResult,
  toProfileStats,
  toUserProfile,
  toUserSettings,
  unsupportedOperation,
} from "@/adapters/http/mappers";

const backendSettingsPatchRequestSchema = z
  .object({
    expectedVersion: z.number().int().positive(),
    appearance: z.object({ theme: z.enum(["obsidian", "pearl", "sand"]) }).strict().optional(),
    locale: z.string().min(2).max(35).optional(),
    generation: z
      .object({ defaultProviderMode: z.enum(["byok", "sponsored"]).optional() })
      .strict()
      .optional(),
    notifications: z.object({ weeklyDigest: z.boolean().optional() }).strict().optional(),
  })
  .strict();

const credentialSaveBodySchema = z.object({ apiKey: z.string().min(8).max(512) }).strict();
const credentialTestBodySchema = z.object({}).strict();

export interface HttpAccountRepositoryOptions {
  readonly client: HttpClient;
  readonly userId: UUID;
  readonly workspaceId: UUID;
  readonly now?: () => string;
}

export class HttpAccountRepository implements AccountServiceApi {
  readonly scope: { readonly userId: UUID; readonly workspaceId: UUID };
  private readonly client: HttpClient;
  private readonly now: () => string;

  constructor(options: HttpAccountRepositoryOptions) {
    this.client = options.client;
    this.now = options.now ?? (() => new Date().toISOString());
    this.scope = {
      userId: options.userId,
      workspaceId: options.workspaceId,
    };
  }

  async getProfile(signal?: AbortSignal) {
    const profile = await this.client.get("/profile", backendProfileSchema, {
      signal,
    });
    return toUserProfile(profile);
  }

  async updateProfile(input: UpdateUserProfileInput) {
    const parsed = parseContract(
      updateUserProfileInputSchema,
      input,
      "profile update",
    );
    const current = await this.getProfile();
    if (
      parsed.displayName !== undefined &&
      parsed.displayName !== current.displayName
    ) {
      throw unsupportedOperation(
        "Display-name editing",
        "The accepted BE-02/BE-06 profile DTO exposes username, bio and avatarPath only; displayName remains a read projection of username.",
      );
    }
    const backendFields: {
      expectedVersion: number;
      username?: string;
      bio?: string;
      avatarPath?: Profile["avatarPath"];
    } = { expectedVersion: parsed.expectedVersion };
    if (parsed.username !== undefined) backendFields.username = parsed.username;
    if (parsed.bio !== undefined) backendFields.bio = parsed.bio;
    if (parsed.avatarPath !== undefined) {
      backendFields.avatarPath = parsed.avatarPath;
    }
    const hasBackendEditableField =
      backendFields.username !== undefined ||
      backendFields.bio !== undefined ||
      backendFields.avatarPath !== undefined;
    if (!hasBackendEditableField) {
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The profile changed since it was loaded. Reload the latest version before saving.",
        );
      }
      return current;
    }
    const body = parseContract(
      updateProfileInputSchema,
      backendFields,
      "profile update",
    );
    const updated = await this.client.request("/profile", {
      method: "PATCH",
      body,
      bodySchema: updateProfileInputSchema,
      responseSchema: backendProfileSchema,
    });
    return toUserProfile(updated);
  }

  async getStats(signal?: AbortSignal) {
    const stats = await this.client.get(
      "/profile/statistics",
      backendProfileStatisticsSchema,
      { signal },
    );
    return toProfileStats(stats);
  }

  async getSettings(signal?: AbortSignal) {
    const envelope = await this.client.get(
      "/settings",
      backendSettingsEnvelopeSchema,
      { signal },
    );
    return toUserSettings(this.scope.userId, envelope);
  }

  async updateSettings(input: UpdateUserSettingsInput) {
    const parsed = parseContract(
      updateUserSettingsInputSchema,
      input,
      "settings update",
    );
    const current = await this.getSettings();
    const patch = buildBackendSettingsPatch(
      current,
      parsed.expectedVersion,
      parsed.preferences,
    );
    if (!patch) {
      if (current.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "Settings changed since they were loaded. Reload the latest version before saving.",
        );
      }
      return current;
    }
    const body = parseContract(
      backendSettingsPatchRequestSchema,
      patch,
      "settings patch",
    );
    const updated = await this.client.request("/settings", {
      method: "PATCH",
      body,
      bodySchema: backendSettingsPatchRequestSchema,
      responseSchema: backendSettingsEnvelopeSchema,
    });
    return toUserSettings(this.scope.userId, updated);
  }

  async listCredentials(signal?: AbortSignal) {
    const [credentialList, availability] = await Promise.all([
      this.client.get("/credentials", backendCredentialListSchema, { signal }),
      this.client.get(
        "/credentials/availability",
        backendAvailabilityListSchema,
        { signal },
      ),
    ]);
    return toCredentialList(credentialList.items, availability.items);
  }

  async setCredential(input: SetCredentialInput) {
    const parsed = parseContract(
      setCredentialInputSchema,
      input,
      "credential submission",
    );
    const body = parseContract(
      credentialSaveBodySchema,
      { apiKey: parsed.apiKey },
      "credential submission",
    );
    const saved = await this.client.request(
      `/credentials/${encodeURIComponent(parsed.provider)}`,
      {
        method: "PUT",
        body,
        bodySchema: credentialSaveBodySchema,
        responseSchema: backendCredentialSavedSchema,
      },
    );
    return credentialStatusFromSaved(saved);
  }

  async removeCredential(input: CredentialProviderInput) {
    const parsed = parseContract(
      credentialProviderInputSchema,
      input,
      "credential provider",
    );
    const removed = await this.client.request(
      `/credentials/${encodeURIComponent(parsed.provider)}`,
      {
        method: "DELETE",
        responseSchema: backendCredentialRemovedSchema,
      },
    );
    return credentialStatusFromRemoved(removed);
  }

  async testCredential(input: CredentialProviderInput) {
    const parsed = parseContract(
      credentialProviderInputSchema,
      input,
      "credential provider",
    );
    const body = parseContract(credentialTestBodySchema, {}, "credential test");
    const result = await this.client.request(
      `/credentials/${encodeURIComponent(parsed.provider)}/test`,
      {
        method: "POST",
        body,
        bodySchema: credentialTestBodySchema,
        responseSchema: backendCredentialTestSchema,
      },
    );
    return toCredentialTestResult(parsed.provider, result, this.now());
  }

  async getUsageSummary(signal?: AbortSignal) {
    const [usage, sponsorship, availability] = await Promise.all([
      this.client.get("/usage", backendUsageSchema, { signal }),
      this.client.get("/sponsorship", backendSponsorshipSchema, { signal }),
      this.client.get(
        "/credentials/availability",
        backendAvailabilityListSchema,
        { signal },
      ),
    ]);
    return toApiUsageSummary({
      usage,
      sponsorship,
      availability: availability.items,
    });
  }

  async getExportPreview(): Promise<never> {
    throw unsupportedOperation(
      "Account data export preview",
      "The accepted BE-06 handoff defines no server-authorized export endpoint; export must not be emulated client-side.",
    );
  }
}
