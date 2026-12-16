import type { Metadata } from "next";
import { Settings2 } from "lucide-react";

import { EmptyState } from "@/components/ui/empty-state";
import { Separator } from "@/components/ui/separator";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";

export const metadata: Metadata = {
  title: "Settings",
  description: "Appearance, account, privacy and research preferences.",
};

const scope = [
  "Density and reduced-motion preferences",
  "Account and session management",
  "Provider credentials, masked and revocable",
  "Generation preferences and privacy controls",
  "Usage, quotas and data export",
] as const;

export default function SettingsPage() {
  return (
    <div className="scrollbar-subtle h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-6 py-10 sm:px-10 sm:py-14">
        <header>
          <p className="label-mono text-subtle-foreground">Settings</p>
          <h1 className="mt-3 text-display leading-tight font-semibold tracking-[-0.025em] text-foreground">
            Workspace configuration
          </h1>
          <p className="mt-3 max-w-2xl font-serif text-[17px] leading-relaxed text-muted-foreground">
            Every preference that governs the workstation, grouped by intent
            rather than by screen.
          </p>
        </header>

        <section aria-labelledby="appearance-heading" className="mt-8">
          <h2
            id="appearance-heading"
            className="text-heading font-medium tracking-[-0.02em] text-foreground"
          >
            Appearance
          </h2>
          <p className="mt-1.5 text-ui leading-relaxed text-muted-foreground">
            Choose the material theme applied across the workstation. The
            selection is stored on this device.
          </p>
          <ThemeSwitcher variant="cards" className="mt-4" />
        </section>

        <Separator className="my-8" />

        <section aria-labelledby="settings-pending">
          <h2 id="settings-pending" className="sr-only">
            Planned settings
          </h2>
          <EmptyState
            icon={Settings2}
            label="Settings · not started"
            title="More settings not wired"
            description="Controls appear alongside the account, credential and privacy milestones. Nothing else is configurable yet."
          />
        </section>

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
