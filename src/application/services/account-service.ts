import type { UUID } from "@/domain/contracts";
import type {
  AccountExportPreview,
  CredentialList,
  CredentialProviderInput,
  CredentialStatus,
  CredentialTestResult,
  ProfileStats,
  SetCredentialInput,
  UpdateUserProfileInput,
  UpdateUserSettingsInput,
  UserProfile,
  UserSettings,
  AccountUsageSummary,
} from "@/domain/account";

/**
 * FE-10 personal account service boundary. Every operation is scoped to the
 * authenticated session actor; implementations must reject cross-account and
 * cross-workspace access. Credential inputs are write-only and must never be
 * persisted, cached or returned in any form.
 */
export interface AccountServiceApi {
  getProfile(signal?: AbortSignal): Promise<UserProfile>;
  updateProfile(input: UpdateUserProfileInput): Promise<UserProfile>;
  getStats(signal?: AbortSignal): Promise<ProfileStats>;
  getSettings(signal?: AbortSignal): Promise<UserSettings>;
  updateSettings(input: UpdateUserSettingsInput): Promise<UserSettings>;
  listCredentials(signal?: AbortSignal): Promise<CredentialList>;
  setCredential(input: SetCredentialInput): Promise<CredentialStatus>;
  removeCredential(input: CredentialProviderInput): Promise<CredentialStatus>;
  testCredential(input: CredentialProviderInput): Promise<CredentialTestResult>;
  getUsageSummary(signal?: AbortSignal): Promise<AccountUsageSummary>;
  getExportPreview(signal?: AbortSignal): Promise<AccountExportPreview>;
  /**
   * Capability probe used by admin/user tests: returns the actor scope this
   * service was constructed for without exposing credentials or private data.
   */
  readonly scope?: { readonly userId: UUID; readonly workspaceId: UUID };
}
