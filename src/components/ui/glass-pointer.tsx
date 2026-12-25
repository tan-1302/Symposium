"use client";

import * as React from "react";

const TARGET_SELECTOR = "[data-pointer], [data-glass]";
const CALM_SELECTOR = "input, textarea, select, [contenteditable='true']";
const GRAPH_SELECTOR = ".react-flow__node, .react-flow__edge, [data-no-pointer]";

function reset(element: HTMLElement | null) {
  if (!element) return;
  element.style.removeProperty("--glass-x");
  element.style.removeProperty("--glass-y");
  element.style.removeProperty("--pointer-x");
  element.style.removeProperty("--pointer-y");
  element.style.removeProperty("--pointer-dx");
  element.style.removeProperty("--pointer-dy");
}

/**
 * Delegated, pointer-responsive illumination engine.
 *
 * Feeds pointer coordinates into CSS custom properties on the nearest
 * `[data-pointer]` or `[data-glass]` surface so buttons, navigation rows,
 * cards and panels can render a localized reflection and directional sheen.
 *
 * Performance and restraint:
 * - one passive window listener, batched to one requestAnimationFrame;
 * - zero React state updates — moving the pointer never re-renders the shell;
 * - graph nodes/edges are excluded (hover emphasis there is handled by the
 *   graph renderer, never with expensive per-node blur or full re-renders);
 * - text-entry surfaces stay visually calm (no specular movement);
 * - coarse pointers/touch and unsupported hover devices are ignored;
 * - reduced-motion users keep static surfaces (CSS disables transitions).
 */
export function GlassPointer() {
  React.useEffect(() => {
    if (!window.matchMedia) return;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!finePointer.matches) return;

    let frame = 0;
    let active: HTMLElement | null = null;
    let clientX = 0;
    let clientY = 0;

    function paint() {
      frame = 0;
      if (!active) return;

      const rect = active.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      const xPercent = `${(x * 100).toFixed(2)}%`;
      const yPercent = `${(y * 100).toFixed(2)}%`;

      // Both token families are written: legacy glass utilities read
      // --glass-x/y, newer pointer-lit surfaces read --pointer-*.
      active.style.setProperty("--glass-x", xPercent);
      active.style.setProperty("--glass-y", yPercent);
      active.style.setProperty("--pointer-x", xPercent);
      active.style.setProperty("--pointer-y", yPercent);
      active.style.setProperty("--pointer-dx", ((x - 0.5) * 200).toFixed(1));
      active.style.setProperty("--pointer-dy", ((y - 0.5) * 200).toFixed(1));
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType === "touch") return;

      const source =
        event.target instanceof Element ? event.target : null;
      const node = source?.closest<HTMLElement>(TARGET_SELECTOR) ?? null;
      const calm = source?.closest(CALM_SELECTOR) ?? null;
      const target =
        node && !calm && !node.closest(GRAPH_SELECTOR) ? node : null;

      if (target !== active) {
        reset(active);
        active = target;
      }

      if (!active) return;

      clientX = event.clientX;
      clientY = event.clientY;

      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    function onPointerLeave() {
      reset(active);
      active = null;
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave, {
      passive: true,
    });
    window.addEventListener("blur", onPointerLeave);

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      document.documentElement.removeEventListener(
        "pointerleave",
        onPointerLeave,
      );
      window.removeEventListener("blur", onPointerLeave);
      if (frame) window.cancelAnimationFrame(frame);
      reset(active);
    };
  }, []);

  return null;
}
