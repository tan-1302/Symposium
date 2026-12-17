"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type { AttachmentDTO } from "@/domain/attachments";

export function attachmentsKey(
  workspaceId: string,
  userId: string,
  entityRef: EntityRef,
) {
  return [
    "attachments",
    workspaceId,
    userId,
    entityRef.type,
    entityRef.id,
  ] as const;
}

export function useEntityAttachments(entityRef: EntityRef, enabled = true) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return useQuery<AttachmentDTO[]>({
    queryKey: attachmentsKey(session.workspaceId, session.userId, entityRef),
    enabled,
    queryFn: async ({ signal }) => {
      await runtime.initialize();
      return runtime.knowledge.listAttachments(entityRef, signal);
    },
  });
}

export function useInvalidateAttachments(entityRef: EntityRef) {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  return React.useCallback(
    async () =>
      queryClient.invalidateQueries({
        queryKey: attachmentsKey(session.workspaceId, session.userId, entityRef),
      }),
    [entityRef, queryClient, session.userId, session.workspaceId],
  );
}

/**
 * Creates temporary object URLs only for authorized, ready attachments and
 * revokes them when the attachment set changes or the component unmounts.
 */
export function useAttachmentUrls(
  entityRef: EntityRef,
  attachments: readonly AttachmentDTO[],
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
    .map((item) => `${item.id}:${item.state}:${item.updatedAt}`)
    .join("|");

  React.useEffect(() => {
    let cancelled = false;
    const created: string[] = [];
    const ready = attachmentsRef.current.filter((item) => item.state === "ready");

    async function load() {
      const pairs = await Promise.all(
        ready.map(async (item) => {
          try {
            const content = await runtime.knowledge.readAttachment(
              item.id,
              entityRef,
            );
            const url = URL.createObjectURL(content.blob);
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
  }, [signature, entityRef, runtime]);

  return urls;
}
