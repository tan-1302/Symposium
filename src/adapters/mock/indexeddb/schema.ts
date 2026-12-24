/**
 * Versioned IndexedDB schema for the development-only demo database.
 *
 * Store families mirror the relational families in the database guide so a
 * future HTTP adapter can implement the same ports. This is not production
 * security and never stores real credentials.
 */
import type { DBSchema, IDBPDatabase } from "idb";

import type {
  EntityRef,
  IdempotencyRecord,
  ISODate,
  UUID,
} from "@/domain/contracts";
import type { RichDoc } from "@/domain/content";
import type { AttachmentMimeType, AttachmentState } from "@/domain/attachments";
import type {
  AttachmentParentType,
  AttachmentCleanupItem,
} from "@/domain/workspace-attachments";
import type { Note } from "@/domain/notes";
import type { Checklist, ChecklistItem } from "@/domain/checklist";
import type { ActivityEvent, Collection } from "@/domain/collections";
import type {
  Connection,
  GraphViewKey,
  GraphViewport,
  Observation,
} from "@/domain/graph";
import type { ResearchEntry, Stage1, Stage2 } from "@/domain/research";
import type {
  GenerationCacheStatus,
  GenerationJobState,
  GenerationOperation,
} from "@/domain/generation";
import type { ClusterStyle } from "@/domain/clusters";
import type { Suggestion } from "@/domain/suggestions";
import type { SimulatedFixtureSource } from "@/adapters/mock/fixtures/generation-fixtures";

export const DEFAULT_DEMO_DB_NAME = "symposium-demo";
/**
 * v9 adds additive workspace productivity stores (notes, checklist items,
 * collections, activity and attachment cleanup) for FE-08/FE-09. v8 added
 * additive status/kind keyset indexes used for bounded graph pages
 * (FE-07-R1). v7 added manual graph clusters and deterministic simulated
 * suggestions (FE-07). v6 added quota buckets/cache entries; v5 added
 * generation jobs; v4 attachments; v3 idempotency. All upgrades are additive.
 */
export const DEMO_DB_VERSION = 9;
export const DEMO_FIXTURE_VERSION = 1;

export type ObservationRecord = Observation & {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
};

export type ConnectionRecord = Connection & {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
};

export interface ConnectionMemberRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly connectionId: UUID;
  readonly observationId: UUID;
  readonly ordinal: number;
}

export interface WorkspaceRecord {
  readonly id: UUID;
  readonly ownerId: UUID;
  readonly name: string;
  readonly createdAt: ISODate;
}

export interface LayoutRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly viewKey: GraphViewKey;
  readonly viewport: GraphViewport;
  readonly version: number;
  readonly updatedAt: ISODate;
}

export interface LayoutPositionRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly layoutId: UUID;
  readonly observationId: UUID;
  readonly x: number;
  readonly y: number;
  readonly pinned: boolean;
}

export interface RevisionRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
  readonly revisionNo: number;
  readonly stage1: Stage1 | null;
  readonly stage2: Stage2 | null;
  /**
   * Immutable membership at publication time (D04). FE-03B records preserve it;
   * FE-05 membership editing never rewrites this snapshot.
   */
  readonly memberSnapshot?: {
    readonly memberIds: readonly UUID[];
    readonly inputVersions?: Readonly<Record<string, number>>;
  } | null;
  readonly schemaVersion: number;
  readonly provenance: Readonly<Record<string, string>>;
  readonly createdBy: UUID;
  readonly createdAt: ISODate;
}

export interface RevealRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly userId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
  readonly revisionId: UUID;
  readonly revealedAt: ISODate;
}

export interface SourceRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
  readonly title: string;
  readonly url: string | null;
  readonly authors: readonly string[];
  readonly publisher: string | null;
  readonly publishedAt: ISODate | null;
  readonly retrievedAt: ISODate | null;
  readonly sourceType: "web" | "manual" | "photo";
  readonly snippet: string | null;
}

export interface SourceLinkRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly sourceId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
  readonly revisionId: UUID | null;
  readonly citationKey: string | null;
  readonly visibility: "pre_reveal" | "post_reveal";
}

export interface AttachmentRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
  readonly entityType: AttachmentParentType;
  readonly entityId: UUID;
  /** Present for observation/connection parents (FE-04 shared DTO parity). */
  readonly entityRef?: EntityRef;
  readonly filename: string;
  readonly mime: AttachmentMimeType;
  readonly bytes: number;
  readonly state: AttachmentState | "deleting";
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
  readonly data?: ArrayBuffer;
  readonly storagePath?: string;
  readonly expiresAt?: ISODate;
}

