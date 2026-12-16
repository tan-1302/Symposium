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
        "flex flex-col items-center rounded-2xl border border-dashed border-hairline bg-surface/50 px-8 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        data-glass=""
        className="glass mb-5 flex size-12 items-center justify-center rounded-full text-muted-foreground"
      >
        <Icon className="size-5" strokeWidth={1.5} />
      </span>
      {label ? (
        <p className="label-mono text-subtle-foreground">{label}</p>
      ) : null}
      <h2 className="mt-2.5 text-title-lg font-medium tracking-[-0.015em] text-foreground">
        {title}
      </h2>
      <p className="mt-2 max-w-md text-ui leading-relaxed text-muted-foreground">
        {description}
      </p>
      {children ? <div className="mt-6 w-full">{children}</div> : null}
    </div>
  );
}
