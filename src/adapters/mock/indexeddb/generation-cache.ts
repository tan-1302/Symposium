import { canonicalJson, type UUID } from "@/domain/contracts";
import {
  isSimulatedProvenance,
  SIMULATED_GENERATION_CACHE_SCHEMA_VERSION,
  SIMULATED_GENERATION_POLICY_VERSION,
  type GenerationCacheStatus,
} from "@/domain/generation";

import {
  buildFixtureFromKey,
  normalizeSimulationTitle,
  validateSimulatedFixture,
  type SimulatedResearchFixture,
} from "@/adapters/mock/fixtures/generation-fixtures";
import type { GenerationCacheRecord } from "@/adapters/mock/indexeddb/schema";

export interface CacheIdentityMember {
  readonly id: UUID;
  readonly title: string;
  readonly version: number;
}

export interface CacheIdentityInput {
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly entityType: "observation" | "connection";
  readonly fixtureKey: string;
  readonly fixtureVersion: string;
  readonly observationTitle?: string;
  readonly members?: readonly CacheIdentityMember[];
}

function fnv1aHex(value: string, seed: number): string {
  let hash = seed >>> 0;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

/**
 * Deterministic local cache-key hash. This is a demo-only, non-cryptographic
 * 128-bit combination of canonical identity fields; the future server cache
 * must use a cryptographic hash of the same canonical inputs.
 */
export function hashCacheIdentitySync(value: unknown): string {
  const canonical = canonicalJson(value);
  return [
    fnv1aHex(canonical, 0x811c9dc5),
    fnv1aHex(canonical, 0x9e3779b9),
    fnv1aHex(canonical, 0x85ebca6b),
    fnv1aHex(canonical, 0xc2b2ae35),
  ].join("");
}

export function expectedFixtureVersion(fixtureKey: string): string {
  return buildFixtureFromKey(fixtureKey)?.provenance.generatorVersion ?? "1";
}

function cacheIdentityObject(input: CacheIdentityInput) {
  return input.entityType === "observation"
    ? {
        namespace: "symposium/simulated-generation-cache",
        schemaVersion: SIMULATED_GENERATION_CACHE_SCHEMA_VERSION,
        policyVersion: SIMULATED_GENERATION_POLICY_VERSION,
        workspaceId: input.workspaceId,
        requestedBy: input.userId,
        entityType: "observation",
        operation: "observation",
        fixtureKey: input.fixtureKey,
        fixtureVersion: input.fixtureVersion,
        language: "default",
        inputs: {
          kind: "observation",
          title: normalizeSimulationTitle(input.observationTitle ?? ""),
        },
      }
    : {
        namespace: "symposium/simulated-generation-cache",
        schemaVersion: SIMULATED_GENERATION_CACHE_SCHEMA_VERSION,
        policyVersion: SIMULATED_GENERATION_POLICY_VERSION,
        workspaceId: input.workspaceId,
        requestedBy: input.userId,
        entityType: "connection",
        operation: "connection",
        fixtureKey: input.fixtureKey,
        fixtureVersion: input.fixtureVersion,
        language: "default",
        inputs: {
          kind: "connection",
          members: (input.members ?? []).map((member) => ({
            id: member.id,
            title: normalizeSimulationTitle(member.title),
            version: member.version,
          })),
        },
      };
}

/**
 * Full canonical identity retained alongside cache records so a hash match is
 * verified against exact inputs (including normalization, ordering, versions
 * and scope) before a cached result can be reused.
 */
export function buildSimulatedCacheIdentity(input: CacheIdentityInput): string {
  return canonicalJson(cacheIdentityObject(input));
}

export function buildSimulatedCacheKey(input: CacheIdentityInput): string {
  return `v${SIMULATED_GENERATION_CACHE_SCHEMA_VERSION}:${hashCacheIdentitySync(cacheIdentityObject(input))}`;
}

export function generationCacheRecordKey(
  workspaceId: UUID,
  userId: UUID,
  cacheKey: string,
): string {
  return `${workspaceId}:${userId}:${cacheKey}`;
}

export interface CacheRecordExpectation {
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly entityType: "observation" | "connection";
  readonly fixtureKey: string;
  readonly canonicalIdentity: string;
}

export type CacheValidationResult =
  | {
      readonly status: "hit";
      readonly fixture: SimulatedResearchFixture;
    }
  | {
      readonly status: Extract<
        GenerationCacheStatus,
        "incompatible" | "unavailable"
      >;
    };

export function validateGenerationCacheRecord(
  record: GenerationCacheRecord | undefined,
  expected: CacheRecordExpectation,
): CacheValidationResult {
  if (!record || typeof record !== "object" || !record.document) {
    return { status: "unavailable" };
  }
  if (
    record.workspaceId !== expected.workspaceId ||
    record.requestedBy !== expected.userId ||
    record.entityType !== expected.entityType ||
    record.fixtureKey !== expected.fixtureKey ||
    record.operation !== expected.entityType
  ) {
    return { status: "incompatible" };
  }
  // Legacy records without full canonical identity evidence are not reused.
  if (
    !record.canonicalIdentity ||
    record.canonicalIdentity !== expected.canonicalIdentity
  ) {
    return { status: "incompatible" };
  }
  if (
    record.schemaVersion !== SIMULATED_GENERATION_CACHE_SCHEMA_VERSION ||
    record.policyVersion !== SIMULATED_GENERATION_POLICY_VERSION ||
    record.fixtureVersion !== expectedFixtureVersion(expected.fixtureKey)
  ) {
    return { status: "incompatible" };
  }
  const fixture: SimulatedResearchFixture = {
    fixtureKey: record.fixtureKey,
    entityType: record.entityType,
    displayTitle: record.displayTitle,
    stage1: record.document.stage1,
    stage2: record.document.stage2,
    sources: record.document.sources,
    provenance: record.document.provenance,
  };
  try {
    if (!isSimulatedProvenance(fixture.provenance)) {
      return { status: "unavailable" };
    }
    validateSimulatedFixture(fixture);
  } catch {
    return { status: "unavailable" };
  }
  return { status: "hit", fixture };
}

export function buildGenerationCacheRecord(input: {
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly cacheKey: string;
  readonly canonicalIdentity: string;
  readonly fixture: SimulatedResearchFixture;
  readonly now: string;
  readonly existing?: GenerationCacheRecord;
}): GenerationCacheRecord {
  const { fixture } = input;
  return {
    key: generationCacheRecordKey(
      input.workspaceId,
      input.userId,
      input.cacheKey,
    ),
    workspaceId: input.workspaceId,
    requestedBy: input.userId,
    cacheKey: input.cacheKey,
    canonicalIdentity: input.canonicalIdentity,
    entityType: fixture.entityType,
    operation: fixture.entityType,
    schemaVersion: SIMULATED_GENERATION_CACHE_SCHEMA_VERSION,
    policyVersion: SIMULATED_GENERATION_POLICY_VERSION,
    fixtureVersion: fixture.provenance.generatorVersion ?? "1",
    fixtureKey: fixture.fixtureKey,
    displayTitle: fixture.displayTitle,
    document: {
      stage1: fixture.stage1,
      stage2: fixture.stage2,
      sources: fixture.sources,
      provenance: fixture.provenance,
    },
    createdAt: input.existing?.createdAt ?? input.now,
    updatedAt: input.now,
    lastHitAt: input.existing?.lastHitAt ?? null,
    hitCount: input.existing?.hitCount ?? 0,
  };
}

export function markGenerationCacheHit(
  record: GenerationCacheRecord,
  now: string,
): GenerationCacheRecord {
  return {
    ...record,
    lastHitAt: now,
    updatedAt: now,
    hitCount: record.hitCount + 1,
  };
}
