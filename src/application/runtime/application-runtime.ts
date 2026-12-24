import type { AppSession } from "@/domain/identity";
import type { AuthState } from "@/domain/account";
import type { KnowledgeServiceApi } from "@/application/services/knowledge-service";
import type { WorkspaceServiceApi } from "@/application/services/workspace-service";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { AdminServiceApi } from "@/application/services/admin-service";
import type { AuthServiceApi } from "@/application/services/auth-service";
import type { DataMode } from "@/config/runtime";

export interface DemoSessionOption {
  readonly sessionId: string;
  readonly userId: string;
  readonly workspaceId: string;
  readonly displayName: string;
  readonly workspaceName: string;
}

export type DemoGenerationFault = "validation" | "publication" | "transient";

export interface DemoGenerationControlSnapshot {
  readonly holdBeforePublish: boolean;
  readonly nextFault: DemoGenerationFault | null;
  readonly corruptNextFixture: boolean;
  readonly quotaAllowance: number | null;
}

/** Demo-only simulated generation controls; absent in API mode. */
export interface DemoGenerationControls {
  holdBeforePublish(): void;
  releaseHeldGeneration(): void;
  failNextGeneration(fault: DemoGenerationFault): void;
  corruptNextFixture(): void;
  clearFaults(): void;
  snapshot(): DemoGenerationControlSnapshot;
  setQuotaAllowance(units: number): void;
  resetQuota(): Promise<void>;
  clearCache(): Promise<number>;
}

/** Demo-only capabilities exposed through the generic application context. */
export interface DemoCapabilities {
  readonly sessions: readonly DemoSessionOption[];
  switchSession(sessionId: string): Promise<void>;
  resetDemoData(): Promise<void>;
  simulateReadFailure(): void;
  simulateLayoutWriteFailure(): void;
  simulateResearchWriteFailure(): void;
  /** Demo-only fault injection for FE-08/FE-09 save/error recovery. */
  simulateWorkspaceWriteFailure?(): void;
  simulateWorkspaceReadFailure?(): void;
  readonly generation?: DemoGenerationControls;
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
  /** Safe authentication state and mock auth operations (FE-11). */
  readonly authState: AuthState;
  readonly auth: AuthServiceApi;
  readonly knowledge: KnowledgeServiceApi;
  /** FE-08/FE-09 Notes, Checklist, Collections, activity and attachment service. */
  readonly workspace: WorkspaceServiceApi;
  /** FE-10 personal profile, settings, credentials, usage and export service. */
  readonly account: AccountServiceApi;
  /** FE-11 administrator service; every method verifies the persisted role. */
  readonly admin: AdminServiceApi;
  readonly relationshipAliases: Readonly<Record<string, string>>;
  initialize(): Promise<void>;
  readonly capabilities: ApplicationCapabilities;
}
