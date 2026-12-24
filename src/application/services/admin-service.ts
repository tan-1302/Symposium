import type {
  AdminAuditList,
  AdminJobList,
  AdminOverview,
  AdminProviderCredentialInput,
  AdminProviderCredentialRemoveInput,
  AdminProviderTestInput,
  AdminProviderTestResult,
  AdminProviderToggleInput,
  AdminSetUserStatusInput,
  AdminUserList,
  BackendAdminAuditCursorPage,
  BackendAdminHealth,
  BackendAdminJobs,
  BackendAdminProviderSettings,
  BackendAdminSettingsPatch,
  BackendAdminSponsorCursorPage,
  BackendAdminSponsorGrant,
  BackendAdminUsage,
  BackendAdminUsagePolicyCursorPage,
  BackendAdminUsagePolicyRow,
  BackendAdminUsagePolicyUpsert,
  BackendAdminUserCursorPage,
  BackendAdminUserCursorQuery,
  ProviderConfig,
  SponsorshipChangeInput,
  UpdateUsagePolicyInput,
  UsagePolicy,
} from "@/domain/admin";
import type { SponsorGrant } from "@/domain/account";

export interface AdminNativeServiceApi {
  listUsersCursor(
    query?: BackendAdminUserCursorQuery,
    signal?: AbortSignal,
  ): Promise<BackendAdminUserCursorPage>;
  listSponsorGrants(
    query?: {
      readonly userId?: string;
      readonly provider?: "exa" | "groq";
      readonly limit?: number;
      readonly cursor?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<BackendAdminSponsorCursorPage>;
  listUsagePolicies(
    query?: { readonly limit?: number; readonly cursor?: string | null },
    signal?: AbortSignal,
  ): Promise<BackendAdminUsagePolicyCursorPage>;
  upsertUsagePolicy(
    input: BackendAdminUsagePolicyUpsert,
  ): Promise<BackendAdminUsagePolicyRow>;
  listAuditCursor(
    query?: {
      readonly action?: string;
      readonly targetType?: string;
      readonly actorId?: string;
      readonly limit?: number;
      readonly cursor?: string | null;
    },
    signal?: AbortSignal,
  ): Promise<BackendAdminAuditCursorPage>;
  getHealth(signal?: AbortSignal): Promise<BackendAdminHealth>;
  getUsage(signal?: AbortSignal): Promise<BackendAdminUsage>;
  getJobs(signal?: AbortSignal): Promise<BackendAdminJobs>;
  getSettings(signal?: AbortSignal): Promise<BackendAdminProviderSettings>;
  updateSettings(
    input: BackendAdminSettingsPatch,
  ): Promise<BackendAdminProviderSettings>;
  getSponsorGrant(
    userId: string,
    provider: "exa" | "groq",
    signal?: AbortSignal,
  ): Promise<BackendAdminSponsorGrant | null>;
}

export interface AdminAuditQuery {
  readonly action?: string;
  readonly actorId?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface AdminUsersQuery {
  readonly q?: string;
  readonly status?: "all" | "active" | "disabled";
  readonly sponsorship?: "all" | "sponsored" | "unsponsored";
  readonly limit?: number;
  readonly offset?: number;
}

export interface AdminJobsQuery {
  readonly state?: string;
  readonly operation?: string;
  readonly limit?: number;
  readonly offset?: number;
}

export interface AdminIdentity {
  readonly userId: string;
  readonly platformRole: "admin" | "user";
  readonly status: "active" | "disabled";
}

/**
 * FE-11 administrative service boundary. Implementations must verify the
 * persisted actor role on every call (never trust a client-supplied flag) and
 * return only redacted, safe projections.
 */
export interface AdminServiceApi {
  readonly actor?: AdminIdentity;
  /** BE-06 cursor/operation endpoints; present for the HTTP adapter. */
  readonly native?: AdminNativeServiceApi;
  getOverview(signal?: AbortSignal): Promise<AdminOverview>;
  listUsers(query?: AdminUsersQuery, signal?: AbortSignal): Promise<AdminUserList>;
  setUserStatus(input: AdminSetUserStatusInput): Promise<AdminUserList["items"][number]>;
  getProviderConfigs(signal?: AbortSignal): Promise<ProviderConfig[]>;
  setProviderEnabled(input: AdminProviderToggleInput): Promise<ProviderConfig>;
  setSponsoredCredential(
    input: AdminProviderCredentialInput,
  ): Promise<ProviderConfig>;
  removeSponsoredCredential(
    input: AdminProviderCredentialRemoveInput,
  ): Promise<ProviderConfig>;
  testSponsoredCredential(
    input: AdminProviderTestInput,
  ): Promise<AdminProviderTestResult>;
  setSponsorship(input: SponsorshipChangeInput): Promise<SponsorGrant>;
  getUsagePolicy(signal?: AbortSignal): Promise<UsagePolicy>;
  updateUsagePolicy(input: UpdateUsagePolicyInput): Promise<UsagePolicy>;
  listAudit(query?: AdminAuditQuery, signal?: AbortSignal): Promise<AdminAuditList>;
  listJobs(query?: AdminJobsQuery, signal?: AbortSignal): Promise<AdminJobList>;
}
