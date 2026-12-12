"use client";

import * as React from "react";

/**
 * Feeds the pointer position into CSS custom properties on the nearest
 * `[data-glass]` element so glass surfaces render a cursor-tracked specular
 * highlight. A single passive listener, throttled to one frame, and no React
 * state — moving the pointer must never re-render the shell.
 */
export function GlassPointer() {
  React.useEffect(() => {
    let frame = 0;
    let active: HTMLElement | null = null;
    let clientX = 0;
    let clientY = 0;

    function reset(element: HTMLElement | null) {
      element?.style.removeProperty("--glass-x");
      element?.style.removeProperty("--glass-y");
    }

    function paint() {
      frame = 0;
      if (!active) return;

      const rect = active.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;

      active.style.setProperty(
        "--glass-x",
        `${((clientX - rect.left) / rect.width) * 100}%`,
      );
      active.style.setProperty(
        "--glass-y",
        `${((clientY - rect.top) / rect.height) * 100}%`,
      );
    }

    function onPointerMove(event: PointerEvent) {
      const target =
        event.target instanceof Element
          ? event.target.closest<HTMLElement>("[data-glass]")
          : null;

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
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerleave", onPointerLeave, { passive: true });

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerleave", onPointerLeave);
      if (frame) window.cancelAnimationFrame(frame);
      reset(active);
    };
  }, []);

  return null;
}
