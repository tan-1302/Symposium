"use client";

import {
  SymposiumError,
  type UUID,
} from "@/domain/contracts";
import type { AppSession, DemoSession } from "@/domain/identity";
import type { AuthState, Account } from "@/domain/account";
import { KnowledgeService } from "@/application/services/knowledge-service";
import { createWorkspaceService } from "@/application/services/workspace-service";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { AdminServiceApi } from "@/application/services/admin-service";
import type { AuthResult, AuthServiceApi, RegisterOutcome } from "@/application/services/auth-service";
import type { LoginInput, RegisterInput } from "@/domain/identity";
import { HttpClient } from "@/adapters/http/http-client";
import {
  API_GUEST_SESSION,
  ApiAuthClient,
} from "@/adapters/http/api-auth-client";
import { HttpGraphRepository } from "@/adapters/http/graph-repository";
import { HttpLearningRepository } from "@/adapters/http/learning-repository";
import { HttpResearchRepository } from "@/adapters/http/research-repository";
import { HttpSourceRepository } from "@/adapters/http/source-repository";
import {
  HttpAttachmentRepository,
  HttpAttachmentService,
  type PendingKnowledgeUpload,
} from "@/adapters/http/attachment-repository";
import {
  HttpActivityRepository,
  HttpChecklistRepository,
  HttpCollectionRepository,
  HttpNotesRepository,
} from "@/adapters/http/workspace-repositories";
import { HttpAccountRepository } from "@/adapters/http/account-repository";
import { HttpAdminRepository } from "@/adapters/http/admin-repository";
import { HttpGenerationRepository } from "@/adapters/http/generation-repository";
import {
  UnsupportedClusterRepository,
  UnsupportedSuggestionRepository,
} from "@/adapters/http/unsupported-repositories";
import { unsupportedOperation } from "@/adapters/http/mappers";
import { authContextSupersededError } from "@/adapters/http/request-context";

export interface ApiRuntimeOptions {
  readonly apiBaseUrl: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
  readonly retryDelayMs?: number;
  readonly now?: () => string;
}

/**
 * API composition root. Mirrors the demo runtime's external-store and
 * epoch-scoped service model while delegating every operation to the typed
 * same-origin HTTP client. No IndexedDB or synthetic fixture is referenced.
 */
export class ApiRuntime {
  readonly mode = "api" as const;
  readonly baseUrl: string;
  readonly client: HttpClient;
  readonly authClient: ApiAuthClient;
  private readonly fetchImpl: typeof fetch;
  private readonly now: () => string;
  private pendingKnowledgeUploadsEpoch = -1;
  private pendingKnowledgeUploads = new Map<string, PendingKnowledgeUpload>();

  constructor(options: ApiRuntimeOptions) {
    this.baseUrl = options.apiBaseUrl;
    this.fetchImpl =
      options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.now = options.now ?? (() => new Date().toISOString());
    this.client = new HttpClient({
      baseUrl: options.apiBaseUrl,
      fetchImpl: this.fetchImpl,
      timeoutMs: options.timeoutMs,
      retryDelayMs: options.retryDelayMs,
      onUnauthenticated: (error, context) => {
        this.authClient.handleUnauthenticated(error, context);
      },
    });
    this.authClient = new ApiAuthClient({
      client: this.client,
      now: this.now,
    });
  }

  get auth(): AuthServiceApi {
    return this.authClient;
  }

  getSnapshot = (): AppSession => this.authClient.getSnapshot();

  getServerSnapshot = (): AppSession => this.authClient.getServerSnapshot();

  subscribe = (listener: () => void): (() => void) =>
    this.authClient.subscribe(listener);

  subscribeAuth = (listener: () => void): (() => void) =>
    this.authClient.subscribeAuth(listener);

  getAuthSnapshot = (): AuthState => this.authClient.getAuthSnapshot();

  getAuthServerSnapshot = (): AuthState =>
    this.authClient.getAuthServerSnapshot();

  initialize(): Promise<void> {
    return this.authClient.initialize();
  }

  async refreshAuthorization(): Promise<AuthState> {
    return this.authClient.refreshAuthorization();
  }

  async signIn(input: LoginInput): Promise<AuthResult> {
    return this.authClient.signIn(input);
  }

  async register(input: RegisterInput): Promise<RegisterOutcome> {
    return this.authClient.register(input);
  }

  async signOut(): Promise<void> {
    return this.authClient.signOut();
  }

  async expireSession(): Promise<void> {
    return this.authClient.expireSession();
  }

  listDemoAccounts(): Promise<Account[]> {
    return this.authClient.listDemoAccounts();
  }

  async getSession(): Promise<AppSession> {
    return this.authClient.getSnapshot();
  }

  async listDemoSessions(): Promise<DemoSession[]> {
    return [];
  }

  async switchDemoSession(): Promise<never> {
    throw unsupportedOperation(
      "Demo session switching",
      "API mode uses real server sessions; sign out and sign in instead.",
    );
  }

  getRelationshipAliases(): Readonly<Record<string, string>> {
    return {};
  }

