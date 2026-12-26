"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { usePlaygroundBackground } from "@/features/playground/state/playground-background-store";

/**
 * Shared atmospheric Playground background (Grid / Dotted) used by Canvas,
 * Web, Focus, Cluster and the existing Sphere view.
 *
 * - Purely decorative: pointer-events-none, aria-hidden, z-0 (below graphs).
 * - Pointer illumination is driven by one passive capture-phase listener on
 *   the hosts container batched through requestAnimationFrame; only two CSS
 *   custom properties (percent coordinates) are written, never React state.
 * - Touch/coarse pointers and unsupported hover devices keep the static
 *   backdrop; reduced-motion disables transitions globally.
 */
export function PlaygroundBackground({ className }: { className?: string }) {
  const [variant] = usePlaygroundBackground();
  const ref = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (typeof window === "undefined" || !window.matchMedia) return;
    const finePointer = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!finePointer.matches) return;
    const host = element.parentElement;
    if (!host) return;

    let frame = 0;
    let active = false;
    let clientX = 0;
    let clientY = 0;

    function paint() {
      frame = 0;
      if (!active || !element) return;
      const rect = element.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const x = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const y = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
      element.style.setProperty("--playground-px", `${(x * 100).toFixed(2)}%`);
      element.style.setProperty("--playground-py", `${(y * 100).toFixed(2)}%`);
    }

    function onPointer(event: PointerEvent) {
      if (event.pointerType === "touch") return;
      clientX = event.clientX;
      clientY = event.clientY;
      if (!active) {
        active = true;
        element?.setAttribute("data-pointer-active", "true");
      }
      if (!frame) frame = window.requestAnimationFrame(paint);
    }

    function onLeave() {
      active = false;
      element?.removeAttribute("data-pointer-active");
      if (frame) {
        window.cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    // Capture phase: React Flow's pan/zoom handlers and the Web SVG gesture
    // handlers stop propagation, but the backdrop must keep following the
    // pointer without interfering with those interactions.
    host.addEventListener("pointermove", onPointer, {
      passive: true,
      capture: true,
    });
    host.addEventListener("pointerdown", onPointer, {
      passive: true,
      capture: true,
    });
    host.addEventListener("pointerleave", onLeave, { passive: true });
    window.addEventListener("blur", onLeave);

    return () => {
      host.removeEventListener("pointermove", onPointer, { capture: true });
      host.removeEventListener("pointerdown", onPointer, { capture: true });
      host.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("blur", onLeave);
      if (frame) window.cancelAnimationFrame(frame);
      element?.removeAttribute("data-pointer-active");
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      data-testid="playground-background"
      data-variant={variant}
      className={cn(
        "playground-background pointer-events-none absolute inset-0 z-0 overflow-hidden select-none",
        className,
      )}
    >
      <div className="playground-background-ambient" />
      <div className="playground-background-orbits" />
      <div className="playground-background-pattern" />
      <div className="playground-background-illumination" />
      <div className="playground-background-glow" />
      <div className="playground-background-vignette" />
    </div>
  );
}
