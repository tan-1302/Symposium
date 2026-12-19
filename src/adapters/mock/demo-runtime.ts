import type { AppSession, DemoSession } from "@/domain/identity";
import { SymposiumError } from "@/domain/contracts";

import type { IdentityPort } from "@/application/ports/identity-port";
import { KnowledgeService } from "@/application/services/knowledge-service";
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
  private failNextLayoutWrite = false;
  private failNextResearchWrite = false;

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
      session: asAppSession(session),
    });
  }

  failNextRead(): void {
    this.failNextGraphRead = true;
  }

  failNextLayoutWriteOnce(): void {
    this.failNextLayoutWrite = true;
  }

  failNextResearchWriteOnce(): void {
    this.failNextResearchWrite = true;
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
