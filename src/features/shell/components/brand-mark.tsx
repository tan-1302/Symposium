import { cn } from "@/lib/utils";

/**
 * Symposium mark: an observed point at the focus of an inclined orbit, drawn
 * as a fine scientific instrument glyph. Monochrome so it inherits the current
 * surface palette across all nine themes.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-glass=""
      className={cn(
        "glass relative flex size-10 items-center justify-center rounded-[10px] text-foreground",
        className,
      )}
    >
      <svg viewBox="0 0 24 24" className="size-[22px]" fill="none">
        <ellipse
          cx="12"
          cy="12"
          rx="9.2"
          ry="4.2"
          transform="rotate(-32 12 12)"
          stroke="currentColor"
          strokeWidth="1.05"
          opacity="0.55"
        />
        <ellipse
          cx="12"
          cy="12"
          rx="9.2"
          ry="4.2"
          transform="rotate(38 12 12)"
          stroke="currentColor"
          strokeWidth="0.9"
          opacity="0.3"
        />
        <circle cx="12" cy="12" r="2.3" fill="currentColor" />
        <circle
          cx="18.6"
          cy="7.1"
          r="1.15"
          fill="var(--accent)"
          stroke="var(--canvas)"
          strokeWidth="0.6"
        />
      </svg>
    </span>
  );
}
