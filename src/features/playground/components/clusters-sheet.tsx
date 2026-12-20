"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import type { Cluster, ClusterMember } from "@/domain/clusters";
import type { GraphNodeDTO } from "@/domain/graph";
import {
  useClusterMutations,
  useClusters,
} from "@/features/playground/queries/use-clusters";
import { useGraphViewStore } from "@/features/playground/state/graph-view-store";

interface ClustersSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodes: readonly GraphNodeDTO[];
}

function errorMessage(error: unknown): string {
  return isSymposiumError(error) ? error.message : toUserMessage(error);
}

function ClusterRow({
  cluster,
  nodes,
  collapsed,
  onToggleCollapse,
  onDeleted,
}: {
  cluster: Cluster;
  nodes: readonly GraphNodeDTO[];
  collapsed: boolean;
  onToggleCollapse: () => void;
  onDeleted: (clusterId: string) => void;
}) {
  const mutations = useClusterMutations();
  const nodeTitle = React.useMemo(
    () => new Map(nodes.map((node) => [node.id, node.title] as const)),
    [nodes],
  );
  const [name, setName] = React.useState(cluster.name);
  const [selectedMemberId, setSelectedMemberId] = React.useState("");
  const [confirmDelete, setConfirmDelete] = React.useState(false);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const memberIds = new Set(cluster.members.map((member) => member.observationId));
  const candidates = nodes.filter((node) => !memberIds.has(node.id));

  const runUpdate = async (
    input: Parameters<typeof mutations.updateCluster.mutateAsync>[0]["input"],
    success: string,
  ) => {
    setError(null);
    setNotice(null);
    try {
      await mutations.updateCluster.mutateAsync({ id: cluster.id, input });
      setNotice(success);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const saveName = async () => {
    await runUpdate(
      { expectedVersion: cluster.version, name },
      "Cluster renamed.",
    );
  };

  const addMember = async () => {
    if (!selectedMemberId || memberIds.has(selectedMemberId)) return;
    const members: ClusterMember[] = [
      ...cluster.members,
      { observationId: selectedMemberId, isPrimary: false },
    ];
    await runUpdate(
      { expectedVersion: cluster.version, members },
      "Member added. The observation itself was not changed.",
    );
    setSelectedMemberId("");
  };

  const removeMember = async (observationId: string) => {
    const members = cluster.members.filter(
      (member) => member.observationId !== observationId,
    );
    await runUpdate(
      { expectedVersion: cluster.version, members },
      "Member removed from this cluster only. The observation was not deleted.",
    );
  };

  const makePrimary = async (observationId: string) => {
    const members = cluster.members.map((member) =>
      member.observationId === observationId
        ? { ...member, isPrimary: true }
        : member,
    );
    await runUpdate(
      { expectedVersion: cluster.version, members },
      "Primary visual group updated.",
    );
  };

  const deleteCluster = async () => {
    setError(null);
    setNotice(null);
    try {
      await mutations.deleteCluster.mutateAsync({
        id: cluster.id,
        expectedVersion: cluster.version,
      });
      setConfirmDelete(false);
      onDeleted(cluster.id);
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  return (
    <article
      className="glass-inset rounded-2xl p-3.5"
      data-testid={`cluster-row-${cluster.id}`}
      data-collapsed={collapsed ? "true" : "false"}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="truncate text-ui font-medium text-foreground">{cluster.name}</h3>
          <p className="label-mono mt-0.5 text-[10px] text-subtle-foreground">
            {cluster.members.length} {cluster.members.length === 1 ? "member" : "members"} · v{cluster.version}
          </p>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-pressed={collapsed}
          data-testid={`cluster-collapse-${cluster.id}`}
          onClick={onToggleCollapse}
        >
          {collapsed ? "Expand" : "Collapse"}
        </Button>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <Input
          aria-label={`Rename ${cluster.name}`}
          value={name}
          maxLength={80}
          className="h-10"
          data-testid={`cluster-rename-${cluster.id}`}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid={`cluster-save-${cluster.id}`}
          disabled={
            mutations.updateCluster.isPending ||
            name.trim().length === 0 ||
            name.trim() === cluster.name
          }
          onClick={() => void saveName()}
        >
          Save name
        </Button>
      </div>

      <ul className="mt-3 space-y-1.5" aria-label={`Members of ${cluster.name}`}>
        {cluster.members.length === 0 ? (
          <li className="text-caption text-muted-foreground">No members yet.</li>
        ) : (
          cluster.members.map((member) => (
            <li
              key={member.observationId}
              className="flex items-center justify-between gap-2 rounded-xl border border-hairline px-2.5 py-1.5"
            >
              <span className="min-w-0">
                <span className="block truncate text-ui-sm text-foreground">
                  {nodeTitle.get(member.observationId) ?? "Unavailable or archived observation"}
                </span>
                {member.isPrimary ? (
                  <Badge tone="outline" className="mt-1">Primary</Badge>
                ) : null}
              </span>
              <span className="flex shrink-0 items-center gap-1">
                {!member.isPrimary ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-testid={`cluster-member-primary-${cluster.id}-${member.observationId}`}
                    disabled={mutations.updateCluster.isPending}
                    onClick={() => void makePrimary(member.observationId)}
                  >
                    Set primary
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  data-testid={`cluster-member-remove-${cluster.id}-${member.observationId}`}
                  disabled={mutations.updateCluster.isPending}
                  onClick={() => void removeMember(member.observationId)}
                >
                  Remove
                </Button>
              </span>
            </li>
          ))
        )}
      </ul>

      <div className="mt-3 flex items-center gap-2">
        <label className="sr-only" htmlFor={`cluster-add-${cluster.id}`}>
          Add observation to {cluster.name}
        </label>
        <select
          id={`cluster-add-${cluster.id}`}
          value={selectedMemberId}
          className="glass-inset h-10 min-w-0 flex-1 rounded-xl px-3 text-ui-sm text-foreground outline-none focus-ring"
          data-testid={`cluster-member-select-${cluster.id}`}
          onChange={(event) => setSelectedMemberId(event.target.value)}
        >
          <option value="">Choose observation…</option>
          {candidates.map((node) => (
            <option key={node.id} value={node.id}>
              {node.title}
            </option>
          ))}
        </select>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid={`cluster-member-add-${cluster.id}`}
          disabled={
            !selectedMemberId ||
            mutations.updateCluster.isPending ||
            candidates.length === 0
          }
          onClick={() => void addMember()}
        >
          Add
        </Button>
      </div>

      {notice ? (
        <p role="status" className="mt-2 text-caption text-muted-foreground">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="mt-2 text-caption text-foreground">
          {error}
        </p>
      ) : null}

      <div className="mt-3 border-t border-hairline pt-2.5">
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              data-testid={`cluster-delete-confirm-${cluster.id}`}
              disabled={mutations.deleteCluster.isPending}
              onClick={() => void deleteCluster()}
            >
              Confirm delete cluster
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmDelete(false)}
            >
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-testid={`cluster-delete-${cluster.id}`}
            onClick={() => setConfirmDelete(true)}
          >
            Delete cluster (keeps observations)
          </Button>
        )}
      </div>
    </article>
  );
}

export function ClustersSheet({
  open,
  onOpenChange,
  nodes,
}: ClustersSheetProps) {
  const clusters = useClusters();
  const mutations = useClusterMutations();
  const collapsedClusterIds = useGraphViewStore(
    (state) => state.collapsedClusterIds,
  );
  const toggleCollapsed = useGraphViewStore(
    (state) => state.toggleClusterCollapsed,
  );
  const setCollapsedClusterIds = useGraphViewStore(
    (state) => state.setCollapsedClusterIds,
  );
  const filters = useGraphViewStore((state) => state.filters);
  const setFilters = useGraphViewStore((state) => state.setFilters);

  const [name, setName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const idempotencyKey = React.useRef<string | null>(null);

  const createCluster = async (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    setError(null);
    setNotice(null);
    idempotencyKey.current ??= crypto.randomUUID();
    try {
      await mutations.createCluster.mutateAsync({
        input: { name: trimmed },
        idempotencyKey: idempotencyKey.current,
      });
      idempotencyKey.current = null;
      setName("");
      setNotice("Cluster created. Add members below; observations are never copied.");
    } catch (caught) {
      setError(errorMessage(caught));
    }
  };

  const handleDeleted = (clusterId: string) => {
    setCollapsedClusterIds(
      collapsedClusterIds.filter((id) => id !== clusterId),
    );
    if (filters.clusterIds?.includes(clusterId)) {
      setFilters({
        ...filters,
        clusterIds: filters.clusterIds.filter((id) => id !== clusterId),
      });
    }
    setNotice("Cluster deleted. Member observations and relationships remain intact.");
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="left" className="w-[400px] overflow-y-auto" data-testid="clusters-sheet">
        <SheetHeader>
          <SheetTitle>Clusters</SheetTitle>
          <SheetDescription>
            Manual thematic groups over canonical observations. A thought may belong to
            multiple clusters; at most one is its primary visual group. Collapsing hides
            members without deleting relationships.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 px-5 pb-6">
          <form onSubmit={(event) => void createCluster(event)} className="flex items-center gap-2">
            <label className="sr-only" htmlFor="new-cluster-name">
              New cluster name
            </label>
            <Input
              id="new-cluster-name"
              value={name}
              maxLength={80}
              placeholder="e.g. Questions about light"
              data-testid="cluster-name-input"
              onChange={(event) => setName(event.target.value)}
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              data-testid="cluster-create-button"
              disabled={mutations.createCluster.isPending || name.trim().length === 0}
            >
              Create
            </Button>
          </form>

          {notice ? (
            <p role="status" className="text-caption text-muted-foreground">{notice}</p>
          ) : null}
          {error ? (
            <p role="alert" className="text-caption text-foreground">{error}</p>
          ) : null}

          {clusters.isPending ? (
            <p className="text-ui-sm text-muted-foreground">Loading clusters…</p>
          ) : clusters.isError ? (
            <p role="alert" className="text-ui-sm text-muted-foreground">
              {errorMessage(clusters.error)}
            </p>
          ) : (clusters.data ?? []).length === 0 ? (
            <p className="text-ui-sm text-muted-foreground">
              No manual clusters yet. Create one to organize observations thematically.
            </p>
          ) : (
            <div className="space-y-3">
              {(clusters.data ?? []).map((cluster) => (
                <ClusterRow
                  key={`${cluster.id}:${cluster.version}`}
                  cluster={cluster}
                  nodes={nodes}
                  collapsed={collapsedClusterIds.includes(cluster.id)}
                  onToggleCollapse={() => toggleCollapsed(cluster.id)}
                  onDeleted={handleDeleted}
                />
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
