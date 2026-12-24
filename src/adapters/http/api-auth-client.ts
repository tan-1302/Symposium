"use client";

import { z } from "zod";

import {
  SymposiumError,
  parseContract,
} from "@/domain/contracts";
import type { AuthState } from "@/domain/account";
import type {
  AppSession,
  LoginInput,
  PasswordUpdateInput,
  RegisterInput,
  SessionContext,
  VerifyEmailInput,
} from "@/domain/identity";
import {
  loginInputSchema,
  passwordResetInputSchema,
  passwordUpdateInputSchema,
  registerInputSchema,
  resendVerificationInputSchema,
  verifyEmailInputSchema,
} from "@/domain/identity";
import {
  backendAcceptedSchema,
  backendLogoutSchema,
  backendPasswordUpdatedSchema,
  backendRegisterAcceptedSchema,
  backendSessionContextSchema,
} from "@/adapters/http/contracts";
import type { HttpClient } from "@/adapters/http/http-client";
import {
  toAccountFromSession,
  toUserProfile,
  unsupportedOperation,
} from "@/adapters/http/mappers";
import type {
  AuthResult,
  AuthServiceApi,
  PasswordResetInput,
  RegisterOutcome,
} from "@/application/services/auth-service";

const AUTH_CHANNEL = "symposium.api.auth.v1";
const TAB_ID =
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `api-tab-${Math.random().toString(36).slice(2)}`;

const LOADING_AUTH_STATE: AuthState = { status: "loading", account: null };
const GUEST_SESSION: AppSession = {
  userId: "00000000-0000-4000-8000-000000000000",
  workspaceId: "00000000-0000-4000-8000-000000000001",
  role: "owner",
  displayName: "Signed out",
  workspaceName: "Signed out",
};

const registerResponseSchema = z.union([
  backendSessionContextSchema,
  backendRegisterAcceptedSchema,
]);
const unknownResponseSchema = z.unknown();

function sameAuthState(left: AuthState, right: AuthState): boolean {
  if (left.status !== right.status) return false;
  if (left.account === null || right.account === null) {
    return left.account === right.account;
  }
  return JSON.stringify(left.account) === JSON.stringify(right.account);
}

function sameSession(
  left: AppSession | null,
  right: AppSession | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.userId === right.userId &&
    left.workspaceId === right.workspaceId &&
    left.role === right.role &&
    left.displayName === right.displayName &&
    left.workspaceName === right.workspaceName
  );
}

export interface ApiAuthClientOptions {
  readonly client: HttpClient;
  readonly now?: () => string;
}

interface BroadcastAuthMessage {
  readonly kind: "auth-changed";
  readonly senderId: string;
}

/**
 * Real Supabase-auth session controller for the HTTP runtime.
 *
 * Cookies are HttpOnly and managed exclusively by the server routes. This
 * client stores no tokens, roles or account status in browser storage. The
 * admin platform role is derived from a server-authorized probe (403 => user,
 * 200 => admin), never from client flags; every admin endpoint independently
 * re-authorizes server-side.
 */
export class ApiAuthClient implements AuthServiceApi {
  private readonly client: HttpClient;
  private readonly now: () => string;
  private readonly authListeners = new Set<() => void>();
  private readonly scopeListeners = new Set<() => void>();
  private authState: AuthState = LOADING_AUTH_STATE;
  private session: AppSession | null = null;
  private sessionEpoch = 0;
  private initializePromise: Promise<void> | null = null;
  private channel: BroadcastChannel | null = null;

  constructor(options: ApiAuthClientOptions) {
    this.client = options.client;
    this.now = options.now ?? (() => new Date().toISOString());
  }

  getState = (): AuthState => this.authState;

  getAuthSnapshot = (): AuthState => this.authState;

  getAuthServerSnapshot = (): AuthState => LOADING_AUTH_STATE;

  subscribeAuth = (listener: () => void): (() => void) => {
    this.authListeners.add(listener);
    return () => this.authListeners.delete(listener);
  };

  getSnapshot = (): AppSession => this.session ?? GUEST_SESSION;

  getServerSnapshot = (): AppSession => GUEST_SESSION;

  subscribe = (listener: () => void): (() => void) => {
    this.scopeListeners.add(listener);
    return () => this.scopeListeners.delete(listener);
  };

  getSessionEpoch(): number {
    return this.sessionEpoch;
  }

  isSessionActive(session: AppSession, epoch: number): boolean {
    const state = this.authState;
    return (
      state.status === "authenticated" &&
      epoch === this.sessionEpoch &&
      state.account.userId === session.userId &&
      state.account.workspaceId === session.workspaceId
    );
  }

  private notifyAuth(): void {
    for (const listener of this.authListeners) listener();
  }

  private notifyScope(): void {
    for (const listener of this.scopeListeners) listener();
  }

