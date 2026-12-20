/**
 * FE-07 manual graph cluster port (C05 `clusters.*`, DB D06).
 *
 * Clusters group canonical Observation UUIDs; they are never copies of
 * entities and deleting a cluster or removing a member never deletes an
 * Observation or its relationships.
 */
import type { MutationOptions, UUID, VersionedDeleteOptions } from "@/domain/contracts";
import type {
  Cluster,
  ClusterDeleteResult,
  CreateClusterInput,
  UpdateClusterInput,
} from "@/domain/clusters";

export interface ClusterRepository {
  listClusters(signal?: AbortSignal): Promise<Cluster[]>;
  createCluster(
    input: CreateClusterInput,
    options: MutationOptions,
  ): Promise<Cluster>;
  updateCluster(
    id: UUID,
    input: UpdateClusterInput,
    signal?: AbortSignal,
  ): Promise<Cluster>;
  deleteCluster(
    id: UUID,
    options: VersionedDeleteOptions,
  ): Promise<ClusterDeleteResult>;
}
