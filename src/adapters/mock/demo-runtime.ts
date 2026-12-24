import type { AuthState, Account } from "@/domain/account";
import { accountSchema } from "@/domain/account";
import type { AppSession, DemoSession } from "@/domain/identity";
import type { LoginInput, RegisterInput } from "@/domain/identity";
import { SymposiumError, type UUID } from "@/domain/contracts";

import type { IdentityPort } from "@/application/ports/identity-port";
import { KnowledgeService } from "@/application/services/knowledge-service";
import {
  createWorkspaceService,
  type WorkspaceServiceApi,
} from "@/application/services/workspace-service";
import { MockAccountRepository } from "@/adapters/mock/indexeddb/mock-account-repository";
import { MockAdminRepository } from "@/adapters/mock/indexeddb/mock-admin-repository";
import { MockAuthRepository } from "@/adapters/mock/indexeddb/mock-auth-repository";
import {
  defaultDemoSession,
  demoSessionList,
  findDemoSession,
  asAppSession,
} from "@/adapters/mock/demo-sessions";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import { MockSourceRepository } from "@/adapters/mock/indexeddb/mock-source-repository";
import { MockAttachmentRepository } from "@/adapters/mock/indexeddb/mock-attachment-repository";
import { MockGenerationRepository } from "@/adapters/mock/indexeddb/mock-generation-repository";
import { MockClusterRepository } from "@/adapters/mock/indexeddb/mock-cluster-repository";
import { MockSuggestionRepository } from "@/adapters/mock/indexeddb/mock-suggestion-repository";
import { MockNotesRepository } from "@/adapters/mock/indexeddb/mock-notes-repository";
import { MockChecklistRepository } from "@/adapters/mock/indexeddb/mock-checklist-repository";
import {
  MockActivityRepository,
  MockCollectionRepository,
} from "@/adapters/mock/indexeddb/mock-collection-repository";
import { MockAttachmentService } from "@/adapters/mock/indexeddb/mock-workspace-attachment-service";
import {
  GenerationSimulator,
  type GenerationSimulatorSnapshot,
} from "@/adapters/mock/generation-simulator";
import type { DemoGenerationFault } from "@/application/runtime/application-runtime";
import { demoRelationshipAliases } from "@/adapters/mock/fixtures/demo-ids";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { initializeAccountData } from "@/adapters/mock/indexeddb/account-seed";
import type { AuthResult } from "@/application/services/auth-service";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { AdminServiceApi } from "@/application/services/admin-service";

import {
  ACCOUNT_STATUS_CHANNEL,
  type AccountStatusMessage,
} from "@/adapters/mock/indexeddb/account-status-sync";

export const DEMO_SESSION_STORAGE_KEY = "symposium.demo.session.v1";
export const DEMO_AUTH_STORAGE_KEY = "symposium.demo.auth.v1";

const LOADING_AUTH_STATE: AuthState = { status: "loading", account: null };

interface StoredAuthRecord {
  readonly status: "authenticated" | "signed-out" | "expired";
  readonly userId?: string;
}

function readStoredSessionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(DEMO_SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

function readStoredAuth(): StoredAuthRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(DEMO_AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const record = parsed as Record<string, unknown>;
    if (
      record.status !== "authenticated" &&
      record.status !== "signed-out" &&
      record.status !== "expired"
    ) {
      return null;
    }
    return {
      status: record.status,
      userId: typeof record.userId === "string" ? record.userId : undefined,
    };
  } catch {
    return null;
  }
}

function writeStoredAuth(record: StoredAuthRecord | null): void {
  if (typeof window === "undefined") return;
  try {
    const nextValue = record === null ? null : JSON.stringify(record);
    const current = window.localStorage.getItem(DEMO_AUTH_STORAGE_KEY);
    if (current === nextValue) return;
    if (nextValue === null) {
      window.localStorage.removeItem(DEMO_AUTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DEMO_AUTH_STORAGE_KEY, nextValue);
    }
  } catch {
    // Session persistence is a progressive enhancement in the demo adapter.
  }
}

function writeStoredSessionId(sessionId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const current = window.localStorage.getItem(DEMO_SESSION_STORAGE_KEY);
    if (current === sessionId) return;
    if (sessionId === null) {
      window.localStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DEMO_SESSION_STORAGE_KEY, sessionId);
    }
  } catch {
    // Session persistence is a progressive enhancement in the demo adapter.
  }
}

