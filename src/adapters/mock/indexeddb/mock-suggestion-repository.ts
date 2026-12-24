import type { IDBPDatabase } from "idb";

import type { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { openAuthorizedDemoDatabase } from "@/adapters/mock/indexeddb/authorized-database";
import type {
  ConnectionMemberRecord,
  ConnectionRecord,
  DemoDB,
  ObservationRecord,
  SuggestionRecord,
} from "@/adapters/mock/indexeddb/schema";
import type {
  SuggestionFilter,
  SuggestionRepository,
} from "@/application/ports/suggestion-repository";
import {
  connectionSchema,
  defaultLinkStyle,
  type Connection,
  type LinkStyle,
} from "@/domain/graph";
import {
  acceptSuggestionInputSchema,
  deterministicSuggestionFingerprint,
  generateSuggestionsInputSchema,
  rejectSuggestionInputSchema,
  SUGGESTION_GENERATE_LIMIT,
  SUGGESTION_PROVENANCE,
  suggestionDefaultRationale,
  suggestionEvidenceSchema,
  suggestionSchema,
  type AcceptSuggestionInput,
  type GenerateSuggestionsInput,
  type RejectSuggestionInput,
  type Suggestion,
  type SuggestionAcceptance,
} from "@/domain/suggestions";
import {
  mutationOptionsSchema,
  parseContract,
  SymposiumError,
  type MutationOptions,
  type UUID,
} from "@/domain/contracts";

export interface MockSuggestionRepositoryOptions {
  readonly database: DemoDatabase;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly createId?: () => UUID;
  readonly now?: () => string;
  readonly beforeRead?: () => void;
}

const STOPWORDS = new Set([
  "the", "and", "that", "this", "with", "from", "into", "over", "under",
  "about", "after", "before", "between", "through", "their", "there",
  "these", "those", "have", "has", "had", "been", "were", "will", "would",
  "could", "should", "when", "where", "which", "while", "what", "your",
  "they", "them", "then", "than", "also", "more", "most", "only", "very",
  "just", "like", "some", "such", "each", "other", "because", "being",
  "does", "done", "make", "made", "too", "can", "may", "might", "must",
  "not", "but", "for", "are", "was", "is", "of", "to", "in", "on", "at",
  "by", "as", "or", "an", "a", "it", "its", "be", "we", "our", "you",
  "how", "who", "why", "all", "any", "one", "two", "use", "used", "using",
]);

const TOKEN_PATTERN = /[a-z0-9]+/g;
const MIN_TOKEN_LENGTH = 3;

function abortIfNeeded(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("The operation was aborted.", "AbortError");
  }
}

function tokensOfText(value: string | null): string[] {
  if (!value) return [];
  const tokens = value.toLocaleLowerCase().match(TOKEN_PATTERN) ?? [];
  return tokens.filter(
    (token) => token.length >= MIN_TOKEN_LENGTH && !STOPWORDS.has(token),
  );
}

interface LexicalProfile {
  readonly tagTokens: Map<string, string>;
  readonly dimensionToken: string | null;
  readonly titleTokens: Map<string, string>;
  readonly summaryTokens: Map<string, string>;
}

function tagDisplay(tag: string): string {
  return tag.trim();
}

function buildProfile(record: {
  title: string;
  safeSummary: string;
  dimension: string | null;
  tags: readonly string[];
}): LexicalProfile {
  const tagTokens = new Map<string, string>();
  for (const tag of record.tags) {
    const cleaned = tagDisplay(tag);
    for (const token of tokensOfText(cleaned)) {
      if (!tagTokens.has(token)) tagTokens.set(token, cleaned);
    }
  }

  const dimensionTokens = tokensOfText(record.dimension);
  const titleTokens = new Map<string, string>();
  for (const token of tokensOfText(record.title)) {
    if (!titleTokens.has(token)) titleTokens.set(token, token);
  }
  const summaryTokens = new Map<string, string>();
  for (const token of tokensOfText(record.safeSummary)) {
    if (!summaryTokens.has(token)) summaryTokens.set(token, token);
  }

  return {
    tagTokens,
    dimensionToken: dimensionTokens[0] ?? null,
    titleTokens,
    summaryTokens,
  };
}

