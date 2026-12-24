"use client";

import * as React from "react";

/**
 * Captures the element that was focused before a modal surface mounted and
 * restores focus to it when the surface unmounts. Radix handles Escape and
 * focus trapping; this hook covers controlled dialogs opened without a
 * DialogTrigger (quick capture, delete account, reveal Stage 2, editors).
 */
export function useRestoreFocusOnUnmount() {
  const previousRef = React.useRef<HTMLElement | null>(null);

  // Child layout effects run before Radix FocusScope's auto-focus, so the
  // invoking control is still active when this boundary captures it.
  React.useLayoutEffect(() => {
    const active = document.activeElement;
    previousRef.current =
      active instanceof HTMLElement &&
      active !== document.body &&
      active !== document.documentElement
        ? active
        : null;

    return () => {
      const target = previousRef.current;
      if (!target) return;
      window.setTimeout(() => {
        if (target.isConnected && !target.hasAttribute("disabled")) {
          target.focus({ preventScroll: true });
        }
      }, 20);
    };
  }, []);
}

/**
 * Must be rendered inside the Radix Content element so it mounts/unmounts with
 * the modal surface. Wrapping the caller's component does not unmount, since
 * Radix keeps it alive while the portal content toggles.
 */
export function FocusRestoreBoundary({
  children,
}: {
  children: React.ReactNode;
}) {
  useRestoreFocusOnUnmount();
  return <>{children}</>;
}