export interface AttachmentCleanupRecord extends AttachmentCleanupItem {
  readonly workspaceId: UUID;
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
}

export interface NoteRecord
  extends Omit<Note, "entities"> {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
  readonly plainText: string;
}

export interface NoteEntityRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly noteId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
}

export interface ChecklistRecord
  extends Omit<Checklist, "items"> {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
}

export interface ChecklistItemRecord
  extends Omit<ChecklistItem, "entities"> {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
}

export interface ChecklistItemEntityRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly itemId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
}

export interface CollectionRecord
  extends Omit<Collection, "members"> {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
}

export interface CollectionMemberRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly collectionId: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
  readonly ordinal: number;
}

export interface ActivityEventRecord extends ActivityEvent {
  readonly workspaceId: UUID;
}

export interface ResearchEntryRecord extends ResearchEntry {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
  readonly entityType: EntityRef["type"];
  readonly entityId: UUID;
  readonly entityRef: EntityRef;
  readonly content: RichDoc;
}

export interface GenerationJobRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly requestedBy: UUID;
  readonly operation: GenerationOperation;
  readonly target: EntityRef;
  readonly targetVersion: number;
  readonly memberSnapshot: {
    readonly memberIds: readonly UUID[];
    readonly inputVersions: Readonly<Record<string, number>>;
  } | null;
  readonly fixtureKey: string | null;
  readonly state: GenerationJobState;
  readonly attempt: number;
  readonly maxAttempts: number;
  readonly safeErrorCode: string | null;
  readonly retryable: boolean;
  readonly result: EntityRef | null;
  readonly revisionId: UUID | null;
  readonly cacheStatus?: GenerationCacheStatus | null;
  readonly cacheKey?: string | null;
  readonly cacheIdentity?: string | null;
  readonly quotaUnits?: number;
  readonly quotaState?: "none" | "reserved" | "consumed" | "released";
  readonly quotaPeriodKey?: string | null;
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
  readonly startedAt: ISODate | null;
  readonly completedAt: ISODate | null;
}

export interface GenerationQuotaRecord {
  readonly key: string;
  readonly userId: UUID;
  readonly periodKey: string;
  readonly allowance: number;
  readonly used: number;
  readonly reserved: number;
  readonly workspaceUsage: Readonly<
    Record<string, { readonly used: number; readonly reserved: number }>
  >;
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
  readonly resetsAt: ISODate;
}

export interface GenerationCacheDocument {
  readonly stage1: Stage1;
  readonly stage2: Stage2;
  readonly sources: readonly SimulatedFixtureSource[];
  readonly provenance: Readonly<Record<string, string>>;
}

export interface GenerationCacheRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly requestedBy: UUID;
  readonly cacheKey: string;
  readonly canonicalIdentity?: string;
  readonly entityType: EntityRef["type"];
  readonly operation: "observation" | "connection";
  readonly schemaVersion: number;
  readonly policyVersion: string;
  readonly fixtureVersion: string;
  readonly fixtureKey: string;
  readonly displayTitle: string;
  readonly document: GenerationCacheDocument;
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
  readonly lastHitAt: ISODate | null;
  readonly hitCount: number;
}

export interface DemoFixtureMeta {
  readonly fixtureVersion: number;
  readonly seededAt: ISODate;
  readonly workspaceIds: readonly UUID[];
}

export interface ClusterRecord {
  readonly id: UUID;
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
  readonly name: string;
  readonly style: ClusterStyle;
  readonly version: number;
  readonly createdAt: ISODate;
  readonly updatedAt: ISODate;
}

export interface ClusterMemberRecord {
  readonly key: string;
  readonly workspaceId: UUID;
  readonly clusterId: UUID;
  readonly observationId: UUID;
  readonly isPrimary: boolean;
}

export interface SuggestionRecord extends Suggestion {
  readonly workspaceId: UUID;
  readonly createdBy: UUID;
}

export interface DatasetRevisionMeta {
  readonly kind: "dataset-revision";
  readonly workspaceId: UUID;
  readonly dataset: "notes" | "checklists" | "collections";
  readonly revision: number;
  readonly updatedAt: ISODate;
}

export interface MetaRecord {
  readonly key: string;
  /**
   * Fixture markers and dataset revision records have typed shapes; FE-10/
   * FE-11 account/profile/settings/credential metadata/admin records reuse the
   * same transactional key-value store and are validated by their repositories.
   */
  readonly value: unknown;
}

