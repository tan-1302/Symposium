import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

interface EmptyStateProps {
  /** Lucide glyph rendered inside the bordered tile. */
  icon: LucideIcon;
  /** Optional mono micro-label above the title. */
  label?: string;
  title: string;
  description: string;
  /** Optional secondary content, e.g. scope notes or a future action. */
  children?: React.ReactNode;
  className?: string;
}

/**
 * Shared empty state for every unbuilt surface in this milestone. Keeps the
 * shell honest: no fake data, no stock illustration, no colour.
 */
export function EmptyState({
  icon: Icon,
  label,
  title,
  description,
  children,
  className,
}: EmptyStateProps) {
  return (
    <div
      data-slot="empty-state"
      className={cn(
        "flex flex-col items-center rounded-lg border border-dashed border-hairline bg-surface/40 px-6 py-10 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="mb-4 flex size-9 items-center justify-center rounded-md border border-hairline bg-surface text-muted-foreground"
      >
        <Icon className="size-4" strokeWidth={1.5} />
      </span>
      {label ? (
        <p className="label-mono text-subtle-foreground">{label}</p>
      ) : null}
      <h2 className="mt-2 text-[15px] font-medium tracking-[-0.01em] text-foreground">
        {title}
      </h2>
      <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
        {description}
      </p>
      {children ? <div className="mt-5 w-full">{children}</div> : null}
    </div>
  );
}
