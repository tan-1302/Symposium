import type { SupabaseClient, User } from "@supabase/supabase-js";

import { parseContract, SymposiumError } from "@/domain/contracts";
import {
  emailSchema,
  profileSchema,
  type LoginInput,
  type PasswordUpdateInput,
  type Profile,
  type RegisterInput,
  type SessionContext,
  type UpdateProfileInput,
  type VerifyEmailInput,
} from "@/domain/identity";
import { toSymposiumError } from "@/server/database/errors";
import { toIsoDate } from "@/server/database/mappers";

import { authErrorToSymposiumError } from "./errors";
import { ensureAccountProvisioned } from "./provisioning";
import { buildAuthCallbackUrl } from "./redirect";

export const DEFAULT_POST_AUTH_PATH = "/playground";
export const RESET_PASSWORD_PATH = "/reset-password";

export type RegisterOutcome =
  | { readonly status: "verification_required" }
  | { readonly status: "authenticated"; readonly context: SessionContext };

export interface AuthServiceOptions {
  readonly supabase: SupabaseClient;
  readonly appOrigin: string;
}

interface ProfileRow {
  readonly user_id: string;
  readonly username: string;
  readonly bio: string;
  readonly avatar_path: string | null;
  readonly version: number;
  readonly created_at: string;
  readonly updated_at: string;
}

function profileFromRow(user: User, row: ProfileRow): Profile {
  const email = parseContract(emailSchema, user.email ?? "", "email");
  return parseContract(
    profileSchema,
    {
      userId: row.user_id,
      email,
      username: row.username,
      bio: row.bio,
      avatarPath: row.avatar_path,
      version: row.version,
      createdAt: toIsoDate(row.created_at),
      updatedAt: toIsoDate(row.updated_at),
    },
    "profile",
  );
}

/** Supabase Auth operations exposed through the server API routes. */
export class AuthService {
  private readonly supabase: SupabaseClient;
  private readonly appOrigin: string;

  constructor(options: AuthServiceOptions) {
    this.supabase = options.supabase;
    this.appOrigin = options.appOrigin;
  }

  private callbackUrl(nextPath: string): string {
    return buildAuthCallbackUrl(this.appOrigin, nextPath);
  }

  private async verifiedUser(): Promise<User> {
    const { data, error } = await this.supabase.auth.getUser();
    if (error || !data.user) {
      throw new SymposiumError(
        "unauthenticated",
        "Your session is no longer valid. Sign in again.",
      );
    }
    return data.user;
  }

  async requireSessionContext(): Promise<SessionContext> {
    const user = await this.verifiedUser();
    return ensureAccountProvisioned(this.supabase, user);
  }

