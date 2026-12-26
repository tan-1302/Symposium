"use client";

import * as React from "react";
import {
  ChevronDown,
  Database,
  Server,
  ShieldCheck,
  UserRound,
  X,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { DemoDataControls } from "@/features/demo/components/demo-data-controls";

/**
 * Compact header control consolidating workspace identity, signed-in account
 * and data mode. Demo mode uses the established `demo-controls-summary` hook
 * for its local IndexedDB session/reset controls; API mode is visibly distinct
 * and never claims demo storage or falls back to synthetic data.
 */
export function WorkspaceModeControl() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const isDemo = runtime.mode === "demo";
  const [open, setOpen] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const panelRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus({ preventScroll: true });
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const modeLabel = isDemo ? "Demo mode · local IndexedDB" : "API mode · server backend";
  const roleLabel =
    session.role.charAt(0).toUpperCase() + session.role.slice(1);

  return (
    <div
      ref={rootRef}
      className="relative min-w-0"
      data-testid="workspace-mode-control"
    >
      <button
        ref={triggerRef}
        type="button"
        data-testid={isDemo ? "demo-controls-summary" : "workspace-mode-trigger"}
        data-glass=""
        data-pointer=""
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Workspace and data mode: ${session.workspaceName}, ${modeLabel}`}
        onClick={() => setOpen((current) => !current)}
        className="glass-track pointer-lit flex h-10 max-w-[260px] items-center gap-2 rounded-[11px] px-2.5 text-left outline-none focus-ring"
      >
        {isDemo ? (
          <Database
            className="size-4 shrink-0 text-muted-foreground"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        ) : (
          <Server
            className="size-4 shrink-0 text-muted-foreground"
            strokeWidth={1.8}
            aria-hidden="true"
          />
        )}
        <span className="hidden max-w-[132px] truncate text-ui-sm text-foreground min-[1500px]:inline">
          {session.workspaceName}
        </span>
        <Badge
          tone={isDemo ? "outline" : "success"}
          className="shrink-0 whitespace-nowrap"
        >
          {isDemo ? "Demo · IndexedDB" : "API mode"}
        </Badge>
        <ChevronDown
          className={cn(
            "size-3.5 shrink-0 text-subtle-foreground transition-transform duration-150",
            open && "rotate-180",
          )}
          strokeWidth={1.8}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          ref={panelRef}
          role="dialog"
          aria-label="Workspace and data mode"
          data-state="open"
          data-testid="workspace-mode-panel"
          tabIndex={-1}
          className="glass-floating motion-pop-enter scrollbar-subtle absolute top-[calc(100%+0.5rem)] left-0 z-50 max-h-[calc(100dvh-6rem)] w-[348px] max-w-[calc(100vw-1.5rem)] overflow-y-auto rounded-2xl p-3.5 outline-none"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="chapter-overline">Workspace &amp; data mode</p>
            <button
              type="button"
              className="flex size-7 items-center justify-center rounded-[7px] text-muted-foreground outline-none transition-colors hover:bg-surface-recessed hover:text-foreground focus-ring"
              aria-label="Close workspace and data options"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus({ preventScroll: true });
              }}
            >
              <X className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>

          <div className="mt-2.5 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-ui-sm font-medium text-foreground">
                {session.workspaceName}
              </p>
              <p className="mt-0.5 flex items-center gap-1.5 text-caption text-muted-foreground">
                <UserRound
                  className="size-3.5 shrink-0"
                  strokeWidth={1.8}
                  aria-hidden="true"
                />
                <span className="truncate">
                  {session.displayName} · {roleLabel}
                </span>
              </p>
            </div>
            <Badge tone="outline" className="shrink-0">
              Private
            </Badge>
          </div>

          <div className="mt-3 rounded-xl border border-hairline bg-surface-recessed px-3 py-2.5 text-caption leading-relaxed">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={isDemo ? "outline" : "success"}>
                {isDemo ? "Demo mode" : "API mode"}
              </Badge>
              <span className="label-mono text-subtle-foreground">
                {isDemo ? "Local IndexedDB" : "Connected backend"}
              </span>
            </div>
            <p className="mt-1.5 text-muted-foreground">
              {isDemo
                ? "Synthetic fixtures only. Data lives in this browser's IndexedDB; no server, live AI provider or real identity is contacted."
                : "Workspace data is read from and written to the configured server backend under your verified session. API mode never falls back to demo data."}
            </p>
            <p className="mt-1.5 flex items-start gap-1.5 text-subtle-foreground">
              <ShieldCheck
                className="mt-0.5 size-3.5 shrink-0"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              <span>
                {isDemo
                  ? "Demo passwords are never stored, hashed, verified or logged."
                  : "Access is owner-scoped by the server session and workspace isolation rules."}
              </span>
            </p>
          </div>

          {isDemo ? <DemoDataControls inline /> : null}
        </div>
      ) : null}
    </div>
  );
}