function sameAuthState(left: AuthState, right: AuthState): boolean {
  if (left.status !== right.status) return false;
  if (left.account === null || right.account === null) {
    return left.account === right.account;
  }
  return JSON.stringify(left.account) === JSON.stringify(right.account);
}

function sameSession(
  left: DemoSession | null,
  right: DemoSession | null,
): boolean {
  if (left === null || right === null) return left === right;
  return (
    left.sessionId === right.sessionId &&
    left.userId === right.userId &&
    left.workspaceId === right.workspaceId &&
    left.displayName === right.displayName &&
    left.workspaceName === right.workspaceName
  );
}

export class DemoRuntime implements IdentityPort {
  private readonly database: DemoDatabase;
  private readonly listeners = new Set<() => void>();
  private readonly authListeners = new Set<() => void>();
  private readonly initialisedAuthRepository: MockAuthRepository;
  constructor(options: { readonly database?: DemoDatabase } = {}) {
    this.database = options.database ?? new DemoDatabase();
    this.initialisedAuthRepository = new MockAuthRepository({
      database: this.database,
    });
  }
  private accountCache = new Map<string, Account>();
  private activeAccount: Account | null = null;
  private currentSession: DemoSession | null = null;
  private authSnapshot: AuthState = LOADING_AUTH_STATE;
  private initPromise: Promise<void> | null = null;
  private resetInFlight: Promise<void> | null = null;
  private authStatusChannel: BroadcastChannel | null = null;
  private sessionEpoch = 0;
  private failNextGraphRead = false;
  private graphReadHold: {
    promise: Promise<void>;
    release: () => void;
    consumed: boolean;
  } | null = null;
  private failNextLayoutWrite = false;
  private failNextResearchWrite = false;
  private failNextWorkspaceWrite = false;
  private failNextWorkspaceRead = false;
  private workspaceListHold: {
    promise: Promise<void>;
    release: () => void;
    consumed: boolean;
  } | null = null;
  private readonly generationSimulator = new GenerationSimulator();

  getSnapshot = (): DemoSession => {
    return this.currentSession ?? defaultDemoSession;
  };

