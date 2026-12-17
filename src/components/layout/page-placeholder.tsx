import type { LucideIcon } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Separator } from "@/components/ui/separator";

interface PagePlaceholderProps {
  /** Mono micro-label above the page title, e.g. "Notes". */
  eyebrow: string;
  title: string;
  description: string;
  icon: LucideIcon;
  emptyTitle: string;
  emptyDescription: string;
  /** Capabilities planned for this destination, in delivery order. */
  scope: readonly string[];
}

/**
 * Shared scaffold for destinations that are routed but not implemented in this
 * milestone. Keeps spacing, hierarchy and empty states identical across the
 * workstation so later phases can replace content without re-styling.
 */
export function PagePlaceholder({
  eyebrow,
  title,
  description,
  icon,
  emptyTitle,
  emptyDescription,
  scope,
}: PagePlaceholderProps) {
  return (
    <div className="scrollbar-subtle h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-10 sm:px-10 sm:py-14">
        <header>
          <p className="label-mono text-subtle-foreground">{eyebrow}</p>
          <h1 className="mt-3 text-display leading-tight font-semibold tracking-[-0.025em] text-foreground">
            {title}
          </h1>
          <p className="mt-3 max-w-2xl font-serif text-[18px] leading-relaxed text-muted-foreground">
            {description}
          </p>
        </header>

        <Separator className="my-8" />

        <EmptyState
          icon={icon}
          label={`${eyebrow} · not started`}
          title={emptyTitle}
          description={emptyDescription}
        />

        <section aria-labelledby="planned-scope" className="mt-10">
          <h2
            id="planned-scope"
            className="text-heading font-medium tracking-[-0.02em] text-foreground"
          >
            Planned scope
          </h2>
          <ol className="mt-4 divide-y divide-hairline border-y border-hairline">
            {scope.map((item, index) => (
              <li key={item} className="flex items-baseline gap-4 py-3">
                <span className="numeric w-6 shrink-0 text-ui-sm text-subtle-foreground">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <span className="text-ui-lg leading-relaxed text-muted-foreground">
                  {item}
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}
