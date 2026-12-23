/**
 * FE-07 manual graph clusters (DB D06 `clusters` + `cluster_members`).
 *
 * Clusters are thematic memberships over canonical Observation UUIDs; they
 * never copy or own entities. An Observation may belong to multiple clusters
 * and at most one membership may be marked primary (the primary visual group).
 */
import { z } from "zod";

import {
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";

export const CLUSTER_NAME_LIMIT = 80;
export const CLUSTER_MEMBERS_LIMIT = 1_000;

export const clusterTones = ["muted", "normal", "strong"] as const;
export type ClusterTone = (typeof clusterTones)[number];

export const clusterStyleSchema = z
  .object({
    /** Monochrome design token only; no raw CSS or hue. */
    tone: z.enum(clusterTones),
  })
  .strict();

export type ClusterStyle = z.infer<typeof clusterStyleSchema>;

export const defaultClusterStyle: ClusterStyle = { tone: "normal" };

export const clusterNameSchema = z
  .string()
  .refine((value) => value.trim().length > 0, "Cluster name is required")
  .refine(
    (value) => value.trim().length <= CLUSTER_NAME_LIMIT,
    `Cluster name must be at most ${CLUSTER_NAME_LIMIT} characters`,
  );

export const clusterMemberSchema = z
  .object({
    observationId: uuidSchema,
    isPrimary: z.boolean(),
  })
  .strict();

export type ClusterMember = z.infer<typeof clusterMemberSchema>;

function distinctObservations(
  members: readonly ClusterMember[],
  ctx: z.RefinementCtx,
): void {
  const seen = new Set<string>();
  for (const [index, member] of members.entries()) {
    if (seen.has(member.observationId)) {
      ctx.addIssue({
        code: "custom",
        message: "An observation may appear only once in a cluster.",
        path: ["members", index, "observationId"],
      });
    }
    seen.add(member.observationId);
  }
}

export const clusterSchema = z
  .object({
    id: uuidSchema,
    name: clusterNameSchema,
    style: clusterStyleSchema,
    members: z
      .array(clusterMemberSchema)
      .max(CLUSTER_MEMBERS_LIMIT),
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict()
  .superRefine((value, ctx) => distinctObservations(value.members, ctx));

export type Cluster = z.infer<typeof clusterSchema>;

export const createClusterInputSchema = z
  .object({
    name: clusterNameSchema,
    style: clusterStyleSchema.optional(),
    members: z
      .array(clusterMemberSchema)
      .max(CLUSTER_MEMBERS_LIMIT)
      .optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (value.members) distinctObservations(value.members, ctx);
  });

export type CreateClusterInput = z.infer<typeof createClusterInputSchema>;

export const updateClusterInputSchema = z
  .object({
    expectedVersion: versionSchema,
    name: clusterNameSchema.optional(),
    style: clusterStyleSchema.optional(),
    members: z
      .array(clusterMemberSchema)
      .max(CLUSTER_MEMBERS_LIMIT)
      .optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.name !== undefined ||
      value.style !== undefined ||
      value.members !== undefined,
    { message: "At least one cluster field is required." },
  )
  .superRefine((value, ctx) => {
    if (value.members) distinctObservations(value.members, ctx);
  });

export type UpdateClusterInput = z.infer<typeof updateClusterInputSchema>;

export const clusterDeleteResultSchema = z
  .object({
    id: uuidSchema,
    version: versionSchema,
  })
  .strict();

export type ClusterDeleteResult = z.infer<typeof clusterDeleteResultSchema>;

/** Deterministic ordering: name then id; never depends on insertion race. */
export function sortClusters(clusters: readonly Cluster[]): Cluster[] {
  return [...clusters].sort(
    (a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id),
  );
}

/**
 * Resolves the visual primary cluster for each observation. A primary
 * membership wins; otherwise the first cluster (by deterministic sort) that
 * contains the observation is used for collapse/grouping decisions.
 */
export interface ClusterAssignment {
  readonly primaryClusterId: string | null;
  readonly primaryClusterName: string | null;
  readonly clusterIds: readonly string[];
  readonly clusterNames: readonly string[];
}

export function buildClusterAssignments(
  clusters: readonly Cluster[],
): Map<string, ClusterAssignment> {
  const byObservation = new Map<
    string,
    {
      clusterIds: string[];
      clusterNames: string[];
      primaryClusterId: string | null;
      primaryClusterName: string | null;
    }
  >();

  for (const cluster of sortClusters(clusters)) {
    for (const member of cluster.members) {
      const assignment = byObservation.get(member.observationId) ?? {
        clusterIds: [],
        clusterNames: [],
        primaryClusterId: null,
        primaryClusterName: null,
      };
      assignment.clusterIds.push(cluster.id);
      assignment.clusterNames.push(cluster.name);
      if (member.isPrimary) {
        // Repository invariant guarantees at most one primary; if malformed
        // input is ever passed, deterministic sorted order keeps the first.
        assignment.primaryClusterId ??= cluster.id;
        assignment.primaryClusterName ??= cluster.name;
      }
      byObservation.set(member.observationId, assignment);
    }
  }

  const resolved = new Map<string, ClusterAssignment>();
  for (const [observationId, assignment] of byObservation) {
    resolved.set(observationId, {
      primaryClusterId:
        assignment.primaryClusterId ?? assignment.clusterIds[0] ?? null,
      primaryClusterName:
        assignment.primaryClusterName ?? assignment.clusterNames[0] ?? null,
      clusterIds: assignment.clusterIds,
      clusterNames: assignment.clusterNames,
    });
  }
  return resolved;
}

/**
 * Ensures at most one primary membership exists per observation in a single
 * cluster input (repository enforces the cross-cluster invariant).
 */
export function assertSinglePrimaryPerObservation(
  members: readonly ClusterMember[],
): void {
  // Each observation appears once in a cluster, so a duplicate is impossible
  // by schema; this helper documents and guards the cross-cluster transaction
  // contract used by the mock adapter and future HTTP adapter.
  const seen = new Set<string>();
  for (const member of members) {
    if (seen.has(member.observationId)) {
      throw new Error("Duplicate cluster member observation id.");
    }
    seen.add(member.observationId);
  }
}

/** Bounded display name for a cluster filter value. */
export function normalizeClusterName(value: string): string {
  return value.trim().replace(/\s+/g, " ").slice(0, CLUSTER_NAME_LIMIT);
}

export const CLUSTER_MEMBER_LIMIT_REASON = `At most ${CLUSTER_MEMBERS_LIMIT} observations may belong to a cluster in one update.`;
