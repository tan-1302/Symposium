"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type { ChecklistItem } from "@/domain/checklist";
import type { NoteSummary } from "@/domain/notes";
import type { AttachmentServerDTO } from "@/domain/workspace-attachments";

export interface EntityOption {
  readonly ref: EntityRef;
  readonly kind: string;
  readonly title: string;
  readonly safeSummary: string;
  readonly archived: boolean;
}

export function workspaceEntitiesKey(workspaceId: string, userId: string) {
  return ["workspace-entities", workspaceId, userId] as const;
}

export function useWorkspaceEntityOptions() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<EntityOption[]>({
    queryKey: workspaceEntitiesKey(session.workspaceId, session.userId),
    staleTime: 10_000,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      const data = await runtime.knowledge.getPlaygroundData({
        limit: 100,
        signal,
      });
      const options: EntityOption[] = [];
      for (const node of data.snapshot.nodes) {
        options.push({
          ref: { type: "observation", id: node.id },
          kind: node.kind,
          title: node.title,
          safeSummary: node.safeSummary,
          archived: node.status === "archived",
        });
      }
      for (const link of data.snapshot.relationships) {
        options.push({
          ref: { type: "connection", id: link.id },
          kind: link.kind,
          title: link.title ?? link.kind.replace(/-/g, " "),
          safeSummary: link.safeSummary,
          archived: link.status === "archived",
        });
      }
      return options;
    },
  });
}

export function entityNotesKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "workspace-backlinks",
    "notes",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function useEntityNotes(entityRef: EntityRef | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<NoteSummary[]>({
    queryKey: entityRef
      ? entityNotesKey(session.workspaceId, session.userId, entityRef)
      : (["workspace-backlinks", "notes", "none"] as const),
    enabled: entityRef !== null,
    queryFn: async ({ signal }) => {
      if (!entityRef) return [];
      await runtime.initialize();
      const result = await runtime.workspace.listNotes(
        {
          entityType: entityRef.type,
          entityId: entityRef.id,
          status: "all",
          limit: 100,
        },
        signal,
      );
      return result.items;
    },
  });
}

export interface EntityChecklistBacklink {
  readonly checklistId: string;
  readonly checklistTitle: string;
  readonly checklistStatus: "active" | "archived";
  readonly checklistVersion: number;
  readonly item: ChecklistItem;
}

export function entityChecklistItemsKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "workspace-backlinks",
    "checklist-items",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function useEntityChecklistItems(entityRef: EntityRef | null) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<EntityChecklistBacklink[]>({
    queryKey: entityRef
      ? entityChecklistItemsKey(session.workspaceId, session.userId, entityRef)
      : (["workspace-backlinks", "checklist-items", "none"] as const),
    enabled: entityRef !== null,
    queryFn: async ({ signal }) => {
      if (!entityRef) return [];
      await runtime.initialize();
      const list = await runtime.workspace.listChecklists(
        { status: "all", limit: 100 },
        signal,
      );
      const checklists = await Promise.all(
        list.items.slice(0, 50).map(async (summary) => {
          try {
            return await runtime.workspace.getChecklist(summary.id, signal);
          } catch {
            return null;
          }
        }),
      );
      const matches: EntityChecklistBacklink[] = [];
      for (const checklist of checklists) {
        if (!checklist) continue;
        for (const item of checklist.items) {
          if (
            item.entities.some(
              (ref) => ref.type === entityRef.type && ref.id === entityRef.id,
            )
          ) {
            matches.push({
              checklistId: checklist.id,
              checklistTitle: checklist.title,
              checklistStatus: checklist.status,
              checklistVersion: checklist.version,
              item,
            });
          }
        }
      }
      return matches.sort((a, b) => {
        const byUpdated = b.item.updatedAt.localeCompare(a.item.updatedAt);
        return byUpdated !== 0 ? byUpdated : a.item.id.localeCompare(b.item.id);
      });
    },
  });
}

export function workspaceAttachmentsKey(
  workspaceId: string,
  userId: string,
  parentType: string,
  parentId: string,
) {
  return [
    "workspace-attachments",
    workspaceId,
    userId,
    parentType,
    parentId,
  ] as const;
}

/**
 * Creates temporary object URLs only for ready attachments visible to the
 * active session and revokes them on change/unmount.
 */
export function useWorkspaceAttachmentUrls(
  attachments: readonly AttachmentServerDTO[],
): ReadonlyMap<string, string> {
  const runtime = useApplicationRuntime();
  const [urls, setUrls] = React.useState<ReadonlyMap<string, string>>(
    () => new Map(),
  );
  const attachmentsRef = React.useRef(attachments);
  React.useEffect(() => {
    attachmentsRef.current = attachments;
  });
  const signature = attachments
    .filter((item) => item.state === "ready")
    .map((item) => `${item.id}:${item.state}:${item.updatedAt}`)
    .join("|");

  React.useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    async function load() {
      const ready = attachmentsRef.current.filter(
        (item) => item.state === "ready",
      );
      const pairs = await Promise.all(
        ready.map(async (item) => {
          try {
            const blob = await runtime.workspace.readAttachmentBytes(item.id);
            const url = URL.createObjectURL(blob);
            if (cancelled) {
              URL.revokeObjectURL(url);
              return null;
            }
            created.push(url);
            return [item.id, url] as const;
          } catch {
            return null;
          }
        }),
      );
      if (cancelled) return;
      const next = new Map<string, string>();
      for (const pair of pairs) {
        if (pair) next.set(pair[0], pair[1]);
      }
      setUrls(next);
    }
    void load();
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [signature, runtime]);

  return urls;
}
