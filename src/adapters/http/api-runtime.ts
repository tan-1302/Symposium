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
} from "@/adapters/http/attachment-repository";
import {
  HttpActivityRepository,
  HttpChecklistRepository,
  HttpCollectionRepository,
  HttpNotesRepository,
} from "@/adapters/http/workspace-repositories";
import { HttpAccountRepository } from "@/adapters/http/account-repository";
import { HttpAdminRepository } from "@/adapters/http/admin-repository";
import {
  UnsupportedClusterRepository,
  UnsupportedGenerationRepository,
  UnsupportedSuggestionRepository,
} from "@/adapters/http/unsupported-repositories";
import { unsupportedOperation } from "@/adapters/http/mappers";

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
      onUnauthenticated: (error) => {
        this.authClient.handleUnauthenticated(error);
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

  private bindServiceToSession<T extends object>(
    service: T,
    session: AppSession,
  ): T {
    const epoch = this.authClient.getSessionEpoch();
    const wrap = (target: object): object =>
      new Proxy(target, {
        get: (current, property, receiver) => {
          const value = Reflect.get(current, property, receiver);
          if (typeof value === "function") {
            return async (...args: unknown[]) => {
              this.assertSessionActive(session, epoch);
              const result = await (
                value as (...params: unknown[]) => unknown
              ).apply(current, args);
              // Never deliver an in-flight result from a session that was
              // invalidated, expired or switched while the request ran.
              this.assertSessionActive(session, epoch);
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
            return wrap(value as object);
          }
          return value;
        },
      });
    return wrap(service) as T;
  }

  createKnowledgeService(sessionOverride?: AppSession) {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    const service = new KnowledgeService({
      graph: new HttpGraphRepository(this.client),
      learning: new HttpLearningRepository(this.client),
      research: new HttpResearchRepository(this.client),
      sources: new HttpSourceRepository(this.client),
      attachments: new HttpAttachmentRepository(this.client, {
        fetchImpl: this.fetchImpl,
        apiBaseUrl: this.baseUrl,
      }),
      generation: new UnsupportedGenerationRepository(),
      clusters: new UnsupportedClusterRepository(),
      suggestions: new UnsupportedSuggestionRepository(),
      session,
    });
    return this.bindServiceToSession(service, session);
  }

  createWorkspaceService(sessionOverride?: AppSession) {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    const service = createWorkspaceService({
      session,
      notes: new HttpNotesRepository(this.client),
      checklists: new HttpChecklistRepository(this.client),
      collections: new HttpCollectionRepository(this.client),
      activity: new HttpActivityRepository(this.client),
      attachments: new HttpAttachmentService(this.client, {
        fetchImpl: this.fetchImpl,
        apiBaseUrl: this.baseUrl,
      }),
    });
    return this.bindServiceToSession(service, session);
  }

  createAccountService(sessionOverride?: AppSession): AccountServiceApi {
    const session = sessionOverride ?? this.authClient.getSnapshot();
    const service = new HttpAccountRepository({
      client: this.client,
      userId: session.userId as UUID,
      workspaceId: session.workspaceId as UUID,
      now: this.now,
    });
    return this.bindServiceToSession(service, session);
  }

  createAdminService(actorIdOverride?: UUID): AdminServiceApi {
    const session = this.authClient.getSnapshot();
    const actorId = actorIdOverride ?? (session.userId as UUID);
    const service = new HttpAdminRepository({
      client: this.client,
      actorId,
    });
    const boundSession =
      session.userId === actorId
        ? session
        : { ...session, userId: actorId };
    return this.bindServiceToSession(service, boundSession);
  }
}

export const API_MODE_GUEST_SESSION: AppSession = API_GUEST_SESSION;
