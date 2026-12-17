"use client";

import * as React from "react";

interface ParallaxOptions {
  /** Fraction of the element's viewport offset translated into movement. */
  strength?: number;
  /** Maximum translation in pixels. */
  max?: number;
  /** Optional scroll container; defaults to the window. */
  scrollRef?: React.RefObject<HTMLElement | null>;
}

/**
 * Lightweight rAF-throttled parallax that writes a single CSS variable
 * (`--parallax-y`) to the element. Pauses when offscreen or the tab is hidden,
 * and does nothing under reduced motion.
 */
export function useParallax<T extends HTMLElement>({
  strength = 0.1,
  max = 56,
  scrollRef,
}: ParallaxOptions = {}) {
  const ref = React.useRef<T>(null);

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      element.style.setProperty("--parallax-y", "0px");
      return;
    }

    let frame = 0;
    let intersecting = true;

    const paint = () => {
      frame = 0;
      if (!intersecting || document.hidden) return;
      const rect = element.getBoundingClientRect();
      const center = rect.top + rect.height / 2;
      const offset = center - window.innerHeight / 2;
      const y = Math.max(-max, Math.min(max, -offset * strength));
      element.style.setProperty("--parallax-y", `${y.toFixed(1)}px`);
    };

    const request = () => {
      if (!frame) frame = window.requestAnimationFrame(paint);
    };

    const scrollTarget = scrollRef?.current ?? window;
    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver((entries) => {
            intersecting = entries.some((entry) => entry.isIntersecting);
            if (intersecting) request();
          });
    observer?.observe(element);

    const onVisibility = () => {
      if (!document.hidden) request();
    };

    scrollTarget.addEventListener("scroll", request, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("resize", request);
    request();

    return () => {
      observer?.disconnect();
      scrollTarget.removeEventListener("scroll", request);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", request);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, [max, scrollRef, strength]);

  return ref;
}