  private ensureChannel(): void {
    if (
      typeof window === "undefined" ||
      typeof BroadcastChannel === "undefined" ||
      this.channel
    ) {
      return;
    }
    try {
      this.channel = new BroadcastChannel(AUTH_CHANNEL);
      this.channel.onmessage = (event: MessageEvent) => {
        const data = event.data as Partial<BroadcastAuthMessage> | null;
        if (data?.kind !== "auth-changed" || data.senderId === TAB_ID) {
          return;
        }
        void this.refreshAuthorization().catch(() => undefined);
      };
    } catch {
      // Cross-tab notification is best-effort; server cookies remain source.
    }
  }

  private broadcastAuthChange(): void {
    this.ensureChannel();
    try {
      this.channel?.postMessage({
        kind: "auth-changed",
        senderId: TAB_ID,
      } satisfies BroadcastAuthMessage);
    } catch {
      // Best effort only; never store auth data in browser storage.
    }
  }

  private setAuthState(next: AuthState, nextSession: AppSession | null): void {
    const previousAuth = this.authState;
    const previousSession = this.session;
    const authChanged = !sameAuthState(previousAuth, next);
    const sessionChanged = !sameSession(previousSession, nextSession);
    if (!authChanged && !sessionChanged) return;

    const previousScope =
      previousAuth.status === "authenticated" && previousSession
        ? `${previousSession.userId}:${previousSession.workspaceId}`
        : null;
    const nextScope =
      next.status === "authenticated" && nextSession
        ? `${nextSession.userId}:${nextSession.workspaceId}`
        : null;
    const invalidatesEpoch =
      previousScope !== nextScope ||
      (next.status === "expired" && previousAuth.status !== "expired");
    if (invalidatesEpoch) {
      this.sessionEpoch += 1;
    }
    this.authState = next;
    this.session = nextSession;
    if (sessionChanged || invalidatesEpoch) this.notifyScope();
    if (authChanged) this.notifyAuth();
  }

  private async probePlatformRole(): Promise<"admin" | "user"> {
    try {
      await this.client.get("/admin/settings", unknownResponseSchema, {
        handleUnauthenticated: false,
        retry: "none",
      });
      return "admin";
    } catch (error) {
      // 403 is the server-authorized regular-user result. Any other failure
      // falls back to the non-privileged UI projection; admin routes still
      // enforce authorization server-side.
      if (error instanceof SymposiumError && error.code === "forbidden") {
        return "user";
      }
      return "user";
    }
  }

  private async applySessionContext(
    context: SessionContext,
    broadcast: boolean,
  ): Promise<AuthResult> {
    const platformRole = await this.probePlatformRole();
    const profile = toUserProfile(context.profile);
    const account = toAccountFromSession(context, platformRole);
    const changed =
      this.authState.status !== "authenticated" ||
      this.authState.account.userId !== account.userId ||
      this.authState.account.workspaceId !== account.workspaceId;
    this.setAuthState(
      { status: "authenticated", account },
      context.session,
    );
    if (changed && broadcast) this.broadcastAuthChange();
    return {
      session: context.session,
      account,
      profile,
    };
  }

  private expireFromActive(): void {
    const previousAccount =
      this.authState.status === "authenticated" ||
      this.authState.status === "expired"
        ? this.authState.account
        : null;
    this.setAuthState({ status: "expired", account: previousAccount }, null);
  }

  async initialize(): Promise<void> {
    if (!this.initializePromise) {
      this.initializePromise = (async () => {
        this.ensureChannel();
        try {
          await this.refreshInternal(true);
        } catch (error) {
          if (this.authState.status === "loading") {
            this.setAuthState({ status: "anonymous", account: null }, null);
          }
          throw error;
        }
      })().catch((error: unknown) => {
        // Allow a later query/login to retry after a transient startup failure.
        this.initializePromise = null;
        throw error;
      });
    }
    return this.initializePromise;
  }

  private async refreshInternal(initial: boolean): Promise<AuthState> {
    try {
      const context = await this.client.get(
        "/auth/session",
        backendSessionContextSchema,
        { handleUnauthenticated: false, retry: "none" },
      );
      await this.applySessionContext(context, false);
      return this.authState;
    } catch (error) {
      if (!(error instanceof SymposiumError) || error.code !== "unauthenticated") {
        if (initial && this.authState.status === "loading") {
          throw error;
        }
        throw error;
      }
    }

    // Access token cookie may have expired while a refresh cookie remains.
    try {
      const refreshed = await this.client.request("/auth/refresh", {
        method: "POST",
        responseSchema: backendSessionContextSchema,
        handleUnauthenticated: false,
        retry: "none",
      });
      await this.applySessionContext(refreshed, false);
      return this.authState;
    } catch (error) {
      if (error instanceof SymposiumError && error.code === "unauthenticated") {
        if (
          this.authState.status === "authenticated" ||
          this.authState.status === "expired"
        ) {
          this.expireFromActive();
        } else {
          this.setAuthState({ status: "anonymous", account: null }, null);
        }
        return this.authState;
      }
      if (initial && this.authState.status === "loading") {
        throw error;
      }
      return this.authState;
    }
  }