export interface DemoDB extends DBSchema {
  meta: { key: string; value: MetaRecord };
  workspaces: { key: string; value: WorkspaceRecord };
  observations: {
    key: string;
    value: ObservationRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-kind": [string, string];
      "by-workspace-updated": [string, string];
      "by-workspace-status-updated": [
        string,
        string,
        string,
        string,
      ];
      "by-workspace-status-kind-updated": [
        string,
        string,
        string,
        string,
        string,
      ];
    };
  };
  connections: {
    key: string;
    value: ConnectionRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-kind": [string, string];
      "by-workspace-updated": [string, string];
      "by-workspace-status-updated": [
        string,
        string,
        string,
        string,
      ];
    };
  };
  connectionMembers: {
    key: string;
    value: ConnectionMemberRecord;
    indexes: {
      "by-workspace": string;
      "by-connection": [string, string];
      "by-observation": [string, string];
    };
  };
  layouts: {
    key: string;
    value: LayoutRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-user-view": [string, string, string];
    };
  };
  layoutPositions: {
    key: string;
    value: LayoutPositionRecord;
    indexes: {
      "by-layout": [string, string];
      "by-observation": [string, string];
    };
  };
  revisions: {
    key: string;
    value: RevisionRecord;
    indexes: {
      "by-entity": [string, string, string];
      "by-entity-revision": [string, string, string, number];
    };
  };
  reveals: {
    key: string;
    value: RevealRecord;
    indexes: {
      "by-entity": [string, string, string, string];
    };
  };
  sources: {
    key: string;
    value: SourceRecord;
    indexes: { "by-workspace": string };
  };
  sourceLinks: {
    key: string;
    value: SourceLinkRecord;
    indexes: {
      "by-entity": [string, string, string];
    };
  };
  researchEntries: {
    key: string;
    value: ResearchEntryRecord;
    indexes: {
      "by-entity": [string, string, string];
      "by-workspace-updated": [string, string];
    };
  };
  idempotency: {
    key: string;
    value: IdempotencyRecord;
    indexes: {
      "by-workspace": string;
      "by-created": string;
    };
  };
  attachments: {
    key: string;
    value: AttachmentRecord;
    indexes: {
      "by-workspace": string;
      "by-entity": [string, string, string];
    };
  };
  generationJobs: {
    key: string;
    value: GenerationJobRecord;
    indexes: {
      "by-workspace-actor": [string, string];
      "by-target": [string, string, string];
      "by-actor-target": [string, string, string, string];
    };
  };
  generationQuota: {
    key: string;
    value: GenerationQuotaRecord;
    indexes: {
      "by-user": string;
      "by-user-period": [string, string];
    };
  };
  generationCache: {
    key: string;
    value: GenerationCacheRecord;
    indexes: {
      "by-scope": [string, string];
      "by-scope-fixture": [string, string, string];
    };
  };
  clusters: {
    key: string;
    value: ClusterRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-name": [string, string];
    };
  };
  clusterMembers: {
    key: string;
    value: ClusterMemberRecord;
    indexes: {
      "by-workspace": string;
      "by-cluster": [string, string];
      "by-observation": [string, string];
    };
  };
  suggestions: {
    key: string;
    value: SuggestionRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-state": [string, string];
      "by-workspace-source": [string, string];
      "by-fingerprint": [string, string];
    };
  };
  attachmentCleanup: {
    key: string;
    value: AttachmentCleanupRecord;
    indexes: {
      "by-workspace": string;
      "by-attachment": [string, string];
    };
  };
  notes: {
    key: string;
    value: NoteRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-updated": [string, string];
    };
  };
  noteEntities: {
    key: string;
    value: NoteEntityRecord;
    indexes: {
      "by-workspace": string;
      "by-note": [string, string];
      "by-entity": [string, string, string];
    };
  };
  checklists: {
    key: string;
    value: ChecklistRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-updated": [string, string];
    };
  };
  checklistItems: {
    key: string;
    value: ChecklistItemRecord;
    indexes: {
      "by-workspace": string;
      "by-checklist": [string, string];
      "by-checklist-sort": [string, string, number];
    };
  };
  checklistItemEntities: {
    key: string;
    value: ChecklistItemEntityRecord;
    indexes: {
      "by-workspace": string;
      "by-item": [string, string];
      "by-entity": [string, string, string];
    };
  };
  collections: {
    key: string;
    value: CollectionRecord;
    indexes: {
      "by-workspace": string;
      "by-workspace-updated": [string, string];
    };
  };
  collectionMembers: {
    key: string;
    value: CollectionMemberRecord;
    indexes: {
      "by-workspace": string;
      "by-collection": [string, string];
      "by-entity": [string, string, string];
    };
  };
  activityEvents: {
    key: string;
    value: ActivityEventRecord;
    indexes: {
      "by-workspace": string;
      "by-entity": [string, string, string];
    };
  };
}

