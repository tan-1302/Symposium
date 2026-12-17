import type { AppSession } from "@/domain/identity";
import type { KnowledgeServiceApi } from "@/application/services/knowledge-service";
import type { DataMode } from "@/config/runtime";

export interface DemoSessionOption {
  readonly sessionId: string;
  readonly userId: string;
  readonly workspaceId: string;
  readonly displayName: string;
  readonly workspaceName: string;
}

/** Demo-only capabilities exposed through the generic application context. */
export interface DemoCapabilities {
  readonly sessions: readonly DemoSessionOption[];
  switchSession(sessionId: string): Promise<void>;
  resetDemoData(): Promise<void>;
  simulateReadFailure(): void;
  simulateLayoutWriteFailure(): void;
  simulateResearchWriteFailure(): void;
}

export interface ApplicationCapabilities {
  /** Absent in API mode; demo controls render nothing without it. */
  readonly demo?: DemoCapabilities;
}

/**
 * Features depend on this adapter-neutral runtime only. Demo and future HTTP
 * composition roots construct it; no screen imports a concrete adapter.
 */
export interface ApplicationRuntime {
  readonly mode: DataMode;
  readonly session: AppSession;
  readonly knowledge: KnowledgeServiceApi;
  readonly relationshipAliases: Readonly<Record<string, string>>;
  initialize(): Promise<void>;
  readonly capabilities: ApplicationCapabilities;
}