  async refreshAuthorization(): Promise<AuthState> {
    if (this.authState.status === "loading") {
      await this.initialize();
      return this.authState;
    }
    return this.refreshInternal(false);
  }

  /** Called by HttpClient on an authenticated endpoint 401 response. */
  handleUnauthenticated(error: SymposiumError): void {
    if (error.code !== "unauthenticated") return;
    if (this.authState.status === "authenticated") {
      this.expireFromActive();
      this.broadcastAuthChange();
    } else if (this.authState.status === "anonymous") {
      // Already anonymous; nothing to invalidate.
    }
  }

  async listDemoAccounts(): Promise<never[]> {
    // Demo identities are intentionally absent in API mode; no mock fallback.
    return [];
  }

  async signIn(input: LoginInput): Promise<AuthResult> {
    const parsed = parseContract(loginInputSchema, input, "sign in");
    const context = await this.client.request("/auth/login", {
      method: "POST",
      body: parsed,
      bodySchema: loginInputSchema,
      responseSchema: backendSessionContextSchema,
      handleUnauthenticated: false,
    });
    return this.applySessionContext(context, true);
  }

  async register(input: RegisterInput): Promise<RegisterOutcome> {
    const parsed = parseContract(registerInputSchema, input, "registration");
    const result = await this.client.request("/auth/register", {
      method: "POST",
      body: parsed,
      bodySchema: registerInputSchema,
      responseSchema: registerResponseSchema,
      handleUnauthenticated: false,
    });
    const accepted = backendRegisterAcceptedSchema.safeParse(result);
    if (accepted.success) {
      return { status: "verification_required" };
    }
    return this.applySessionContext(
      backendSessionContextSchema.parse(result),
      true,
    );
  }

  async signOut(): Promise<void> {
    try {
      await this.client.request("/auth/logout", {
        method: "POST",
        responseSchema: backendLogoutSchema,
        handleUnauthenticated: false,
      });
    } catch (error) {
      if (
        !(error instanceof SymposiumError) ||
        (error.code !== "unauthenticated" && error.code !== "forbidden")
      ) {
        throw error;
      }
    }
    this.setAuthState({ status: "anonymous", account: null }, null);
    this.broadcastAuthChange();
  }

  async expireSession(): Promise<void> {
    try {
      await this.client.request("/auth/logout", {
        method: "POST",
        responseSchema: backendLogoutSchema,
        handleUnauthenticated: false,
        retry: "none",
      });
    } catch {
      // Local expiry must still take effect if the server is unreachable.
    }
    this.expireFromActive();
    this.broadcastAuthChange();
  }

  async requestPasswordReset(
    input: PasswordResetInput,
  ): Promise<{ simulated: false; delivered: false; accepted: true; message: string }> {
    const parsed = parseContract(passwordResetInputSchema, input, "password reset");
    await this.client.request("/auth/password-reset", {
      method: "POST",
      body: parsed,
      bodySchema: passwordResetInputSchema,
      responseSchema: backendAcceptedSchema,
      handleUnauthenticated: false,
    });
    return {
      simulated: false,
      delivered: false,
      accepted: true,
      message:
        "If an account matches that email address, password recovery instructions will be sent.",
    };
  }

  async verifyEmail(input: VerifyEmailInput): Promise<AuthResult> {
    const parsed = parseContract(verifyEmailInputSchema, input, "email verification");
    const context = await this.client.request("/auth/verify-email", {
      method: "POST",
      body: parsed,
      bodySchema: verifyEmailInputSchema,
      responseSchema: backendSessionContextSchema,
      handleUnauthenticated: false,
    });
    return this.applySessionContext(context, true);
  }

  async resendVerification(input: { readonly email: string }): Promise<void> {
    const parsed = parseContract(
      resendVerificationInputSchema,
      input,
      "resend verification",
    );
    await this.client.request("/auth/resend-verification", {
      method: "POST",
      body: parsed,
      bodySchema: resendVerificationInputSchema,
      responseSchema: backendAcceptedSchema,
      handleUnauthenticated: false,
    });
  }

  async updatePassword(input: PasswordUpdateInput): Promise<void> {
    const parsed = parseContract(
      passwordUpdateInputSchema,
      input,
      "password update",
    );
    await this.client.request("/auth/password-update", {
      method: "POST",
      body: parsed,
      bodySchema: passwordUpdateInputSchema,
      responseSchema: backendPasswordUpdatedSchema,
    });
  }

  /** Exposed for tests/verification: unsupported demo-only operations. */
  listDemoAccountsUnsupported(): never {
    throw unsupportedOperation(
      "Demo account listing",
      "Use email/password sign-in against the configured API instead.",
    );
  }
}

export const API_GUEST_SESSION: AppSession = GUEST_SESSION;
