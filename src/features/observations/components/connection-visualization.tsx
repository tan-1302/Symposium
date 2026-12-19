"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import {
  getDimensionLabel,
  getObservationKindLabel,
  getRelationshipKindLabel,
  type GraphSnapshot,
} from "@/domain/graph";
import { cn } from "@/lib/utils";
import type { ConnectionMemberItem } from "@/features/observations/connection-workspace-model";

interface ConnectionVisualizationProps {
  snapshot: GraphSnapshot | null | undefined;
  entity: { id: string; kind: "connection" | "self-string"; memberIds: readonly string[] };
  className?: string;
}

function ConnectionNode({
  member,
  isCenter = false,
  onClick,
}: {
  member: ConnectionMemberItem;
  isCenter?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-center gap-2 p-3 rounded-2xl transition-all focus-ring",
        isCenter
          ? "glass-chrome ring-2 ring-foreground/20"
          : "surface-card hover:glass-interactive",
      )}
      style={{ minWidth: isCenter ? 200 : 160 }}
    >
      <div className="flex items-center gap-1.5">
        <Badge tone="outline" className="text-xs">
          {member.kindLabel}
        </Badge>
        <Badge tone="neutral" className="text-xs">
          Member {member.ordinal + 1}
        </Badge>
      </div>
      <h4 className="text-ui font-medium text-center text-foreground max-w-full truncate">
        {member.title}
      </h4>
      <p className="text-caption text-center text-subtle-foreground max-w-full truncate">
        {member.dimensionLabel ?? "Unassigned dimension"}
      </p>
    </button>
  );
}

export function ConnectionVisualization({
  snapshot,
  entity,
  className,
}: ConnectionVisualizationProps) {
  const members = React.useMemo(() => {
    if (!snapshot) return [];
    const nodeMap = new Map(snapshot.nodes.map((node) => [node.id, node]));
    return entity.memberIds
      .map((memberId, ordinal) => {
        const node = nodeMap.get(memberId);
        if (!node) return null;
        return {
          id: node.id,
          title: node.title,
          kind: node.kind,
          kindLabel: getObservationKindLabel(node.kind),
          dimensionLabel: getDimensionLabel(node.dimension),
          safeSummary: node.safeSummary,
          status: node.status,
          ordinal,
        };
      })
      .filter((item): item is ConnectionMemberItem => item !== null);
  }, [snapshot, entity.memberIds]);

  const kindLabel = getRelationshipKindLabel(entity.kind);

  if (members.length === 0) {
    return (
      <div className={cn("glass-inset rounded-2xl p-6 text-center", className)}>
        <p className="text-ui-sm text-muted-foreground">
          No connected entities available for visualization.
        </p>
      </div>
    );
  }

  if (members.length === 2) {
    return (
      <div className={cn("flex items-center justify-center gap-6 flex-wrap", className)}>
        <ConnectionNode
          member={members[0]}
          onClick={() => {}}
        />
        <div className="flex flex-col items-center gap-1 text-subtle-foreground">
          <span className="label-mono">{kindLabel}</span>
          <div className="w-16 h-px bg-hairline" />
        </div>
        <ConnectionNode
          member={members[1]}
          onClick={() => {}}
        />
      </div>
    );
  }

  const centerIndex = Math.floor(members.length / 2);
  const centerMember = members[centerIndex];
  const otherMembers = members.filter((_, i) => i !== centerIndex);

  return (
    <div className={cn("flex flex-col items-center gap-6", className)}>
      <div className="flex items-center justify-center gap-4 flex-wrap">
        {otherMembers.slice(0, Math.ceil(otherMembers.length / 2)).map((member, i) => (
          <div key={member.id} className="flex items-center gap-2">
            <ConnectionNode member={member} />
            {i < otherMembers.slice(0, Math.ceil(otherMembers.length / 2)).length - 1 && (
              <div className="w-8 h-px bg-hairline" />
            )}
          </div>
        ))}
        <ConnectionNode member={centerMember} isCenter />
        {otherMembers.slice(Math.ceil(otherMembers.length / 2)).map((member, i) => (
          <div key={member.id} className="flex items-center gap-2">
            {i > 0 && <div className="w-8 h-px bg-hairline" />}
            <ConnectionNode member={member} />
          </div>
        ))}
      </div>
      <p className="label-mono text-center text-subtle-foreground">
        {kindLabel} · {members.length} members
      </p>
    </div>
  );
}