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
 * Shared editorial empty state. Keeps the shell honest: no fake data, no
 * stock illustration, no fabricated progress — only a clear invitation to
 * begin an observation.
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
        "relative isolate flex flex-col items-center overflow-hidden rounded-[14px] border border-dashed border-hairline bg-surface/60 px-8 py-12 text-center",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_70%_at_50%_0%,var(--atmosphere-glow),transparent_72%)]"
      />
      <span
        aria-hidden="true"
        data-glass=""
        className="glass relative mb-5 flex size-12 items-center justify-center rounded-[11px] text-foreground"
      >
        <span className="absolute inset-0 rounded-[11px] border border-[var(--accent-border)] opacity-40" />
        <Icon className="size-5 text-[var(--accent-ink)]" strokeWidth={1.5} />
      </span>
      {label ? (
        <p className="chapter-overline relative justify-center">{label}</p>
      ) : null}
      <h2 className="relative mt-2.5 font-serif text-[1.4rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
        {title}
      </h2>
      <p className="relative mt-2 max-w-md text-ui leading-relaxed text-muted-foreground">
        {description}
      </p>
      {children ? <div className="relative mt-6 w-full">{children}</div> : null}
    </div>
  );
}