  private assertSessionActive(session: AppSession, epoch: number): void {
    if (!this.authClient.isSessionActive(session, epoch)) {
      throw new SymposiumError(
        "forbidden",
        "This session is no longer active. Protected operations are unavailable.",
      );
    }
  }

  /**
   * Bind a service graph to the captured session epoch. Every method invocation
   * captures one immutable auth context and builds a fresh operation-scoped
   * service graph whose repositories share the context-bound HttpClient. Thus
   * every request inside a multi-request operation (preliminary reads,
   * mutations, retries, upload/download continuations) validates the same
   * originating context before dispatch, across body consumption and before
   * returning a result.
   */
  private bindServiceToSession<T extends object>(
    factory: (client: HttpClient) => T,
    session: AppSession,
  ): T {
    const epoch = this.authClient.getSessionEpoch();
    const probe = factory(this.client);

    const wrap = (target: object, path: readonly string[]): object =>
      new Proxy(target, {
        get: (current, property, receiver) => {
          const value = Reflect.get(current, property, receiver);
          if (typeof value === "function") {
            return async (...args: unknown[]) => {
              // Reject calls through an old service instance before building
              // any operation graph or dispatching any request.
              this.assertSessionActive(session, epoch);
              const authContext = this.authClient.beginProtectedOperation(
                session,
                epoch,
              );
              const boundClient = this.client.bindAuthContext(authContext);
              const operationService = factory(boundClient);
              let holder: unknown = operationService;
              for (const key of path) {
                holder = (holder as Record<string, unknown>)[key];
              }
              const method = (holder as Record<string, unknown>)[String(property)];
              if (typeof method !== "function") {
                throw new SymposiumError(
                  "internal",
                  "The bound operation service is missing the requested method.",
                );
              }
              const result = await (
                method as (...params: unknown[]) => unknown
              ).apply(holder, args);
              // No late result may be delivered after the originating context
              // was invalidated by sign-out, expiry, switch or refresh/switch.
              if (!authContext.isActive()) {
                throw authContextSupersededError();
              }
              return result;
            };
          }
          if (
            value !== null &&
            typeof value === "object" &&
            Object.getPrototypeOf(value) === Object.prototype &&
            Object.values(value as Record<string, unknown>).some(
              (entry) => typeof entry === "function",
            )
          ) {
            return wrap(value as object, [...path, String(property)]);
          }
          return value;
        },
      });
    return wrap(probe, []) as T;
  }

  createKnowledgeService(sessionOverride?: AppSession) {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    const sessionEpoch = this.authClient.getSessionEpoch();
    if (this.pendingKnowledgeUploadsEpoch !== sessionEpoch) {
      // Pending signed tickets are scoped to one authenticated session epoch;
      // switching/signing out discards them so they cannot cross actors.
      this.pendingKnowledgeUploadsEpoch = sessionEpoch;
      this.pendingKnowledgeUploads = new Map<string, PendingKnowledgeUpload>();
    }
    const pendingUploads = this.pendingKnowledgeUploads;
    return this.bindServiceToSession(
      (client) =>
        new KnowledgeService({
          graph: new HttpGraphRepository(client),
          learning: new HttpLearningRepository(client),
          research: new HttpResearchRepository(client),
          sources: new HttpSourceRepository(client),
          attachments: new HttpAttachmentRepository(client, {
            fetchImpl: this.fetchImpl,
            apiBaseUrl: this.baseUrl,
            pendingUploads,
          }),
          generation: new HttpGenerationRepository(client),
          clusters: new UnsupportedClusterRepository(),
          suggestions: new UnsupportedSuggestionRepository(),
          session,
        }),
      session,
    );
  }

  createWorkspaceService(sessionOverride?: AppSession) {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    return this.bindServiceToSession(
      (client) =>
        createWorkspaceService({
          session,
          notes: new HttpNotesRepository(client),
          checklists: new HttpChecklistRepository(client),
          collections: new HttpCollectionRepository(client),
          activity: new HttpActivityRepository(client),
          attachments: new HttpAttachmentService(client, {
            fetchImpl: this.fetchImpl,
            apiBaseUrl: this.baseUrl,
          }),
        }),
      session,
    );
  }

  createAccountService(sessionOverride?: AppSession): AccountServiceApi {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    return this.bindServiceToSession(
      (client) =>
        new HttpAccountRepository({
          client,
          userId: session.userId as UUID,
          workspaceId: session.workspaceId as UUID,
          now: this.now,
        }),
      session,
    );
  }

  createAdminService(actorIdOverride?: UUID): AdminServiceApi {
    const session = this.authClient.getSnapshot();
    const actorId = actorIdOverride ?? (session.userId as UUID);
    const boundSession =
      session.userId === actorId
        ? session
        : { ...session, userId: actorId };
    return this.bindServiceToSession(
      (client) =>
        new HttpAdminRepository({
          client,
          actorId,
        }),
      boundSession,
    );
  }
}

export const API_MODE_GUEST_SESSION: AppSession = API_GUEST_SESSION;
