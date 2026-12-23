import type { AppSession, DemoSession } from "@/domain/identity";
import { SymposiumError } from "@/domain/contracts";

import type { IdentityPort } from "@/application/ports/identity-port";
import { KnowledgeService } from "@/application/services/knowledge-service";
import {
  createWorkspaceService,
  type WorkspaceServiceApi,
} from "@/application/services/workspace-service";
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

const SESSION_STORAGE_KEY = "symposium.demo.session.v1";

function readStoredSessionId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(SESSION_STORAGE_KEY);
  } catch {
    return null;
  }
}

export class DemoRuntime implements IdentityPort {
  private readonly database = new DemoDatabase();
  private readonly listeners = new Set<() => void>();
  private activeSessionId: string | null = null;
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
    if (!this.activeSessionId) {
      this.activeSessionId =
        findDemoSession(readStoredSessionId() ?? "")?.sessionId ??
        defaultDemoSession.sessionId;
    }
    return findDemoSession(this.activeSessionId) ?? defaultDemoSession;
  };

  getServerSnapshot = (): DemoSession => {
    return defaultDemoSession;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private notify(): void {
    for (const listener of this.listeners) listener();
  }

  /** First-run demo seed only; explicit reset is separate. */
  async initialize(): Promise<void> {
    if (!this.initPromise) {
      this.initPromise = (async () => {
        const db = await this.database.open();
        await initializeDemoData(db);
      })();
    }
    return this.initPromise;
  }

  createKnowledgeService(sessionOverride?: DemoSession): KnowledgeService {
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
      session: asAppSession(session),
    });
  }

  createWorkspaceService(sessionOverride?: DemoSession): WorkspaceServiceApi {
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
      session: asAppSession(session),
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
    this.generationSimulator.reset();
    this.failNextWorkspaceWrite = false;
    this.failNextWorkspaceRead = false;
    this.releaseHeldWorkspaceListRead();
    await this.initialize();
  }

  async getSession(): Promise<AppSession> {
    return asAppSession(this.getSnapshot());
  }

  async listDemoSessions(): Promise<DemoSession[]> {
    return [...demoSessionList];
  }

  async switchDemoSession(sessionId: string): Promise<typeof defaultDemoSession> {
    const session = findDemoSession(sessionId);
    if (!session) {
      throw new SymposiumError("not_found", "Demo session was not found.");
    }

    this.activeSessionId = session.sessionId;
    try {
      window.localStorage.setItem(SESSION_STORAGE_KEY, session.sessionId);
    } catch {
      // Session preference is a progressive enhancement in demo mode.
    }
    this.notify();
    return session;
  }
}

export const demoRuntime = new DemoRuntime();