  async register(input: RegisterInput): Promise<RegisterOutcome> {
    const workspaceName =
      input.workspaceName ?? `${input.username}'s private workspace`;

    const { data, error } = await this.supabase.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { username: input.username, workspace_name: workspaceName },
        emailRedirectTo: this.callbackUrl(DEFAULT_POST_AUTH_PATH),
      },
    });

    if (error) {
      const code = (error.code ?? "").toLowerCase();
      // Do not reveal whether an email is already registered.
      if (code === "user_already_exists" || code === "email_exists") {
        return { status: "verification_required" };
      }
      throw authErrorToSymposiumError(error);
    }

    if (data.session && data.user) {
      const context = await ensureAccountProvisioned(this.supabase, data.user);
      return { status: "authenticated", context };
    }

    return { status: "verification_required" };
  }

  async login(input: LoginInput): Promise<SessionContext> {
    const { data, error } = await this.supabase.auth.signInWithPassword({
      email: input.email,
      password: input.password,
    });
    if (error) throw authErrorToSymposiumError(error);
    if (!data.user) {
      throw new SymposiumError("unauthenticated", "Invalid email or password.");
    }
    return ensureAccountProvisioned(this.supabase, data.user);
  }

  async logout(): Promise<void> {
    const { error } = await this.supabase.auth.signOut({ scope: "local" });
    if (!error) return;
    const mapped = authErrorToSymposiumError(error);
    if (mapped.code === "unauthenticated") return;
    throw mapped;
  }

  async requestPasswordReset(email: string): Promise<void> {
    const { error } = await this.supabase.auth.resetPasswordForEmail(
      parseContract(emailSchema, email, "email"),
      { redirectTo: this.callbackUrl(RESET_PASSWORD_PATH) },
    );
    if (!error) return;
    const mapped = authErrorToSymposiumError(error);
    // Avoid account enumeration for per-address outcomes; surface operational
    // failures only.
    if (mapped.code === "rate_limited" || mapped.code === "transient") {
      throw mapped;
    }
  }

  async resendVerification(email: string): Promise<void> {
    const { error } = await this.supabase.auth.resend({
      type: "signup",
      email: parseContract(emailSchema, email, "email"),
      options: { emailRedirectTo: this.callbackUrl(DEFAULT_POST_AUTH_PATH) },
    });
    if (!error) return;
    const mapped = authErrorToSymposiumError(error);
    if (mapped.code === "rate_limited" || mapped.code === "transient") {
      throw mapped;
    }
  }

  async verifyEmailOtp(input: VerifyEmailInput): Promise<SessionContext> {
    const { data, error } = await this.supabase.auth.verifyOtp({
      email: input.email,
      token: input.token,
      type: "email",
    });
    if (error) throw authErrorToSymposiumError(error);
    if (!data.user) {
      throw new SymposiumError(
        "validation",
        "The verification code or link is invalid or has expired.",
      );
    }
    return ensureAccountProvisioned(this.supabase, data.user);
  }

  async exchangeCode(code: string): Promise<SessionContext> {
    const { data, error } = await this.supabase.auth.exchangeCodeForSession(code);
    if (error) throw authErrorToSymposiumError(error);
    const user = data.user ?? data.session?.user ?? null;
    if (!user) {
      throw new SymposiumError(
        "validation",
        "The verification code or link is invalid or has expired.",
      );
    }
    return ensureAccountProvisioned(this.supabase, user);
  }

  async verifyTokenHash(
    tokenHash: string,
    type: "signup" | "recovery" | "email",
  ): Promise<SessionContext> {
    const { data, error } = await this.supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type,
    });
    if (error) throw authErrorToSymposiumError(error);
    if (!data.user) {
      throw new SymposiumError(
        "validation",
        "The verification code or link is invalid or has expired.",
      );
    }
    return ensureAccountProvisioned(this.supabase, data.user);
  }

  async refresh(): Promise<SessionContext> {
    const { data, error } = await this.supabase.auth.refreshSession();
    if (error) {
      const mapped = authErrorToSymposiumError(error);
      if (mapped.code === "rate_limited" || mapped.code === "transient") {
        throw mapped;
      }
      throw new SymposiumError(
        "unauthenticated",
        "Your session is no longer valid. Sign in again.",
      );
    }
    const user = data.user ?? data.session?.user ?? null;
    if (!user) {
      throw new SymposiumError(
        "unauthenticated",
        "Your session is no longer valid. Sign in again.",
      );
    }
    return ensureAccountProvisioned(this.supabase, user);
  }

  async changePassword(input: PasswordUpdateInput): Promise<void> {
    await this.verifiedUser();
    const { error } = await this.supabase.auth.updateUser({
      password: input.password,
    });
    if (error) throw authErrorToSymposiumError(error);
  }

  async getProfile(): Promise<Profile> {
    const context = await this.requireSessionContext();
    return context.profile;
  }

  async updateProfile(input: UpdateProfileInput): Promise<Profile> {
    const user = await this.verifiedUser();
    const patch: Record<string, string | null> = {};
    if (input.username !== undefined) patch.username = input.username;
    if (input.bio !== undefined) patch.bio = input.bio;
    if (input.avatarPath !== undefined) patch.avatar_path = input.avatarPath;

    const { data, error } = await this.supabase
      .from("profiles")
      .update(patch)
      .eq("user_id", user.id)
      .eq("version", input.expectedVersion)
      .select("user_id, username, bio, avatar_path, version, created_at, updated_at")
      .maybeSingle();

    if (error) throw toSymposiumError(error);

    if (!data) {
      const current = await this.supabase
        .from("profiles")
        .select("version")
        .eq("user_id", user.id)
        .maybeSingle();
      if (current.error) throw toSymposiumError(current.error);
      if (!current.data) {
        throw new SymposiumError("not_found", "The requested record was not found.");
      }
      throw new SymposiumError(
        "conflict",
        "This profile changed since it was loaded. Reload and try again.",
      );
    }

    return profileFromRow(user, data as ProfileRow);
  }
}
