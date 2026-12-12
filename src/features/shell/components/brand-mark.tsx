import { cn } from "@/lib/utils";

/**
 * Symposium mark: a four-cell lattice with one solid quadrant, echoing a graph
 * node being observed. Monochrome so it inherits the current surface palette.
 */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex size-7 items-center justify-center rounded-md border border-hairline-strong bg-surface-raised text-foreground",
        className,
      )}
    >
      <svg viewBox="0 0 16 16" className="size-3.5" fill="none">
        <rect
          x="1.75"
          y="1.75"
          width="4.75"
          height="4.75"
          rx="1"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.55"
        />
        <rect x="9.5" y="1.75" width="4.75" height="4.75" rx="1" fill="currentColor" />
        <rect
          x="1.75"
          y="9.5"
          width="4.75"
          height="4.75"
          rx="1"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.55"
        />
        <rect
          x="9.5"
          y="9.5"
          width="4.75"
          height="4.75"
          rx="1"
          stroke="currentColor"
          strokeWidth="1"
          opacity="0.55"
        />
      </svg>
    </span>
  );
}
