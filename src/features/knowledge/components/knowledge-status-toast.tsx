"use client";

import { CheckCircle2, X } from "lucide-react";

import { useKnowledgeStatusStore } from "@/features/knowledge/state/knowledge-status-store";

/** Accessible transient confirmation for permanent knowledge deletions. */
export function KnowledgeStatusToast() {
  const message = useKnowledgeStatusStore((state) => state.message);
  const clear = useKnowledgeStatusStore((state) => state.clear);

  if (!message) return null;

  return (
    <div className="pointer-events-none fixed inset-x-0 top-20 z-[60] flex justify-center px-4">
      <div
        role="status"
        aria-live="polite"
        data-testid="knowledge-status-toast"
        className="glass-floating pointer-events-auto flex max-w-[min(460px,calc(100vw-2rem))] items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-ui-sm text-foreground"
      >
        <CheckCircle2
          className="size-4 shrink-0 text-[var(--accent-ink)]"
          strokeWidth={1.8}
          aria-hidden="true"
        />
        <span className="min-w-0 flex-1">{message}</span>
        <button
          type="button"
          aria-label="Dismiss notification"
          onClick={clear}
          className="flex size-6 shrink-0 items-center justify-center rounded-md text-subtle-foreground outline-none transition-colors hover:bg-surface-recessed hover:text-foreground focus-ring"
        >
          <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
