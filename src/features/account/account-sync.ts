"use client";

import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";

export type AccountMutationResource =
  | "profile"
  | "settings"
  | "credentials"
  | "usage"
  | "export";

const CHANNEL_NAME = "symposium.account.mutations.v1";
const MESSAGE_KIND = "account-mutation";

function tabId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `tab-${Math.random().toString(36).slice(2)}`;
}

const THIS_TAB = tabId();

interface AccountMutationMessage {
  readonly kind: typeof MESSAGE_KIND;
  readonly senderId: string;
  readonly workspaceId: string;
  readonly userId: string;
  readonly resources: readonly AccountMutationResource[];
}

export function broadcastAccountMutation(
  session: { readonly workspaceId: string; readonly userId: string },
  resources: readonly AccountMutationResource[],
): void {
  if (typeof BroadcastChannel === "undefined" || resources.length === 0) return;
  try {
    const channel = new BroadcastChannel(CHANNEL_NAME);
    const message: AccountMutationMessage = {
      kind: MESSAGE_KIND,
      senderId: THIS_TAB,
      workspaceId: session.workspaceId,
      userId: session.userId,
      resources: [...new Set(resources)],
    };
    channel.postMessage(message);
    channel.close();
  } catch {
    // Cross-tab notifications are best-effort; explicit conflict recovery
    // remains authoritative.
  }
}

/**
 * Keeps same-actor account queries fresh across tabs without copying another
 * account's data: listeners only invalidate their own actor/workspace scope.
 */
export function useAccountMutationSync(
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
      const data = event.data as Partial<AccountMutationMessage> | null;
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
      for (const resource of resources) {
        void queryClient.invalidateQueries({
          queryKey: ["account", resource, workspaceId, userId],
        });
      }
    };
    return () => {
      channel.onmessage = null;
      channel.close();
    };
  }, [queryClient, workspaceId, userId]);
}
