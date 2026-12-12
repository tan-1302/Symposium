"use client";

import * as React from "react";

import { useShell } from "@/features/shell/shell-provider";

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;

  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

/**
 * Keyboard navigation for the shell itself.
 * `[` collapses the navigation rail, `]` toggles the inspector.
 * Both are ignored while typing and when a modifier is held so they never
 * shadow browser or OS shortcuts.
 */
export function useShellShortcuts() {
  const { toggleSidebar, toggleInspector } = useShell();

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTypingTarget(event.target)) return;

      if (event.key === "[") {
        event.preventDefault();
        toggleSidebar();
      }

      if (event.key === "]") {
        event.preventDefault();
        toggleInspector();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [toggleInspector, toggleSidebar]);
}
