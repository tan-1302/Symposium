"use client";

import * as React from "react";

import { cn } from "@/lib/utils";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { AdminMonitoringPanel } from "@/features/admin/components/admin-monitoring";
import { AdminOverviewPanel } from "@/features/admin/components/admin-overview";
import { AdminPoliciesPanel } from "@/features/admin/components/admin-policies";
import { AdminProvidersPanel } from "@/features/admin/components/admin-providers";
import { AdminUsersPanel } from "@/features/admin/components/admin-users";
import { useAdminMutationSync } from "@/features/admin/queries/admin-queries";

type AdminTab =
  | "overview"
  | "users"
  | "providers"
  | "sponsorship"
  | "policies"
  | "monitoring";

const TABS: readonly { readonly id: AdminTab; readonly label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "users", label: "Users" },
  { id: "providers", label: "Providers" },
  { id: "sponsorship", label: "Sponsorship" },
  { id: "policies", label: "Usage policies" },
  { id: "monitoring", label: "Monitoring & audit" },
];

export function AdminScreen() {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  useAdminMutationSync(actorId);
  const [tab, setTab] = React.useState<AdminTab>("overview");
  const tabRefs = React.useRef<Partial<Record<AdminTab, HTMLButtonElement | null>>>(
    {},
  );

  function moveTab(nextIndex: number) {
    const bounded = (nextIndex + TABS.length) % TABS.length;
    const next = TABS[bounded];
    setTab(next.id);
    tabRefs.current[next.id]?.focus();
  }

  function onTabKeyDown(event: React.KeyboardEvent, index: number) {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      moveTab(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      moveTab(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      moveTab(0);
    } else if (event.key === "End") {
      event.preventDefault();
      moveTab(TABS.length - 1);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1.5">
        <p className="label-mono text-subtle-foreground">FE-11 · Administration</p>
        <h1 className="text-heading-lg font-medium tracking-tight text-foreground">
          Administrative overview
        </h1>
        <p className="max-w-3xl text-ui-sm text-muted-foreground">
          Manage demo users, sponsored provider configuration, sponsorship
          grants, usage policies, generation monitoring and the administrative
          audit trail.
        </p>
      </header>

      <div
        role="tablist"
        aria-label="Administration sections"
        className="flex flex-wrap gap-1.5 rounded-2xl border border-hairline p-1.5"
      >
        {TABS.map((item, index) => {
          const selected = tab === item.id;
          return (
            <button
              key={item.id}
              ref={(element) => {
                tabRefs.current[item.id] = element;
              }}
              id={`admin-tab-${item.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`admin-panel-${item.id}`}
              tabIndex={selected ? 0 : -1}
              data-testid={`admin-tab-${item.id}`}
              onClick={() => setTab(item.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
              className={cn(
                "h-9 rounded-xl px-3.5 text-ui-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)]",
                selected
                  ? "bg-foreground font-medium text-background"
                  : "text-muted-foreground hover:bg-black/5 hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      <div
        id={`admin-panel-${tab}`}
        role="tabpanel"
        aria-labelledby={`admin-tab-${tab}`}
        tabIndex={-1}
      >
        {tab === "overview" ? (
          <AdminOverviewPanel onOpenTab={(next) => setTab(next)} />
        ) : tab === "users" ? (
          <AdminUsersPanel mode="users" />
        ) : tab === "providers" ? (
          <AdminProvidersPanel />
        ) : tab === "sponsorship" ? (
          <AdminUsersPanel mode="sponsored" onSwitchTab={(next) => setTab(next)} />
        ) : tab === "policies" ? (
          <AdminPoliciesPanel />
        ) : (
          <AdminMonitoringPanel />
        )}
      </div>
    </div>
  );
}