  getServerSnapshot = (): DemoSession => {
    return defaultDemoSession;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getAuthSnapshot = (): AuthState => {
    return this.authSnapshot;
  };

  getAuthServerSnapshot = (): AuthState => {
    return LOADING_AUTH_STATE;
  };

  subscribeAuth = (listener: () => void): (() => void) => {
    this.authListeners.add(listener);
    return () => this.authListeners.delete(listener);
  };

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  private notifyAuth(): void {
    for (const listener of this.authListeners) listener();
  }

  private sessionForAccount(account: Account): DemoSession {
    const known = demoSessionList.find(
      (session) => session.userId === account.userId,
    );
    return {
      sessionId: known?.sessionId ?? `demo-session-${account.userId}`,
      userId: account.userId,
      workspaceId: account.workspaceId,
      role: "owner",
      displayName: account.displayName,
      workspaceName: account.workspaceName,
    };
  }

  private setAuthState(
    next: AuthState,
    account: Account | null,
  ): void {
    const previousAuth = this.authSnapshot;
    const previousSession = this.currentSession;
    const authChanged = !sameAuthState(previousAuth, next);
    const nextSessionCandidate =
      (next.status === "authenticated" || next.status === "expired") &&
      account
        ? this.sessionForAccount(account)
        : null;
    const nextSession = sameSession(previousSession, nextSessionCandidate)
      ? previousSession
      : nextSessionCandidate;
    if (!authChanged && nextSession === previousSession) {
      // Revalidation that confirms the same state must not notify listeners
      // (which would create route-guard/refresh loops).
      return;
    }
    if (authChanged) {
      const previousAccountId =
        previousAuth.status === "authenticated"
          ? previousAuth.account.userId
          : null;
      const nextAccountId =
        next.status === "authenticated" && account ? account.userId : null;
      if (
        previousAccountId !== nextAccountId ||
        (next.status === "expired" && previousAuth.status !== "expired")
      ) {
        // A new authenticated session (or any invalidation/expiry) invalidates
        // every service instance bound to an earlier session epoch.
        this.sessionEpoch += 1;
      }
    }
    this.activeAccount = account;
    this.authSnapshot = next;
    this.currentSession = nextSession;
    if (authChanged || previousSession !== this.currentSession) {
      // Session-store listeners also drive actor-scoped cache clearing; notify
      // them on auth transitions even when the session identity is unchanged
      // (e.g. authenticated -> expired must invalidate cached protected data).
      this.notify();
    }
    this.notifyAuth();
  }

  private activateAccount(account: Account): void {
    writeStoredAuth({ status: "authenticated", userId: account.userId });
    const session = this.sessionForAccount(account);
    writeStoredSessionId(session.sessionId);
    this.setAuthState({ status: "authenticated", account }, account);
  }

  private applyStoredAuth(): void {
    const stored = readStoredAuth();
    if (stored?.status === "signed-out") {
      this.setAuthState({ status: "anonymous", account: null }, null);
      return;
    }
    if (stored?.status === "expired") {
      const account = stored.userId
        ? (this.accountCache.get(stored.userId) ?? null)
        : null;
      this.setAuthState({ status: "expired", account }, account);
      return;
    }
    if (stored?.status === "authenticated") {
      const account = stored.userId
        ? (this.accountCache.get(stored.userId) ?? null)
        : null;
      if (!account) {
        writeStoredAuth({ status: "signed-out" });
        writeStoredSessionId(null);
        this.setAuthState({ status: "anonymous", account: null }, null);
        return;
      }
      if (account.status !== "active") {
        // Persist invalidation: re-enabling an account requires an explicit
        // sign-in (a fresh authentication) rather than auto-resuming a stale
        // disabled session.
        writeStoredAuth({ status: "expired", userId: account.userId });
        writeStoredSessionId(null);
        this.setAuthState({ status: "expired", account }, account);
        return;
      }
      this.setAuthState({ status: "authenticated", account }, account);
      return;
    }
    const storedSession = findDemoSession(readStoredSessionId() ?? "");
    const defaultAccount =
      (storedSession
        ? this.accountCache.get(storedSession.userId)
        : undefined) ??
      this.accountCache.get(defaultDemoSession.userId) ??
      null;
    if (!defaultAccount) {
      this.setAuthState({ status: "anonymous", account: null }, null);
      return;
    }
    if (defaultAccount.status !== "active") {
      writeStoredAuth({ status: "expired", userId: defaultAccount.userId });
      writeStoredSessionId(null);
      this.setAuthState(
        { status: "expired", account: defaultAccount },
        defaultAccount,
      );
      return;
    }
    this.setAuthState(
      { status: "authenticated", account: defaultAccount },
      defaultAccount,
    );
  }

  private ensureAuthStatusChannel(): void {
    if (
      typeof window === "undefined" ||
      typeof BroadcastChannel === "undefined" ||
      this.authStatusChannel
    ) {
      return;
    }
    try {
      const channel = new BroadcastChannel(ACCOUNT_STATUS_CHANNEL);
      channel.onmessage = (event: MessageEvent) => {
        const data = event.data as Partial<AccountStatusMessage> | null;
        if (!data || data.kind !== "account-status") return;
        void this.refreshAuthorizationFromPersistence().catch(() => undefined);
      };
      this.authStatusChannel = channel;
    } catch {
      // Authorization is still enforced transactionally without this channel.
    }
  }

  private async reloadAccountCache(): Promise<void> {
    const accounts = await this.initialisedAuthRepository.listAccounts();
    this.accountCache = new Map(
      accounts.map((account) => [account.userId, accountDemoSafe(account)]),
    );
  }

  private async performInitialize(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const db = await this.database.open();
        await initializeDemoData(db);
        await initializeAccountData(db);
        await this.reloadAccountCache();
        this.applyStoredAuth();
        this.ensureAuthStatusChannel();
      })();
    }
    return this.initPromise;
  }

  /** First-run demo seed only; explicit reset is separate. */
  async initialize(): Promise<void> {
    if (this.resetInFlight) {
      // Never race a destructive reset by reopening the database while it is
      // being deleted (e.g. a route transition mounts a provider mid-reset).
      await this.resetInFlight;
    }
    return this.performInitialize();
  }

  async listDemoAccounts(): Promise<Account[]> {
    await this.initialize();
    await this.reloadAccountCache();
    return [...this.accountCache.values()].sort((a, b) => {
      const byCreated = a.createdAt.localeCompare(b.createdAt);
      return byCreated !== 0 ? byCreated : a.displayName.localeCompare(b.displayName);
    });
  }

  async signIn(input: LoginInput): Promise<AuthResult> {
    await this.initialize();
    const result = await this.initialisedAuthRepository.authenticate(input);
    const account = accountDemoSafe(result.account);
    this.accountCache.set(account.userId, account);
    this.activateAccount(account);
    return result;
  }

  async register(input: RegisterInput): Promise<AuthResult> {
    await this.initialize();
    const result = await this.initialisedAuthRepository.register(input);
    const account = accountDemoSafe(result.account);
    this.accountCache.set(account.userId, account);
    this.activateAccount(account);
    return result;
  }

  async signOut(): Promise<void> {
    writeStoredAuth({ status: "signed-out" });
    writeStoredSessionId(null);
    this.setAuthState({ status: "anonymous", account: null }, null);
  }

  async expireSession(): Promise<void> {
    const account = this.activeAccount;
    writeStoredAuth(
      account
        ? { status: "expired", userId: account.userId }
        : { status: "expired" },
    );
    this.setAuthState({ status: "expired", account }, account);
  }

  /**
   * Reconciles session state with authoritative persisted account status.
   * Never trusts cached account status from an earlier runtime/session.
   */
  async refreshAuthorizationFromPersistence(): Promise<void> {
    await this.initialize();
    await this.reloadAccountCache();
    this.applyStoredAuth();
  }

  async restoreAuthFromStorage(): Promise<void> {
    await this.refreshAuthorizationFromPersistence();
  }

  private assertSessionActive(session: AppSession, epoch: number): void {
    const state = this.authSnapshot;
    if (
      state.status !== "authenticated" ||
      epoch !== this.sessionEpoch ||
      state.account.userId !== session.userId ||
      state.account.workspaceId !== session.workspaceId
    ) {
      throw new SymposiumError(
        "forbidden",
        "This session is no longer active. Protected operations are unavailable.",
      );
    }
  }

  private bindServiceToSession<T extends object>(
    service: T,
    session: AppSession,
  ): T {
    const epoch = this.sessionEpoch;
    return new Proxy(service, {
      get: (target, property, receiver) => {
        const value = Reflect.get(target, property, receiver);
        if (typeof value === "function") {
          return async (...args: unknown[]) => {
            this.assertSessionActive(session, epoch);
            const result = await (
              value as (...params: unknown[]) => unknown
            ).apply(target, args);
            // Do not deliver a result from a session that was invalidated or
            // switched while the protected operation was in flight.
            this.assertSessionActive(session, epoch);
            return result;
          };
        }
        return value;
      },
    });
  }

  requestPasswordReset(input: { email: string }) {
    return this.initialisedAuthRepository.requestPasswordReset(input);
  }

  createAccountService(sessionOverride?: AppSession): AccountServiceApi {
    const session = sessionOverride ?? this.getSnapshot();
    return this.bindServiceToSession(
      new MockAccountRepository({
        database: this.database,
        userId: session.userId,
        workspaceId: session.workspaceId,
      }),
      session,
    );
  }

  createAdminService(actorIdOverride?: UUID): AdminServiceApi {
    const actorId = actorIdOverride ?? this.getSnapshot().userId;
    const session = this.getSnapshot();
    const service = new MockAdminRepository({
      database: this.database,
      actorId,
    });
    const boundSession =
      session.userId === actorId
        ? session
        : { ...session, userId: actorId };
    return this.bindServiceToSession(service, boundSession);
  }

  createKnowledgeService(sessionOverride?: AppSession): KnowledgeService {
    const session = sessionOverride ?? this.getSnapshot();

    const graph = new MockGraphRepository({
      database: this.database,
      workspaceId: session.workspaceId,
      userId: session.userId,
      beforeRead: () => {
        if (!this.failNextGraphRead) return;
        this.failNextGraphRead = false;
        throw new SymposiumError(
          "transient",
          "Simulated demo read failure. Retry to recover.",
        );
      },
      beforeReadWait: () => this.waitForGraphReadGate(),
      beforeWrite: () => {
        if (!this.failNextLayoutWrite) return;
        this.failNextLayoutWrite = false;
        throw new SymposiumError(
          "transient",
          "Simulated layout write failure. Retry to recover.",
        );
      },
    });

    const service = new KnowledgeService({
      graph,
      learning: new MockLearningRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      research: new MockResearchRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
        beforeWrite: () => {
          if (!this.failNextResearchWrite) return;
          this.failNextResearchWrite = false;
          throw new SymposiumError(
            "transient",
            "Simulated research save failure. Your draft is preserved; retry to save.",
          );
        },
      }),
      sources: new MockSourceRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      attachments: new MockAttachmentRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      generation: new MockGenerationRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
        simulator: this.generationSimulator,
      }),
      clusters: new MockClusterRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      suggestions: new MockSuggestionRepository({
        database: this.database,
        workspaceId: session.workspaceId,
        userId: session.userId,
      }),
      session,
    });
    return this.bindServiceToSession(service, session);
  }

  createWorkspaceService(sessionOverride?: AppSession): WorkspaceServiceApi {
    const session = sessionOverride ?? this.getSnapshot();
    const common = {
      database: this.database,
      workspaceId: session.workspaceId,
      userId: session.userId,
    };
    const beforeRead = () => {
      if (!this.failNextWorkspaceRead) return;
      this.failNextWorkspaceRead = false;
      throw new SymposiumError(
        "transient",
        "Simulated demo read failure. Retry to recover.",
      );
    };
    const beforeWrite = () => {
      if (!this.failNextWorkspaceWrite) return;
      this.failNextWorkspaceWrite = false;
      throw new SymposiumError(
        "transient",
        "Simulated save failure. Your draft is preserved; retry to save.",
      );
    };
    const service = createWorkspaceService({
      session,
      notes: new MockNotesRepository({
        ...common,
        beforeRead,
        beforeWrite,
        beforeReadWait: () => this.waitForWorkspaceListGate(),
      }),
      checklists: new MockChecklistRepository({
        ...common,
        beforeRead,
        beforeWrite,
        beforeReadWait: () => this.waitForWorkspaceListGate(),
      }),
      collections: new MockCollectionRepository({
        ...common,
        beforeRead,
        beforeWrite,
        beforeReadWait: () => this.waitForWorkspaceListGate(),
      }),
      activity: new MockActivityRepository({
        ...common,
        beforeRead,
      }),
      attachments: new MockAttachmentService({
        ...common,
        beforeWrite: () => {
          if (!this.failNextWorkspaceWrite) return;
          this.failNextWorkspaceWrite = false;
          throw new SymposiumError(
            "transient",
            "Simulated attachment save failure. Retry to recover.",
          );
        },
      }),
    });
    return this.bindServiceToSession(service, session);
  }

  failNextRead(): void {
    this.failNextGraphRead = true;
  }

  failNextWorkspaceWriteOnce(): void {
    this.failNextWorkspaceWrite = true;
  }

  failNextWorkspaceReadOnce(): void {
    this.failNextWorkspaceRead = true;
  }

  /** Delay exactly one workspace list read until releaseHeldWorkspaceListRead(). */
  holdNextWorkspaceListReadOnce(): void {
    if (this.workspaceListHold) return;
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.workspaceListHold = { promise, release, consumed: false };
  }

  releaseHeldWorkspaceListRead(): void {
    const hold = this.workspaceListHold;
    if (!hold) return;
    this.workspaceListHold = null;
    hold.release();
  }

  private async waitForWorkspaceListGate(): Promise<void> {
    const hold = this.workspaceListHold;
    if (!hold || hold.consumed) return;
    hold.consumed = true;
    await hold.promise;
    if (this.workspaceListHold === hold) this.workspaceListHold = null;
  }

  /** Delay exactly one graph page read until releaseHeldGraphRead(). */
  holdNextGraphReadOnce(): void {
    if (this.graphReadHold) return;
    let release: () => void = () => undefined;
    const promise = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.graphReadHold = { promise, release, consumed: false };
  }

  releaseHeldGraphRead(): void {
    const hold = this.graphReadHold;
    if (!hold) return;
    this.graphReadHold = null;
    hold.release();
  }

  private async waitForGraphReadGate(): Promise<void> {
    const hold = this.graphReadHold;
    if (!hold || hold.consumed) return;
    hold.consumed = true;
    await hold.promise;
    if (this.graphReadHold === hold) this.graphReadHold = null;
  }

  failNextLayoutWriteOnce(): void {
    this.failNextLayoutWrite = true;
  }

  failNextResearchWriteOnce(): void {
    this.failNextResearchWrite = true;
  }

  holdGenerationBeforePublish(): void {
    this.generationSimulator.holdBeforePublish();
  }

  releaseHeldGeneration(): void {
    this.generationSimulator.releaseHeldGeneration();
  }

  failNextGeneration(fault: DemoGenerationFault): void {
    this.generationSimulator.failNext(fault);
  }

  corruptNextGenerationFixture(): void {
    this.generationSimulator.corruptNextFixture();
  }

  clearGenerationFaults(): void {
    this.generationSimulator.clearFaults();
  }

  getGenerationSimulatorSnapshot(): GenerationSimulatorSnapshot {
    return this.generationSimulator.snapshot();
  }

  setGenerationQuotaAllowance(units: number): void {
    this.generationSimulator.setQuotaAllowance(units);
  }

  private generationRepositoryForCurrentSession(): MockGenerationRepository {
    const session = this.getSnapshot();
    return new MockGenerationRepository({
      database: this.database,
      workspaceId: session.workspaceId,
      userId: session.userId,
      simulator: this.generationSimulator,
    });
  }

  async resetGenerationQuota(): Promise<void> {
    await this.generationRepositoryForCurrentSession().resetQuota();
  }

  async clearGenerationCache(): Promise<number> {
    return this.generationRepositoryForCurrentSession().clearCache();
  }

  /** Presentation alias seam; never a key and absent in a real backend. */
  getRelationshipAliases(): Readonly<Record<string, string>> {
    return demoRelationshipAliases;
  }

  getDemoSessionOptions(): typeof demoSessionList {
    return demoSessionList;
  }

  async resetDemoData(): Promise<void> {
    if (this.resetInFlight) {
      await this.resetInFlight;
      return;
    }
    const task = (async () => {
      this.initPromise = null;
      await this.database.delete();
      this.accountCache = new Map();
      this.activeAccount = null;
      this.currentSession = null;
      this.authSnapshot = LOADING_AUTH_STATE;
      this.generationSimulator.reset();
      this.failNextWorkspaceWrite = false;
      this.failNextWorkspaceRead = false;
      this.releaseHeldWorkspaceListRead();
      this.initPromise = null;
      await this.performInitialize();
      this.notifyAuth();
    })();
    this.resetInFlight = task;
    try {
      await task;
    } finally {
      if (this.resetInFlight === task) this.resetInFlight = null;
    }
  }

  async getSession(): Promise<AppSession> {
    return asAppSession(this.getSnapshot());
  }

  async listDemoSessions(): Promise<DemoSession[]> {
    return [...demoSessionList];
  }

  async switchDemoSession(sessionId: string): Promise<DemoSession> {
    const session = findDemoSession(sessionId);
    if (!session) {
      throw new SymposiumError("not_found", "Demo session was not found.");
    }
    await this.initialize();
    const account = this.accountCache.get(session.userId);
    if (!account) {
      throw new SymposiumError("not_found", "Demo session was not found.");
    }
    if (account.status !== "active") {
      throw new SymposiumError(
        "forbidden",
        "This demo account is disabled. An administrator must re-enable it first.",
      );
    }
    this.activateAccount(account);
    return this.sessionForAccount(account);
  }
}

function accountDemoSafe(account: Account): Account {
  return accountSchema.parse(account);
}

function sharedDemoRuntime(): DemoRuntime {
  const scope = globalThis as unknown as {
    __SYMPOSIUM_DEMO_RUNTIME__?: DemoRuntime;
  };
  if (!scope.__SYMPOSIUM_DEMO_RUNTIME__) {
    scope.__SYMPOSIUM_DEMO_RUNTIME__ = new DemoRuntime();
  }
  return scope.__SYMPOSIUM_DEMO_RUNTIME__;
}

/**
 * One demo runtime per browser document. Sharing through globalThis keeps
 * auth/session state consistent even when bundlers instantiate route-group
 * chunks separately during client navigation between auth, workspace and admin
 * layouts.
 */
export const demoRuntime = sharedDemoRuntime();