export function createIndexesV1(db: IDBPDatabase<DemoDB>): void {
  const observations = db.createObjectStore("observations", { keyPath: "id" });
  observations.createIndex("by-workspace", "workspaceId");
  observations.createIndex("by-workspace-kind", ["workspaceId", "kind"]);
  observations.createIndex("by-workspace-updated", [
    "workspaceId",
    "updatedAt",
  ]);

  const connections = db.createObjectStore("connections", { keyPath: "id" });
  connections.createIndex("by-workspace", "workspaceId");
  connections.createIndex("by-workspace-kind", ["workspaceId", "kind"]);
  connections.createIndex("by-workspace-updated", [
    "workspaceId",
    "updatedAt",
  ]);

  const members = db.createObjectStore("connectionMembers", { keyPath: "key" });
  members.createIndex("by-workspace", "workspaceId");
  members.createIndex("by-connection", ["workspaceId", "connectionId"]);
  members.createIndex("by-observation", ["workspaceId", "observationId"]);

  const layouts = db.createObjectStore("layouts", { keyPath: "id" });
  layouts.createIndex("by-workspace", "workspaceId");
  layouts.createIndex("by-workspace-user-view", [
    "workspaceId",
    "userId",
    "viewKey",
  ], {
    unique: true,
  });

  const positions = db.createObjectStore("layoutPositions", { keyPath: "key" });
  positions.createIndex("by-layout", ["workspaceId", "layoutId"]);
  positions.createIndex("by-observation", ["workspaceId", "observationId"]);

  const revisions = db.createObjectStore("revisions", { keyPath: "id" });
  revisions.createIndex("by-entity", [
    "workspaceId",
    "entityType",
    "entityId",
  ]);
  revisions.createIndex(
    "by-entity-revision",
    ["workspaceId", "entityType", "entityId", "revisionNo"],
    { unique: true },
  );

  const reveals = db.createObjectStore("reveals", { keyPath: "key" });
  reveals.createIndex("by-entity", [
    "workspaceId",
    "userId",
    "entityType",
    "entityId",
  ]);

  const sources = db.createObjectStore("sources", { keyPath: "id" });
  sources.createIndex("by-workspace", "workspaceId");

  const links = db.createObjectStore("sourceLinks", { keyPath: "key" });
  links.createIndex("by-entity", ["workspaceId", "entityType", "entityId"]);

  const research = db.createObjectStore("researchEntries", { keyPath: "id" });
  research.createIndex("by-entity", [
    "workspaceId",
    "entityType",
    "entityId",
  ]);
  research.createIndex("by-workspace-updated", ["workspaceId", "updatedAt"]);

  const idempotency = db.createObjectStore("idempotency", {
    keyPath: "scopeKey",
  });
  idempotency.createIndex("by-workspace", "workspaceId");
  idempotency.createIndex("by-created", "createdAt");
}

/**
 * Additive-only migrations. Never drop or clear a store here: user-created
 * local data must survive upgrades. New schema versions append below.
 */
