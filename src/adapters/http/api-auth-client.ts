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
import type { BoundAuthContext } from "@/adapters/http/request-context";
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

function authOperationSupersededError(): SymposiumError {
  return new SymposiumError(
    "conflict",
    "The authentication operation was superseded by a newer session change.",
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

interface AuthOperationToken {
  readonly seq: number;
  readonly controller: AbortController;
  readonly explicit: boolean;
  readonly done: Promise<void>;
  readonly resolveDone: () => void;
}

interface SetAuthStateOptions {
  /** Explicit sign-in/verification establishes a new session epoch. */
  readonly forceNewSession?: boolean;
}

/**
 * Real Supabase-auth session controller for the HTTP runtime.
 *
 * Guarantees enforced on the frontend:
 * - synchronous monotonic ordering for authentication operations before any
 *   asynchronous work starts (only the newest operation may apply results);
 * - sign-out and expiry invalidate outstanding restorations immediately and
 *   cancel their requests where transport supports cancellation;
 * - immutable session-bound request contexts are superseded when actor,
 *   workspace or authentication lifecycle changes, while legitimate
 *   same-session token refresh keeps active operation contexts valid;
 * - no tokens, roles or account status are stored in browser storage.
 *
 * Limits: server-side session cookies/revocation and request ordering are
 * authority owned by the backend; frontend abort/ordering cannot roll back a
 * server mutation or cookie rotation already committed server-side.
 */
export class ApiAuthClient implements AuthServiceApi {
  private readonly client: HttpClient;
  private readonly now: () => string;
  private readonly authListeners = new Set<() => void>();
  private readonly scopeListeners = new Set<() => void>();
  private authState: AuthState = LOADING_AUTH_STATE;
  private session: AppSession | null = null;
  private sessionEpoch = 0;

  /** Protected-operation cancellation/invalidation generation. */
  private contextGeneration = 0;
  private contextController: AbortController | null = null;

  /** Authentication operation ordering. */
  private authOperationSeq = 0;
  private readonly activeAuthOperations = new Map<number, AuthOperationToken>();
  private readonly pendingExplicitAuthOperations = new Set<number>();
  private latestExplicitAuthOperationSeq = 0;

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

  /* -----------------------------------------------------------------------
     Protected operation context
     ----------------------------------------------------------------------- */

  private isAuthContextActive(context: BoundAuthContext): boolean {
    const state = this.authState;
    return (
      state.status === "authenticated" &&
      state.account !== null &&
      this.session !== null &&
      this.sessionEpoch === context.sessionEpoch &&
      this.contextGeneration === context.contextGeneration &&
      state.account.userId === context.userId &&
      state.account.workspaceId === context.workspaceId &&
      !context.signal.aborted &&
      this.contextController?.signal === context.signal
    );
  }

  /**
   * Capture the immutable auth context for a new protected operation. The
   * returned object is validated by HttpClient across every await boundary.
   */
  getActiveAuthContext(): BoundAuthContext | null {
    const state = this.authState;
    if (state.status !== "authenticated" || !state.account || !this.session) {
      return null;
    }
    if (!this.contextController || this.contextController.signal.aborted) {
      this.contextController = new AbortController();
    }
    const controller = this.contextController;
    const context: BoundAuthContext = {
      sessionEpoch: this.sessionEpoch,
      contextGeneration: this.contextGeneration,
      userId: state.account.userId,
      workspaceId: state.account.workspaceId,
      lifecycle: "authenticated",
      signal: controller.signal,
      createdAtAuthOperationSeq: this.authOperationSeq,
      isActive: () => this.isAuthContextActive(context),
    };
    return context;
  }

  beginProtectedOperation(session: AppSession, epoch: number): BoundAuthContext {
    if (!this.isSessionActive(session, epoch)) {
      throw new SymposiumError(
        "forbidden",
        "This session is no longer active. Protected operations are unavailable.",
      );
    }
    const context = this.getActiveAuthContext();
    if (
      !context ||
      context.sessionEpoch !== epoch ||
      context.userId !== session.userId ||
      context.workspaceId !== session.workspaceId
    ) {
      throw new SymposiumError(
        "forbidden",
        "This session is no longer active. Protected operations are unavailable.",
      );
    }
    return context;
  }

  /**
   * Supersede every outstanding protected operation immediately. Their abort
   * signals fire and their generation changes; when the auth state remains
   * authenticated a fresh context controller is installed for new operations.
   */
  private supersedeProtectedContext(): void {
    this.contextGeneration += 1;
    const previous = this.contextController;
    this.contextController = null;
    previous?.abort();
    if (
      this.authState.status === "authenticated" &&
      this.authState.account &&
      this.session
    ) {
      this.contextController = new AbortController();
    }
  }

  /* -----------------------------------------------------------------------
     Authentication operation ordering
     ----------------------------------------------------------------------- */

  private beginAuthOperation(explicit: boolean): AuthOperationToken {
    const seq = this.authOperationSeq + 1;
    this.authOperationSeq = seq;
    let resolveDone!: () => void;
    const done = new Promise<void>((resolve) => {
      resolveDone = resolve;
    });
    const token: AuthOperationToken = {
      seq,
      controller: new AbortController(),
      explicit,
      done,
      resolveDone,
    };
    const previousOperations = [...this.activeAuthOperations.values()];
    this.activeAuthOperations.clear();
    this.activeAuthOperations.set(seq, token);
    for (const previous of previousOperations) {
      this.pendingExplicitAuthOperations.delete(previous.seq);
      previous.controller.abort();
      previous.resolveDone();
    }
    if (explicit) {
      this.pendingExplicitAuthOperations.add(seq);
      this.latestExplicitAuthOperationSeq = seq;
    }
    return token;
  }

  private endAuthOperation(token: AuthOperationToken): void {
    if (this.activeAuthOperations.get(token.seq) === token) {
      this.activeAuthOperations.delete(token.seq);
    }
    if (token.explicit) {
      this.pendingExplicitAuthOperations.delete(token.seq);
    }
    token.resolveDone();
  }

  private isAuthOperationCurrent(token: AuthOperationToken): boolean {
    return (
      token.seq === this.authOperationSeq &&
      !token.controller.signal.aborted &&
      this.activeAuthOperations.get(token.seq) === token
    );
  }

  /**
   * A superseded restoration returns only after the currently authoritative
   * operation settles, so callers never receive an intermediate stale
   * authenticated snapshot while a newer sign-out/sign-in is in flight.
   */
  private async waitForSupersedingAuthState(
    token: AuthOperationToken,
  ): Promise<AuthState> {
    while (true) {
      if (this.isAuthOperationCurrent(token)) return this.authState;
      const latest =
        this.authOperationSeq !== token.seq
          ? this.activeAuthOperations.get(this.authOperationSeq)
          : undefined;
      if (!latest) return this.authState;
      await latest.done;
    }
  }

  /** Supersede in-flight auth work without applying a new state transition. */
  private supersedeAuthOperations(): void {
    this.authOperationSeq += 1;
    const active = [...this.activeAuthOperations.values()];
    this.activeAuthOperations.clear();
    this.pendingExplicitAuthOperations.clear();
    for (const operation of active) {
      operation.controller.abort();
      operation.resolveDone();
    }
  }

  private hasPendingExplicitAuthOperation(): boolean {
    return this.pendingExplicitAuthOperations.size > 0;
  }

  /* -----------------------------------------------------------------------
     Auth state transitions
     ----------------------------------------------------------------------- */

  private setAuthState(
    next: AuthState,
    nextSession: AppSession | null,
    options: SetAuthStateOptions = {},
  ): void {
    const previousAuth = this.authState;
    const previousSession = this.session;
    const authChanged = !sameAuthState(previousAuth, next);
    const sessionChanged = !sameSession(previousSession, nextSession);
    const force = options.forceNewSession === true;
    if (!authChanged && !sessionChanged && !force) return;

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
      (next.status === "expired" && previousAuth.status !== "expired") ||
      force;

    if (invalidatesEpoch) {
      this.sessionEpoch += 1;
      this.contextGeneration += 1;
      const previousController = this.contextController;
      this.contextController = null;
      previousController?.abort();
      this.authState = next;
      this.session = nextSession;
      if (
        next.status === "authenticated" &&
        next.account &&
        nextSession
      ) {
        this.contextController = new AbortController();
      }
    } else {
      this.authState = next;
      this.session = nextSession;
    }

    if (sessionChanged || invalidatesEpoch || force) this.notifyScope();
    if (authChanged || force) this.notifyAuth();
  }

  private async probePlatformRole(
    signal: AbortSignal,
  ): Promise<"admin" | "user"> {
    try {
      await this.client.get("/admin/settings", unknownResponseSchema, {
        handleUnauthenticated: false,
        retry: "none",
        signal,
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

  private applySessionContext(
    context: SessionContext,
    platformRole: "admin" | "user",
    options: { readonly broadcast: boolean; readonly explicitTransition: boolean },
  ): AuthResult {
    const profile = toUserProfile(context.profile);
    const account = toAccountFromSession(context, platformRole);
    const previous = this.authState;
    const previousSession = this.session;
    const sameIdentity =
      previous.status === "authenticated" &&
      previous.account !== null &&
      previous.account.userId === account.userId &&
      previous.account.workspaceId === account.workspaceId &&
      previousSession?.userId === context.session.userId &&
      previousSession?.workspaceId === context.session.workspaceId;
    const changed = !sameIdentity;

    this.setAuthState(
      { status: "authenticated", account },
      context.session,
      {
        forceNewSession:
          options.explicitTransition || previous.status !== "authenticated",
      },
    );
    if (options.broadcast && (changed || options.explicitTransition)) {
      this.broadcastAuthChange();
    }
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
      if (this.hasPendingExplicitAuthOperation()) return;
      this.ensureChannel();
      const token = this.beginAuthOperation(false);
      this.initializePromise = (async () => {
        try {
          await this.restoreSessionWithToken(true, token);
        } catch (error) {
          if (!this.isAuthOperationCurrent(token)) return;
          if (this.authState.status === "loading") {
            this.setAuthState({ status: "anonymous", account: null }, null);
          }
          throw error;
        } finally {
          this.endAuthOperation(token);
        }
      })().catch((error: unknown) => {
        // Allow a later query/login to retry after a transient startup failure.
        this.initializePromise = null;
        throw error;
      });
    }
    return this.initializePromise;
  }

  private async restoreSessionWithToken(
    initial: boolean,
    token: AuthOperationToken,
  ): Promise<AuthState> {
    const isCurrent = () => this.isAuthOperationCurrent(token);
    try {
      const context = await this.client.get(
        "/auth/session",
        backendSessionContextSchema,
        {
          handleUnauthenticated: false,
          retry: "none",
          signal: token.controller.signal,
        },
      );
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
      const role = await this.probePlatformRole(token.controller.signal);
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
      this.applySessionContext(context, role, {
        broadcast: false,
        explicitTransition: false,
      });
      return this.authState;
    } catch (error) {
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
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
        signal: token.controller.signal,
      });
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
      const role = await this.probePlatformRole(token.controller.signal);
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
      this.applySessionContext(refreshed, role, {
        broadcast: false,
        explicitTransition: false,
      });
      return this.authState;
    } catch (error) {
      if (!isCurrent()) return this.waitForSupersedingAuthState(token);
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
    // Never let a background restoration overtake an explicit sign-in,
    // registration, verification, sign-out or expiry transition.
    if (this.hasPendingExplicitAuthOperation()) return this.authState;
    const token = this.beginAuthOperation(false);
    try {
      return await this.restoreSessionWithToken(false, token);
    } finally {
      this.endAuthOperation(token);
    }
  }

  /**
   * Called by context-bound HttpClient on a 401 response. A 401 belonging to a
   * superseded context or an explicit authentication transition in progress is
   * ignored so it cannot expire a newly authenticated account.
   */
  handleUnauthenticated(
    error: SymposiumError,
    context?: BoundAuthContext,
  ): void {
    if (error.code !== "unauthenticated") return;
    if (context) {
      if (!this.isAuthContextActive(context)) return;
      if (
        this.hasPendingExplicitAuthOperation() &&
        this.latestExplicitAuthOperationSeq > context.createdAtAuthOperationSeq
      ) {
        return;
      }
    }
    if (this.authState.status === "authenticated") {
      this.supersedeAuthOperations();
      this.expireFromActive();
      this.broadcastAuthChange();
    }
  }

  async listDemoAccounts(): Promise<never[]> {
    // Demo identities are intentionally absent in API mode; no mock fallback.
    return [];
  }

  async signIn(input: LoginInput): Promise<AuthResult> {
    const parsed = parseContract(loginInputSchema, input, "sign in");
    const token = this.beginAuthOperation(true);
    try {
      const context = await this.client.request("/auth/login", {
        method: "POST",
        body: parsed,
        bodySchema: loginInputSchema,
        responseSchema: backendSessionContextSchema,
        handleUnauthenticated: false,
        signal: token.controller.signal,
      });
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      const role = await this.probePlatformRole(token.controller.signal);
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      return this.applySessionContext(context, role, {
        broadcast: true,
        explicitTransition: true,
      });
    } catch (error) {
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      throw error;
    } finally {
      this.endAuthOperation(token);
    }
  }

  async register(input: RegisterInput): Promise<RegisterOutcome> {
    const parsed = parseContract(registerInputSchema, input, "registration");
    const token = this.beginAuthOperation(true);
    try {
      const result = await this.client.request("/auth/register", {
        method: "POST",
        body: parsed,
        bodySchema: registerInputSchema,
        responseSchema: registerResponseSchema,
        handleUnauthenticated: false,
        signal: token.controller.signal,
      });
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      const accepted = backendRegisterAcceptedSchema.safeParse(result);
      if (accepted.success) {
        return { status: "verification_required" };
      }
      const context = backendSessionContextSchema.parse(result);
      const role = await this.probePlatformRole(token.controller.signal);
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      return this.applySessionContext(context, role, {
        broadcast: true,
        explicitTransition: true,
      });
    } catch (error) {
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      throw error;
    } finally {
      this.endAuthOperation(token);
    }
  }

  async signOut(): Promise<void> {
    const token = this.beginAuthOperation(true);
    // Invalidate outstanding protected operations immediately; a delayed
    // logout response is allowed to complete without affecting a newer auth
    // operation started while it was in flight.
    this.supersedeProtectedContext();
    try {
      try {
        await this.client.request("/auth/logout", {
          method: "POST",
          responseSchema: backendLogoutSchema,
          handleUnauthenticated: false,
          signal: token.controller.signal,
        });
      } catch (error) {
        if (!this.isAuthOperationCurrent(token)) return;
        if (
          !(error instanceof SymposiumError) ||
          (error.code !== "unauthenticated" && error.code !== "forbidden")
        ) {
          throw error;
        }
      }
      if (!this.isAuthOperationCurrent(token)) return;
      this.setAuthState({ status: "anonymous", account: null }, null);
      this.broadcastAuthChange();
    } finally {
      this.endAuthOperation(token);
    }
  }

  async expireSession(): Promise<void> {
    const token = this.beginAuthOperation(true);
    this.supersedeProtectedContext();
    try {
      try {
        await this.client.request("/auth/logout", {
          method: "POST",
          responseSchema: backendLogoutSchema,
          handleUnauthenticated: false,
          retry: "none",
          signal: token.controller.signal,
        });
      } catch {
        // Local expiry must still take effect if the server is unreachable.
      }
      if (!this.isAuthOperationCurrent(token)) return;
      this.expireFromActive();
      this.broadcastAuthChange();
    } finally {
      this.endAuthOperation(token);
    }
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
    const token = this.beginAuthOperation(true);
    try {
      const context = await this.client.request("/auth/verify-email", {
        method: "POST",
        body: parsed,
        bodySchema: verifyEmailInputSchema,
        responseSchema: backendSessionContextSchema,
        handleUnauthenticated: false,
        signal: token.controller.signal,
      });
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      const role = await this.probePlatformRole(token.controller.signal);
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      return this.applySessionContext(context, role, {
        broadcast: true,
        explicitTransition: true,
      });
    } catch (error) {
      if (!this.isAuthOperationCurrent(token)) {
        throw authOperationSupersededError();
      }
      throw error;
    } finally {
      this.endAuthOperation(token);
    }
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
    const context = this.getActiveAuthContext();
    if (!context) {
      throw new SymposiumError(
        "unauthenticated",
        "Your session is not active. Sign in again to continue.",
      );
    }
    const boundClient = this.client.bindAuthContext(context);
    await boundClient.request("/auth/password-update", {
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
