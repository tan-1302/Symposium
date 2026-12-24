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
    if (record === null) {
      window.localStorage.removeItem(DEMO_AUTH_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DEMO_AUTH_STORAGE_KEY, JSON.stringify(record));
    }
  } catch {
    // Session persistence is a progressive enhancement in the demo adapter.
  }
}

function writeStoredSessionId(sessionId: string | null): void {
  if (typeof window === "undefined") return;
  try {
    if (sessionId === null) {
      window.localStorage.removeItem(DEMO_SESSION_STORAGE_KEY);
    } else {
      window.localStorage.setItem(DEMO_SESSION_STORAGE_KEY, sessionId);
    }
  } catch {
    // Session persistence is a progressive enhancement in the demo adapter.
  }
}

export class DemoRuntime implements IdentityPort {
  private readonly database = new DemoDatabase();
  private readonly listeners = new Set<() => void>();
  private readonly authListeners = new Set<() => void>();
  private readonly initialisedAuthRepository = new MockAuthRepository({
    database: this.database,
  });
  private accountCache = new Map<string, Account>();
  private activeAccount: Account | null = null;
  private currentSession: DemoSession | null = null;
  private authSnapshot: AuthState = LOADING_AUTH_STATE;
  private initPromise: Promise<void> | null = null;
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
    const previousSession = this.currentSession;
    this.activeAccount = account;
    this.authSnapshot = next;
    if (next.status === "authenticated" && account) {
      this.currentSession = this.sessionForAccount(account);
    } else if (next.status === "expired" && account) {
      this.currentSession = this.sessionForAccount(account);
    } else {
      this.currentSession = null;
    }
    if (previousSession !== this.currentSession) {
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
        this.setAuthState({ status: "anonymous", account: null }, null);
        return;
      }
      if (account.status !== "active") {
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
      this.setAuthState({ status: "expired", account: defaultAccount }, defaultAccount);
      return;
    }
    this.setAuthState(
      { status: "authenticated", account: defaultAccount },
      defaultAccount,
    );
  }

  private async reloadAccountCache(): Promise<void> {
    const accounts = await this.initialisedAuthRepository.listAccounts();
    this.accountCache = new Map(
      accounts.map((account) => [account.userId, accountDemoSafe(account)]),
    );
  }

  /** First-run demo seed only; explicit reset is separate. */
  async initialize(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const db = await this.database.open();
        await initializeDemoData(db);
        await initializeAccountData(db);
        await this.reloadAccountCache();
        this.applyStoredAuth();
      })();
    }
    return this.initPromise;
  }

  async listDemoAccounts(): Promise<Account[]> {
    await this.initialize();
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

  async restoreAuthFromStorage(): Promise<void> {
    if (typeof window === "undefined") return;
    await this.initialize();
    this.applyStoredAuth();
  }

  requestPasswordReset(input: { email: string }) {
    return this.initialisedAuthRepository.requestPasswordReset(input);
  }

  createAccountService(sessionOverride?: AppSession): AccountServiceApi {
    const session = sessionOverride ?? this.getSnapshot();
    return new MockAccountRepository({
      database: this.database,
      userId: session.userId,
      workspaceId: session.workspaceId,
    });
  }

  createAdminService(actorIdOverride?: UUID): AdminServiceApi {
    const actorId = actorIdOverride ?? this.getSnapshot().userId;
    return new MockAdminRepository({
      database: this.database,
      actorId,
    });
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

    return new KnowledgeService({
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
    return createWorkspaceService({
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
    await this.database.delete();
    this.initPromise = null;
    this.accountCache = new Map();
    this.activeAccount = null;
    this.currentSession = null;
    this.authSnapshot = LOADING_AUTH_STATE;
    this.generationSimulator.reset();
    this.failNextWorkspaceWrite = false;
    this.failNextWorkspaceRead = false;
    this.releaseHeldWorkspaceListRead();
    await this.initialize();
    this.notifyAuth();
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
