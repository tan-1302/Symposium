import type { AppSession } from "@/domain/identity";
import type {
  LoginInput,
  PasswordUpdateInput,
  RegisterInput,
  VerifyEmailInput,
} from "@/domain/identity";
import type {
  Account,
  AuthState,
  PasswordResetResult,
  UserProfile,
} from "@/domain/account";

export interface AuthResult {
  readonly session: AppSession;
  readonly account: Account;
  readonly profile: UserProfile;
}

export type RegisterOutcome =
  | AuthResult
  | { readonly status: "verification_required" };

export function isVerificationRequired(
  outcome: RegisterOutcome,
): outcome is { readonly status: "verification_required" } {
  return "status" in outcome && outcome.status === "verification_required";
}

export interface PasswordResetInput {
  readonly email: string;
}

/**
 * FE-11 mock authentication boundary. Fake identities only: no passwords or
 * tokens are stored, and password reset reports honestly that no email is sent.
 * The API runtime implements optional real verification/password methods.
 */
export interface AuthServiceApi {
  /** Live synchronous auth state for route guards across suspended routes. */
  getState(): AuthState;
  /**
   * Re-reads persisted account status and reconciles the mock session.
   * Disabled accounts transition to the expired state and must sign in again
   * after re-enablement.
   */
  refreshAuthorization(): Promise<AuthState>;
  listDemoAccounts(signal?: AbortSignal): Promise<Account[]>;
  signIn(input: LoginInput): Promise<AuthResult>;
  register(input: RegisterInput): Promise<RegisterOutcome>;
  signOut(): Promise<void>;
  expireSession(): Promise<void>;
  requestPasswordReset(input: PasswordResetInput): Promise<PasswordResetResult>;
  verifyEmail?(input: VerifyEmailInput): Promise<AuthResult>;
  resendVerification?(input: { readonly email: string }): Promise<void>;
  updatePassword?(input: PasswordUpdateInput): Promise<void>;
}
