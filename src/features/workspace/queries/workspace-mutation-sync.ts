"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

export type WorkspaceMutationResource = "notes" | "checklists" | "collections";

const CHANNEL_NAME = "symposium.workspace.mutations.v1";
const MESSAGE_KIND = "workspace-mutation";

function tabId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `tab-${Math.random().toString(36).slice(2)}`;
}

const THIS_TAB = tabId();

interface WorkspaceMutationMessage {
  readonly kind: typeof MESSAGE_KIND;
  readonly senderId: string;
  readonly workspaceId: string;
  readonly userId: string;
  readonly resources: readonly WorkspaceMutationResource[];
}

/**
 * Notifies other same-origin tabs about committed workspace mutations so
 * their infinite lists reset to a fresh snapshot instead of continuing against
 * stale offsets. Cross-tab delivery is complementary to per-continuation
 * snapshot validation and is strictly scoped by workspace and actor.
 */
export function broadcastWorkspaceMutation(
  session: { readonly workspaceId: string; readonly userId: string },
  resources: readonly WorkspaceMutationResource[],
): void {
  if (typeof BroadcastChannel === "undefined" || resources.length === 0) {
    return;
  }
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const message: WorkspaceMutationMessage = {
      kind: MESSAGE_KIND,
      senderId: THIS_TAB,
      workspaceId: session.workspaceId,
      userId: session.userId,
      resources: [...new Set(resources)],
    };
    channel.postMessage(message);
    channel.close();
  } catch {
    // Cross-tab notifications are best-effort; snapshot validation remains
    // authoritative when BroadcastChannel is unavailable.
  }
}

export function useWorkspaceMutationSync(
  workspaceId: string,
  userId: string,
): void {
  const queryClient = useQueryClient();
  React.useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    let channel: BroadcastChannel;
    try {
      channel = new BroadcastChannel(CHANNEL_NAME);
    } catch {
      return;
    }
    channel.onmessage = (event: MessageEvent) => {
      const data = event.data as Partial<WorkspaceMutationMessage> | null;
      if (
        !data ||
        data.kind !== MESSAGE_KIND ||
        data.senderId === THIS_TAB ||
        data.workspaceId !== workspaceId ||
        data.userId !== userId
      ) {
        return;
      }
      const resources = Array.isArray(data.resources) ? data.resources : [];
      if (resources.includes("notes")) {
        void queryClient.resetQueries({
          queryKey: ["workspace", "notes", workspaceId, userId],
        });
        void queryClient.resetQueries({
          queryKey: ["workspace-backlinks", "notes", workspaceId, userId],
        });
      }
      if (resources.includes("checklists")) {
        void queryClient.resetQueries({
          queryKey: ["workspace", "checklists", workspaceId, userId],
        });
        void queryClient.invalidateQueries({
          queryKey: ["workspace-backlinks", "checklist-items", workspaceId, userId],
        });
      }
      if (resources.includes("collections")) {
        void queryClient.resetQueries({
          queryKey: ["workspace", "collections", workspaceId, userId],
        });
      }
    };
    return () => {
      channel.onmessage = null;
      channel.close();
    };
  }, [queryClient, workspaceId, userId]);
}