interface CandidateScore {
  readonly target: ObservationRecord;
  readonly score: number;
  readonly terms: readonly string[];
}

function scoreCandidate(
  source: LexicalProfile,
  targetRecord: ObservationRecord,
): CandidateScore | null {
  const target = buildProfile(targetRecord);
  const termWeights = new Map<string, number>();

  const add = (token: string, weight: number, display: string) => {
    const current = termWeights.get(token) ?? 0;
    if (weight > current) termWeights.set(token, weight);
    // Preserve the most descriptive display spelling for shared tags.
    if (weight >= 4 && !termWeights.has(`display:${token}`)) {
      termWeights.set(`display:${token}`, 1);
      termDisplay.set(token, display);
    }
  };
  const termDisplay = new Map<string, string>();

  for (const [token, display] of source.tagTokens) {
    if (target.tagTokens.has(token)) add(token, 5, display);
  }
  if (
    source.dimensionToken &&
    target.dimensionToken &&
    source.dimensionToken === target.dimensionToken
  ) {
    add(source.dimensionToken, 3, source.dimensionToken);
  }
  for (const token of source.titleTokens.keys()) {
    if (target.titleTokens.has(token)) add(token, 4, token);
  }
  for (const token of source.summaryTokens.keys()) {
    if (target.summaryTokens.has(token)) add(token, 2, token);
  }

  const tokens = [...termWeights.keys()].filter(
    (key) => !key.startsWith("display:"),
  );
  if (tokens.length === 0) return null;

  const sorted = tokens.sort(
    (left, right) =>
      (termWeights.get(right) ?? 0) - (termWeights.get(left) ?? 0) ||
      left.localeCompare(right),
  );
  const score = sorted.reduce(
    (total, token) => total + (termWeights.get(token) ?? 0),
    0,
  );
  const terms = sorted.slice(0, 12).map((token) => termDisplay.get(token) ?? token);
  return { target: targetRecord, score, terms: [...new Set(terms)] };
}

function toSuggestionDto(record: SuggestionRecord): Suggestion {
  return parseContract(
    suggestionSchema,
    {
      id: record.id,
      sourceObservationId: record.sourceObservationId,
      targetObservationId: record.targetObservationId,
      proposedKind: record.proposedKind,
      proposedTitle: record.proposedTitle,
      proposedRationale: record.proposedRationale,
      proposedStyle: record.proposedStyle,
      evidence: record.evidence,
      state: record.state,
      fingerprint: record.fingerprint,
      provenance: record.provenance,
      acceptedConnectionId: record.acceptedConnectionId,
      version: record.version,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    },
    "suggestion",
  );
}

function pairKey(left: UUID, right: UUID): string {
  return [left, right].sort((a, b) => a.localeCompare(b)).join(":");
}

function sortSuggestions(suggestions: readonly Suggestion[]): Suggestion[] {
  return [...suggestions].sort(
    (left, right) =>
      right.updatedAt.localeCompare(left.updatedAt) ||
      left.id.localeCompare(right.id),
  );
}

export class MockSuggestionRepository implements SuggestionRepository {
  private readonly createId: () => UUID;
  private readonly now: () => string;

  constructor(private readonly options: MockSuggestionRepositoryOptions) {
    this.createId = options.createId ?? (() => crypto.randomUUID());
    this.now = options.now ?? (() => new Date().toISOString());
  }

  private async open(): Promise<IDBPDatabase<DemoDB>> {
    return openAuthorizedDemoDatabase(this.options.database, { userId: this.options.userId, workspaceId: this.options.workspaceId });
  }

