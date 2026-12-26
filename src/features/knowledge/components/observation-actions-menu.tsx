"use client";

import * as React from "react";
import {
  Archive,
  MoreHorizontal,
  Trash2,
} from "lucide-react";

import { cn } from "@/lib/utils";
import type { EntityRef } from "@/domain/contracts";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";

/**
 * Contextual overflow menu for an Observation or Self-Observation in its
 * research workspace. Reuses the shared Archive preview and permanent Delete
 * confirmation sheet; the Delete item only exists when the connected adapter
 * genuinely supports permanent deletion.
 */
export function ObservationActionsMenu({
  entityRef,
  archived,
  kindLabel,
}: {
  entityRef: EntityRef;
  archived: boolean;
  kindLabel: string;
}) {
  const runtime = useApplicationRuntime();
  const openArchive = useKnowledgeEditorStore((state) => state.openArchive);
  const openDelete = useKnowledgeEditorStore((state) => state.openDelete);
  const canDelete = runtime.knowledge.permanentDeletion.observations;
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const kindLower = kindLabel.toLowerCase();

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus({ preventScroll: true });
        return;
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      const items = [
        ...(menuRef.current?.querySelectorAll<HTMLElement>(
          '[role="menuitem"]:not([disabled])',
        ) ?? []),
      ];
      if (items.length === 0) return;
      event.preventDefault();
      const activeIndex = items.indexOf(
        document.activeElement as HTMLElement,
      );
      const direction = event.key === "ArrowDown" ? 1 : -1;
      const nextIndex =
        activeIndex < 0
          ? 0
          : (activeIndex + direction + items.length) % items.length;
      items[nextIndex]?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const frame = window.requestAnimationFrame(() => {
      menuRef.current
        ?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')
        ?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  function closeAndRestoreFocus() {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        className="glass flex size-9 items-center justify-center rounded-[10px] text-muted-foreground outline-none transition-colors hover:text-foreground focus-ring"
        data-glass=""
        data-pointer=""
        data-testid="observation-actions-menu-button"
        aria-label={`More actions for this ${kindLower}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <MoreHorizontal className="size-4" strokeWidth={1.8} aria-hidden="true" />
      </button>

      {open ? (
        <div
          ref={menuRef}
          role="menu"
          aria-label={`${kindLabel} actions`}
          data-testid="observation-actions-menu"
          className="glass-floating motion-pop-enter absolute top-full right-0 z-50 mt-2 w-[248px] rounded-xl p-1.5"
        >
          {!archived ? (
            <button
              type="button"
              role="menuitem"
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-ui-sm text-foreground outline-none transition-colors hover:bg-surface-recessed focus-visible:bg-surface-recessed"
              data-testid="observation-menu-archive"
              onClick={() => {
                closeAndRestoreFocus();
                openArchive(entityRef);
              }}
            >
              <Archive
                className="size-4 shrink-0 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Archive {kindLower}…
            </button>
          ) : null}
          {canDelete ? (
            <button
              type="button"
              role="menuitem"
              className={cn(
                "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-ui-sm text-danger outline-none transition-colors hover:bg-surface-recessed focus-visible:bg-surface-recessed",
              )}
              data-testid="observation-menu-delete"
              onClick={() => {
                closeAndRestoreFocus();
                openDelete(entityRef);
              }}
            >
              <Trash2
                className="size-4 shrink-0"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              Delete {kindLower} permanently…
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
