/**
 * Server-side profile settings, statistics, sponsorship and usage projection.
 * All data is derived from the authenticated actor's own account/workspace by
 * database RPCs; no client-supplied user/workspace ids are accepted.
 */
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import {
  applySettingsPatch,
  mergeStoredSettings,
  profileStatisticsSchema,
  settingsEnvelopeSchema,
  sponsorshipSchema,
  usageSummarySchema,
  type ProfileStatistics,
  type SettingsEnvelope,
  type SettingsPatch,
  type Sponsorship,
  type UsageSummary,
} from "@/domain/account";
import { isoDateSchema, SymposiumError, versionSchema } from "@/domain/contracts";
import { assertServerOnly } from "@/server/config";

import { callAccountRpc } from "./rpc";

const settingsRowSchema = z
  .object({
    version: versionSchema,
    preferences: z.unknown(),
    updatedAt: isoDateSchema,
  })
  .strict();

function toEnvelope(row: z.infer<typeof settingsRowSchema>): SettingsEnvelope {
  let settings;
  try {
    settings = mergeStoredSettings(row.preferences);
  } catch {
    throw new SymposiumError("internal", "Stored settings could not be read.");
  }
  return settingsEnvelopeSchema.parse({
    version: row.version,
    settings,
    updatedAt: row.updatedAt,
  });
}

export class ProfileService {
  constructor(private readonly options: { readonly supabase: SupabaseClient }) {
    assertServerOnly("ProfileService");
  }

  async getSettings(): Promise<SettingsEnvelope> {
    const row = await callAccountRpc(
      this.options.supabase,
      "get_settings",
      {},
      settingsRowSchema,
      "settings",
    );
    return toEnvelope(row);
  }

  async updateSettings(input: SettingsPatch): Promise<SettingsEnvelope> {
    const current = await this.getSettings();
    const merged = applySettingsPatch(current.settings, input);
    const row = await callAccountRpc(
      this.options.supabase,
      "update_settings",
      {
        p_expected_version: input.expectedVersion,
        p_preferences: merged,
      },
      settingsRowSchema,
      "settings",
    );
    return toEnvelope(row);
  }

  async getStatistics(): Promise<ProfileStatistics> {
    return callAccountRpc(
      this.options.supabase,
      "get_profile_statistics",
      {},
      profileStatisticsSchema,
      "profile statistics",
    );
  }

  async getSponsorship(): Promise<Sponsorship> {
    return callAccountRpc(
      this.options.supabase,
      "get_sponsorship",
      {},
      sponsorshipSchema,
      "sponsorship",
    );
  }

  async getUsage(): Promise<UsageSummary> {
    return callAccountRpc(
      this.options.supabase,
      "get_usage",
      {},
      usageSummarySchema,
      "usage",
    );
  }
}

export { toEnvelope as settingsRowToEnvelope };