  async listSuggestions(
    filter: SuggestionFilter = {},
    signal?: AbortSignal,
  ): Promise<Suggestion[]> {
    abortIfNeeded(signal);
    this.options.beforeRead?.();
    const db = await this.open();
    const records = filter.state
      ? await db.getAllFromIndex("suggestions", "by-workspace-state", [
          this.options.workspaceId,
          filter.state,
        ])
      : await db.getAllFromIndex(
          "suggestions",
          "by-workspace",
          this.options.workspaceId,
        );

    const scoped = records.filter((record) => {
      if (
        filter.sourceObservationId &&
        record.sourceObservationId !== filter.sourceObservationId &&
        record.targetObservationId !== filter.sourceObservationId
      ) {
        return false;
      }
      return true;
    });

    abortIfNeeded(signal);
    return sortSuggestions(scoped.map(toSuggestionDto));
  }

  /**
   * Generates deterministic lexical candidates for one explicitly selected
   * node. Only safe graph metadata is read (never rawContext, revisions,
   * sources or Stage 2); existing pairs and fingerprints are never duplicated.
   */
  async generateSuggestions(
    input: GenerateSuggestionsInput,
    options: MutationOptions,
  ): Promise<Suggestion[]> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      generateSuggestionsInputSchema,
      input,
      "suggestion generation",
    );
    parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    const db = await this.open();
    const tx = db.transaction(
      ["observations", "connections", "suggestions"],
      "readwrite",
    );

    try {
      const observationStore = tx.objectStore("observations");
      const connectionStore = tx.objectStore("connections");
      const suggestionStore = tx.objectStore("suggestions");

      const source = await observationStore.get(parsed.sourceObservationId);
      if (
        !source ||
        source.workspaceId !== this.options.workspaceId ||
        source.status === "archived"
      ) {
        throw new SymposiumError(
          "not_found",
          "The selected observation was not found in this workspace.",
        );
      }

      const observations = (
        await observationStore
          .index("by-workspace")
          .getAll(this.options.workspaceId)
      ).filter((record) => record.status !== "archived");

      const connections = (
        await connectionStore
          .index("by-workspace")
          .getAll(this.options.workspaceId)
      ).filter((record) => record.status !== "archived");

      const existingSuggestions = await suggestionStore
        .index("by-workspace")
        .getAll(this.options.workspaceId);
      const existingFingerprints = new Set(
        existingSuggestions.map((record) => record.fingerprint),
      );
      const existingPairs = new Set(
        existingSuggestions.map((record) =>
          pairKey(record.sourceObservationId, record.targetObservationId),
        ),
      );
      const connectedPairs = new Set(
        connections.flatMap((record) => {
          const pairs: string[] = [];
          for (let index = 0; index < record.memberIds.length; index += 1) {
            for (let other = index + 1; other < record.memberIds.length; other += 1) {
              pairs.push(pairKey(record.memberIds[index]!, record.memberIds[other]!));
            }
          }
          return pairs;
        }),
      );

      const sourceProfile = buildProfile(source);
      const scored: CandidateScore[] = [];
      for (const candidate of observations) {
        if (candidate.id === source.id) continue;
        if (connectedPairs.has(pairKey(source.id, candidate.id))) continue;
        if (existingPairs.has(pairKey(source.id, candidate.id))) continue;
        const score = scoreCandidate(sourceProfile, candidate);
        if (score) scored.push(score);
      }

      const limit = parsed.limit ?? SUGGESTION_GENERATE_LIMIT;
      // Bounded per-source budget: repeated generation for the same selected
      // node never accumulates candidates past the explicit limit.
      const existingForSource = existingSuggestions.filter(
        (record) => record.sourceObservationId === source.id,
      ).length;
      const remaining = Math.max(0, limit - existingForSource);
      if (remaining === 0) {
        await tx.done;
        return [];
      }
      const selected = scored
        .sort(
          (left, right) =>
            right.score - left.score ||
            left.target.title.localeCompare(right.target.title) ||
            left.target.id.localeCompare(right.target.id),
        )
        .slice(0, remaining);

      const created: Suggestion[] = [];
      const now = this.now();
      for (const candidate of selected) {
        const fingerprint = deterministicSuggestionFingerprint(
          source.id,
          candidate.target.id,
          candidate.terms,
        );
        if (existingFingerprints.has(fingerprint)) continue;

        const rationale = suggestionDefaultRationale(
          source.title,
          candidate.target.title,
          candidate.terms,
        ).slice(0, 9_500);
        const evidence = parseContract(
          suggestionEvidenceSchema,
          {
            sharedTerms: candidate.terms,
            summary: `Shared safe metadata terms: ${candidate.terms.join(", ")}. Simulated lexical candidate; not a semantic or verified claim.`,
          },
          "suggestion evidence",
        );
        const style: LinkStyle = defaultLinkStyle;
        const suggestion = parseContract(
          suggestionSchema,
          {
            id: this.createId(),
            sourceObservationId: source.id,
            targetObservationId: candidate.target.id,
            proposedKind: "self-string",
            proposedTitle: null,
            proposedRationale: rationale,
            proposedStyle: style,
            evidence,
            state: "pending",
            fingerprint,
            provenance: SUGGESTION_PROVENANCE,
            acceptedConnectionId: null,
            version: 1,
            createdAt: now,
            updatedAt: now,
          },
          "suggestion",
        );
        const record: SuggestionRecord = {
          ...suggestion,
          workspaceId: this.options.workspaceId,
          createdBy: this.options.userId,
        };
        await suggestionStore.put(record);
        existingFingerprints.add(fingerprint);
        existingPairs.add(pairKey(source.id, candidate.target.id));
        created.push(suggestion);
      }

      await tx.done;
      return created;
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  /**
   * Accepts a pending suggestion once, creating exactly one canonical
   * Self-String and marking the suggestion accepted atomically. A repeated
   * accept (including concurrent overlapping calls serialized by IndexedDB)
   * returns the already-created connection and never duplicates it.
   */
  async acceptSuggestion(
    id: UUID,
    input: AcceptSuggestionInput,
    options: MutationOptions,
  ): Promise<SuggestionAcceptance> {
    abortIfNeeded(options.signal);
    const parsed = parseContract(
      acceptSuggestionInputSchema,
      input,
      "suggestion acceptance",
    );
    parseContract(
      mutationOptionsSchema,
      { idempotencyKey: options.idempotencyKey },
      "idempotency options",
    );

    const db = await this.open();
    const tx = db.transaction(
      [
        "suggestions",
        "observations",
        "connections",
        "connectionMembers",
      ],
      "readwrite",
    );

    try {
      const suggestionStore = tx.objectStore("suggestions");
      const observationStore = tx.objectStore("observations");
      const connectionStore = tx.objectStore("connections");
      const memberStore = tx.objectStore("connectionMembers");

      const record = await suggestionStore.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Suggestion was not found.");
      }

      if (record.state === "accepted") {
        const existing = record.acceptedConnectionId
          ? await connectionStore.get(record.acceptedConnectionId)
          : undefined;
        if (
          !existing ||
          existing.workspaceId !== this.options.workspaceId
        ) {
          throw new SymposiumError(
            "internal",
            "The accepted suggestion's connection could not be loaded.",
          );
        }
        await tx.done;
        return {
          suggestion: toSuggestionDto(record),
          connection: connectionFromRecord(existing),
        };
      }

      if (record.state === "rejected") {
        throw new SymposiumError(
          "conflict",
          "A rejected suggestion cannot be accepted. Generate a fresh suggestion instead.",
        );
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The suggestion changed since it was loaded. Reload and try again.",
        );
      }

      for (const observationId of [
        record.sourceObservationId,
        record.targetObservationId,
      ]) {
        const observation = await observationStore.get(observationId);
        if (
          !observation ||
          observation.workspaceId !== this.options.workspaceId ||
          observation.status === "archived"
        ) {
          throw new SymposiumError(
            "validation",
            "A suggested endpoint is no longer active in this workspace.",
          );
        }
      }

      const now = this.now();
      const title =
        parsed.title === undefined ? record.proposedTitle : parsed.title;
      const connection = parseContract(
        connectionSchema,
        {
          id: this.createId(),
          kind: "self-string",
          title,
          safeSummary: record.evidence.summary.slice(0, 2_000),
          rationale: parsed.rationale ?? record.proposedRationale,
          style: parsed.style ?? record.proposedStyle,
          memberIds: [
            record.sourceObservationId,
            record.targetObservationId,
          ],
          status: "draft",
          activeRevisionId: null,
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        "suggested self-string",
      );

      const connectionRecord: ConnectionRecord = {
        ...connection,
        workspaceId: this.options.workspaceId,
        createdBy: this.options.userId,
      };
      await connectionStore.put(connectionRecord);
      for (const [ordinal, observationId] of connection.memberIds.entries()) {
        const member: ConnectionMemberRecord = {
          key: `${connection.id}:${observationId}`,
          workspaceId: this.options.workspaceId,
          connectionId: connection.id,
          observationId,
          ordinal,
        };
        await memberStore.put(member);
      }

      const updatedSuggestion = parseContract(
        suggestionSchema,
        {
          ...toSuggestionDto(record),
          state: "accepted",
          acceptedConnectionId: connection.id,
          version: record.version + 1,
          updatedAt: now,
        },
        "suggestion",
      );
      await suggestionStore.put({
        ...updatedSuggestion,
        workspaceId: this.options.workspaceId,
        createdBy: record.createdBy,
      } satisfies SuggestionRecord);
      await tx.done;

      return { suggestion: updatedSuggestion, connection };
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  async rejectSuggestion(
    id: UUID,
    input: RejectSuggestionInput,
    signal?: AbortSignal,
  ): Promise<Suggestion> {
    abortIfNeeded(signal);
    const parsed = parseContract(
      rejectSuggestionInputSchema,
      input,
      "suggestion rejection",
    );
    const db = await this.open();
    const tx = db.transaction("suggestions", "readwrite");

    try {
      const store = tx.objectStore("suggestions");
      const record = await store.get(id);
      if (!record || record.workspaceId !== this.options.workspaceId) {
        throw new SymposiumError("not_found", "Suggestion was not found.");
      }
      if (record.state === "rejected") {
        await tx.done;
        return toSuggestionDto(record);
      }
      if (record.state === "accepted") {
        throw new SymposiumError(
          "conflict",
          "An accepted suggestion cannot be rejected.",
        );
      }
      if (record.version !== parsed.expectedVersion) {
        throw new SymposiumError(
          "conflict",
          "The suggestion changed since it was loaded. Reload and try again.",
        );
      }

      const updated = parseContract(
        suggestionSchema,
        {
          ...toSuggestionDto(record),
          state: "rejected",
          version: record.version + 1,
          updatedAt: this.now(),
        },
        "suggestion",
      );
      await store.put({
        ...updated,
        workspaceId: this.options.workspaceId,
        createdBy: record.createdBy,
      } satisfies SuggestionRecord);
      await tx.done;
      return updated;
    } catch (error) {
      await this.settleFailedTransaction(tx);
      throw error;
    }
  }

  private async settleFailedTransaction(tx: {
    abort(): void;
    done: Promise<unknown>;
  }): Promise<void> {
    try {
      tx.abort();
    } catch {
      // Already completed or aborted.
    }
    try {
      await tx.done;
    } catch {
      // Expected AbortError; the caller re-throws the original failure.
    }
  }
}

function connectionFromRecord(record: ConnectionRecord): Connection {
  return parseContract(
    connectionSchema,
    record.kind === "self-string"
      ? {
          id: record.id,
          kind: "self-string",
          title: record.title,
          safeSummary: record.safeSummary,
          rationale: record.rationale,
          style: record.style,
          memberIds: [...record.memberIds],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          version: record.version,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        }
      : {
          id: record.id,
          kind: "connection",
          title: record.title,
          safeSummary: record.safeSummary,
          memberIds: [...record.memberIds],
          status: record.status,
          activeRevisionId: record.activeRevisionId,
          version: record.version,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        },
    "connection",
  );
}