export function migrateDemoDatabase(
  db: IDBPDatabase<DemoDB>,
  oldVersion: number,
  transaction?: {
    objectStore(name: string): unknown;
  },
  newVersion: number = DEMO_DB_VERSION,
): void {
  if (oldVersion < 1 && newVersion >= 1) {
    db.createObjectStore("meta", { keyPath: "key" });
    db.createObjectStore("workspaces", { keyPath: "id" });
    createIndexesV1(db);
  }

  // v2: layouts become unique per workspace + user + view. Existing layout
  // rows are preserved; only the index is replaced inside the upgrade
  // transaction (a second versionchange transaction would abort).
  if (oldVersion > 0 && oldVersion < 2 && newVersion >= 2 && transaction) {
    const store = transaction.objectStore("layouts") as {
      readonly indexNames: DOMStringList;
      deleteIndex(name: string): void;
      createIndex(
        name: string,
        keyPath: string[],
        options?: { unique?: boolean },
      ): unknown;
    };

    if (store.indexNames.contains("by-workspace-view")) {
      store.deleteIndex("by-workspace-view");
    }
    if (!store.indexNames.contains("by-workspace-user-view")) {
      store.createIndex(
        "by-workspace-user-view",
        ["workspaceId", "userId", "viewKey"],
        { unique: true },
      );
    }
  }

  // v3: persistent idempotency records. Existing entity/research/layout data
  // is untouched; only a new store is added.
  if (newVersion >= 3 && !db.objectStoreNames.contains("idempotency")) {
    const idempotency = db.createObjectStore("idempotency", {
      keyPath: "scopeKey",
    });
    idempotency.createIndex("by-workspace", "workspaceId");
    idempotency.createIndex("by-created", "createdAt");
  }

  // v4: local-only attachment lifecycle (metadata + binary content). Existing
  // entity, research, source and idempotency data is untouched.
  if (newVersion >= 4 && !db.objectStoreNames.contains("attachments")) {
    const attachments = db.createObjectStore("attachments", { keyPath: "id" });
    attachments.createIndex("by-workspace", "workspaceId");
    attachments.createIndex("by-entity", [
      "workspaceId",
      "entityType",
      "entityId",
    ]);
  }

  // v5: persistent simulated generation job checkpoints. Existing entity,
  // research, source, reveal, attachment and idempotency data is untouched.
  if (newVersion >= 5 && !db.objectStoreNames.contains("generationJobs")) {
    const jobs = db.createObjectStore("generationJobs", { keyPath: "id" });
    jobs.createIndex("by-workspace-actor", ["workspaceId", "requestedBy"]);
    jobs.createIndex("by-target", ["workspaceId", "target.type", "target.id"]);
    jobs.createIndex("by-actor-target", [
      "workspaceId",
      "requestedBy",
      "target.type",
      "target.id",
    ]);
  }

  // v6: persistent simulated quota buckets and workspace/actor scoped
  // generation cache entries. Existing jobs and all user data are untouched.
  if (newVersion >= 6 && !db.objectStoreNames.contains("generationQuota")) {
    const quota = db.createObjectStore("generationQuota", { keyPath: "key" });
    quota.createIndex("by-user", "userId");
    quota.createIndex("by-user-period", ["userId", "periodKey"]);
  }
  if (newVersion >= 6 && !db.objectStoreNames.contains("generationCache")) {
    const cache = db.createObjectStore("generationCache", { keyPath: "key" });
    cache.createIndex("by-scope", ["workspaceId", "requestedBy"]);
    cache.createIndex("by-scope-fixture", [
      "workspaceId",
      "requestedBy",
      "fixtureKey",
    ]);
  }

  // v7: FE-07 manual clusters and simulated lexical suggestions. All prior
  // stores, quota/cache records, pending generation jobs, attachment bytes,
  // research docs, layouts and reveal records remain untouched.
  if (newVersion >= 7 && !db.objectStoreNames.contains("clusters")) {
    const clusters = db.createObjectStore("clusters", { keyPath: "id" });
    clusters.createIndex("by-workspace", "workspaceId");
    clusters.createIndex("by-workspace-name", ["workspaceId", "name"]);
  }
  if (newVersion >= 7 && !db.objectStoreNames.contains("clusterMembers")) {
    const members = db.createObjectStore("clusterMembers", { keyPath: "key" });
    members.createIndex("by-workspace", "workspaceId");
    members.createIndex("by-cluster", ["workspaceId", "clusterId"]);
    members.createIndex("by-observation", ["workspaceId", "observationId"]);
  }
  if (newVersion >= 7 && !db.objectStoreNames.contains("suggestions")) {
    const suggestions = db.createObjectStore("suggestions", { keyPath: "id" });
    suggestions.createIndex("by-workspace", "workspaceId");
    suggestions.createIndex("by-workspace-state", ["workspaceId", "state"]);
    suggestions.createIndex("by-workspace-source", [
      "workspaceId",
      "sourceObservationId",
    ]);
    suggestions.createIndex("by-fingerprint", ["workspaceId", "fingerprint"], {
      unique: true,
    });
  }

  // v9: FE-08/FE-09 workspace productivity stores. Purely additive: every
  // existing v1-v8 store, record, attachment byte and pending job is untouched.
  if (newVersion >= 9) {
    if (!db.objectStoreNames.contains("notes")) {
      const notes = db.createObjectStore("notes", { keyPath: "id" });
      notes.createIndex("by-workspace", "workspaceId");
      notes.createIndex("by-workspace-updated", ["workspaceId", "updatedAt"]);
    }
    if (!db.objectStoreNames.contains("noteEntities")) {
      const entities = db.createObjectStore("noteEntities", { keyPath: "key" });
      entities.createIndex("by-workspace", "workspaceId");
      entities.createIndex("by-note", ["workspaceId", "noteId"]);
      entities.createIndex("by-entity", [
        "workspaceId",
        "entityType",
        "entityId",
      ]);
    }
    if (!db.objectStoreNames.contains("checklists")) {
      const checklists = db.createObjectStore("checklists", {
        keyPath: "id",
      });
      checklists.createIndex("by-workspace", "workspaceId");
      checklists.createIndex("by-workspace-updated", [
        "workspaceId",
        "updatedAt",
      ]);
    }
    if (!db.objectStoreNames.contains("checklistItems")) {
      const items = db.createObjectStore("checklistItems", { keyPath: "id" });
      items.createIndex("by-workspace", "workspaceId");
      items.createIndex("by-checklist", ["workspaceId", "checklistId"]);
      items.createIndex("by-checklist-sort", [
        "workspaceId",
        "checklistId",
        "sortOrder",
      ]);
    }
    if (!db.objectStoreNames.contains("checklistItemEntities")) {
      const entities = db.createObjectStore("checklistItemEntities", {
        keyPath: "key",
      });
      entities.createIndex("by-workspace", "workspaceId");
      entities.createIndex("by-item", ["workspaceId", "itemId"]);
      entities.createIndex("by-entity", [
        "workspaceId",
        "entityType",
        "entityId",
      ]);
    }
    if (!db.objectStoreNames.contains("collections")) {
      const collections = db.createObjectStore("collections", {
        keyPath: "id",
      });
      collections.createIndex("by-workspace", "workspaceId");
      collections.createIndex("by-workspace-updated", [
        "workspaceId",
        "updatedAt",
      ]);
    }
    if (!db.objectStoreNames.contains("collectionMembers")) {
      const members = db.createObjectStore("collectionMembers", {
        keyPath: "key",
      });
      members.createIndex("by-workspace", "workspaceId");
      members.createIndex("by-collection", ["workspaceId", "collectionId"]);
      members.createIndex("by-entity", [
        "workspaceId",
        "entityType",
        "entityId",
      ]);
    }
    if (!db.objectStoreNames.contains("activityEvents")) {
      const events = db.createObjectStore("activityEvents", {
        keyPath: "id",
      });
      events.createIndex("by-workspace", "workspaceId");
      events.createIndex("by-entity", [
        "workspaceId",
        "entityType",
        "entityId",
      ]);
    }
    if (!db.objectStoreNames.contains("attachmentCleanup")) {
      const cleanup = db.createObjectStore("attachmentCleanup", {
        keyPath: "id",
      });
      cleanup.createIndex("by-workspace", "workspaceId");
      cleanup.createIndex("by-attachment", ["workspaceId", "attachmentId"]);
    }
  }

  // v8: additive keyset indexes for bounded graph retrieval. Index creation
  // backfills existing records inside the upgrade transaction; no records are
  // rewritten or deleted and all v1-v7 stores remain intact.
  if (newVersion >= 8 && transaction) {
    if (db.objectStoreNames.contains("observations")) {
      const observations = transaction.objectStore("observations") as {
        readonly indexNames: DOMStringList;
        createIndex(name: string, keyPath: string[]): unknown;
      };
      if (!observations.indexNames.contains("by-workspace-status-updated")) {
        observations.createIndex("by-workspace-status-updated", [
          "workspaceId",
          "status",
          "updatedAt",
          "id",
        ]);
      }
      if (
        !observations.indexNames.contains("by-workspace-status-kind-updated")
      ) {
        observations.createIndex("by-workspace-status-kind-updated", [
          "workspaceId",
          "status",
          "kind",
          "updatedAt",
          "id",
        ]);
      }
    }
    if (db.objectStoreNames.contains("connections")) {
      const connections = transaction.objectStore("connections") as {
        readonly indexNames: DOMStringList;
        createIndex(name: string, keyPath: string[]): unknown;
      };
      if (!connections.indexNames.contains("by-workspace-status-updated")) {
        connections.createIndex("by-workspace-status-updated", [
          "workspaceId",
          "status",
          "updatedAt",
          "id",
        ]);
      }
    }
  }
}
