"use client";

import * as React from "react";
import {
  Activity,
  BadgeCheck,
  Gauge,
  RefreshCw,
  ServerCog,
  Users,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { humanizeToken, toUserMessage } from "@/domain/contracts";
import { formatAdminDate } from "@/features/admin/admin-format";
import { useAdminOverview } from "@/features/admin/queries/admin-queries";

export function AdminOverviewPanel({
  onOpenTab,
}: {
  onOpenTab: (tab: "monitoring" | "providers" | "users" | "policies") => void;
}) {
  const overview = useAdminOverview();

  if (overview.isPending) {
    return (
      <p role="status" className="surface-card rounded-2xl p-5 text-caption text-subtle-foreground">
        Loading administrative overview...
      </p>
    );
  }
  if (overview.isError) {
    return (
      <div
        role="alert"
        className="surface-card flex flex-wrap items-center gap-2 rounded-2xl p-5"
      >
        <p className="text-caption text-foreground">
          Administrative overview could not be loaded.{" "}
          {toUserMessage(overview.error)}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={() => void overview.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const data = overview.data;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-subtle-foreground">
          Snapshot generated {formatAdminDate(data.generatedAt)} from persisted
          local demo records.
        </p>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={overview.isFetching}
          onClick={() => void overview.refetch()}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Refresh overview
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <article className="surface-card rounded-2xl p-4" data-testid="admin-overview-users">
          <p className="label-mono flex items-center gap-2 text-subtle-foreground">
            <Users aria-hidden className="size-3.5" />
            Users
          </p>
          <p className="numeric mt-2 text-heading-lg font-medium text-foreground">
            {data.users.total}
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            {data.users.active} active · {data.users.disabled} disabled ·{" "}
            {data.users.admins} administrator
            {data.users.admins === 1 ? "" : "s"}
          </p>
        </article>
        <article className="surface-card rounded-2xl p-4" data-testid="admin-overview-sponsorship">
          <p className="label-mono flex items-center gap-2 text-subtle-foreground">
            <BadgeCheck aria-hidden className="size-3.5" />
            Sponsorship
          </p>
          <p className="numeric mt-2 text-heading-lg font-medium text-foreground">
            {data.sponsorships.sponsoredUsers}
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            sponsored users · {data.sponsorships.activeGrants} active grant
            {data.sponsorships.activeGrants === 1 ? "" : "s"} ·{" "}
            {data.sponsorships.revokedGrants} revoked
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            {data.sponsorships.byProvider
              .map(
                (item) =>
                  `${item.provider}: ${item.activeGrants} active / ${item.sponsoredUsers} user${item.sponsoredUsers === 1 ? "" : "s"}`,
              )
              .join(" · ")}
          </p>
        </article>
        <article className="surface-card rounded-2xl p-4" data-testid="admin-overview-jobs">
          <p className="label-mono flex items-center gap-2 text-subtle-foreground">
            <Activity aria-hidden className="size-3.5" />
            Generation jobs
          </p>
          <p className="numeric mt-2 text-heading-lg font-medium text-foreground">
            {data.jobs.total}
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            {data.jobs.active} active · {data.jobs.succeeded} succeeded ·{" "}
            {data.jobs.failed} failed · {data.jobs.cancelled} cancelled
          </p>
        </article>
        <article className="surface-card rounded-2xl p-4" data-testid="admin-overview-usage">
          <p className="label-mono flex items-center gap-2 text-subtle-foreground">
            <Gauge aria-hidden className="size-3.5" />
            Simulated usage
          </p>
          <p className="numeric mt-2 text-heading-lg font-medium text-foreground">
            {data.usage.totalUsed}
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            {data.usage.totalReserved} reserved · {data.usage.totalAllowance}{" "}
            allowance across {data.usage.quotaBuckets} bucket
            {data.usage.quotaBuckets === 1 ? "" : "s"}
          </p>
          <p className="mt-1 text-caption text-subtle-foreground">
            Simulated demo quota only — not production usage or billing.
          </p>
        </article>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <section
          aria-labelledby="admin-overview-providers-heading"
          className="surface-card rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="label-mono text-subtle-foreground">Configuration status</p>
              <h2
                id="admin-overview-providers-heading"
                className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
              >
                <ServerCog aria-hidden className="size-4" />
                Provider configuration
              </h2>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenTab("providers")}>
              Manage providers
            </Button>
          </div>
          <ul className="mt-3 grid gap-3 sm:grid-cols-2" data-testid="admin-overview-providers">
            {data.providers.map((provider) => {
              const available = provider.enabled && provider.credentialConfigured;
              return (
                <li key={provider.provider} className="glass-inset rounded-2xl p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-ui-sm font-medium capitalize text-foreground">
                      {provider.provider}
                    </p>
                    <Badge tone={available ? "solid" : "outline"}>
                      {available ? "Available" : "Unavailable"}
                    </Badge>
                  </div>
                  <p className="mt-1 text-caption text-subtle-foreground">
                    {provider.enabled ? "Enabled" : "Disabled"} ·{" "}
                    {provider.credentialConfigured
                      ? `Credential configured (${provider.maskedSuffix ?? "masked"})`
                      : "No credential configured"}
                  </p>
                  <p className="mt-1 text-caption text-subtle-foreground">
                    Simulated check:{" "}
                    {provider.lastTestStatus === "simulated_pass"
                      ? "simulated pass"
                      : "not verified"} · v{provider.version}
                  </p>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-caption text-subtle-foreground">
            {data.health.note}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <Badge tone="outline">
              Mock runtime: {humanizeToken(data.health.mockRuntime)}
            </Badge>
            <Badge tone="outline">
              Live provider health: {humanizeToken(data.health.liveProviderHealth)}
            </Badge>
            <Badge tone="outline">
              Live usage/billing: {humanizeToken(data.health.liveUsageBilling)}
            </Badge>
          </div>
        </section>

        <section
          aria-labelledby="admin-overview-audit-heading"
          className="surface-card rounded-2xl p-4 sm:p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="label-mono text-subtle-foreground">Latest events</p>
              <h2
                id="admin-overview-audit-heading"
                className="mt-1 text-title-md font-medium text-foreground"
              >
                Recent administrative activity
              </h2>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={() => onOpenTab("monitoring")}>
              Open audit
            </Button>
          </div>
          {data.recentAudit.length === 0 ? (
            <p
              className="glass-inset mt-3 rounded-2xl p-3 text-caption text-subtle-foreground"
              data-testid="admin-overview-audit-empty"
            >
              No administrative activity has been recorded yet. Changing a user
              status, sponsorship, provider setting or usage policy appends an
              audit event atomically.
            </p>
          ) : (
            <ol className="mt-3 divide-y divide-hairline" data-testid="admin-overview-recent-audit">
              {data.recentAudit.map((event) => (
                <li key={event.id} className="py-2.5 text-caption">
                  <p className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium text-foreground">
                      {humanizeToken(event.action.replace(/\./g, " "))}
                    </span>
                    <span className="text-subtle-foreground">
                      {formatAdminDate(event.createdAt)}
                    </span>
                  </p>
                  <p className="mt-0.5 text-subtle-foreground">
                    {event.targetType}: {event.targetId} · actor{" "}
                    <span className="font-mono text-[11px]">
                      {event.actorId.slice(0, 8)}…
                    </span>
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <Button type="button" variant="outline" size="sm" onClick={() => onOpenTab("users")}>
          Manage users and status
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onOpenTab("policies")}>
          Configure usage policies
        </Button>
        <Button type="button" variant="outline" size="sm" onClick={() => onOpenTab("monitoring")}>
          Monitor jobs and audit
        </Button>
      </div>
    </div>
  );
}
