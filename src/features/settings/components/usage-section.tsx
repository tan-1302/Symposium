"use client";

import * as React from "react";
import {
  BadgeCheck,
  CircleDollarSign,
  Gauge,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { humanizeToken } from "@/domain/contracts";
import { useUsageSummary } from "@/features/settings/queries/settings-queries";

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function UsageSection() {
  const usage = useUsageSummary();

  return (
    <section
      aria-labelledby="settings-usage-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Allowance & access</p>
          <h2
            id="settings-usage-heading"
            className="mt-1 flex items-center gap-2 text-title-md font-medium text-foreground"
          >
            <Gauge aria-hidden className="size-4" />
            Usage and sponsorship
          </h2>
          <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
            Simulated demo generation allowance and local generation-job counts
            are shown separately from provider availability and sponsored
            access. No live provider usage, cost ledger or billing is displayed.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void usage.refetch()}
          disabled={usage.isFetching}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Refresh
        </Button>
      </div>

      {usage.isPending ? (
        <p role="status" className="mt-5 text-caption text-subtle-foreground">
          Loading usage and sponsorship...
        </p>
      ) : usage.isError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Usage and sponsorship could not be loaded.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void usage.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="mt-5 flex flex-col gap-5">
          <div
            className="glass-inset rounded-2xl border border-hairline p-3 text-caption text-muted-foreground"
            role="note"
          >
            <strong className="font-medium text-foreground">
              Not production accounting:
            </strong>{" "}
            {usage.data.note}
          </div>

          <div className="grid gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
            <article
              className="glass-inset rounded-2xl p-4"
              aria-labelledby="quota-heading"
            >
              <div className="flex items-center justify-between gap-2">
                <h3
                  id="quota-heading"
                  className="flex items-center gap-2 text-ui font-medium text-foreground"
                >
                  <Sparkles aria-hidden className="size-4" />
                  Simulated generation quota
                </h3>
                <Badge tone={usage.data.quota.canGenerate ? "solid" : "outline"}>
                  {humanizeToken(usage.data.quota.state)}
                </Badge>
              </div>
              <p className="mt-1 text-caption text-subtle-foreground">
                Period {usage.data.quota.periodKey} (UTC day) · resets{" "}
                {formatDate(usage.data.quota.resetsAt)}
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <dt className="label-mono text-subtle-foreground">Remaining</dt>
                  <dd
                    data-testid="usage-quota-remaining"
                    className="numeric mt-1 text-title-md font-medium text-foreground"
                  >
                    {usage.data.quota.remaining}
                  </dd>
                </div>
                <div>
                  <dt className="label-mono text-subtle-foreground">Allowance</dt>
                  <dd className="numeric mt-1 text-title-md font-medium text-foreground">
                    {usage.data.quota.allowance}
                  </dd>
                </div>
                <div>
                  <dt className="label-mono text-subtle-foreground">Used</dt>
                  <dd className="numeric mt-1 text-title-md font-medium text-foreground">
                    {usage.data.quota.used}
                  </dd>
                </div>
                <div>
                  <dt className="label-mono text-subtle-foreground">Reserved</dt>
                  <dd className="numeric mt-1 text-title-md font-medium text-foreground">
                    {usage.data.quota.reserved}
                  </dd>
                </div>
              </dl>
              <p className="mt-3 text-caption text-subtle-foreground">
                Workspace usage: {usage.data.quota.workspaceUsed} used ·{" "}
                {usage.data.quota.workspaceReserved} reserved. This is the
                deterministic FE-06 demo allowance, not a production plan.
              </p>
            </article>

            <article
              className="glass-inset rounded-2xl p-4"
              aria-labelledby="local-jobs-heading"
            >
              <h3
                id="local-jobs-heading"
                className="flex items-center gap-2 text-ui font-medium text-foreground"
              >
                <CircleDollarSign aria-hidden className="size-4" />
                Local generation jobs
              </h3>
              <p className="mt-1 text-caption text-subtle-foreground">
                Counts of persisted simulated jobs for your account and
                workspace.
              </p>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {(
                  [
                    ["total", usage.data.jobs.total],
                    ["active", usage.data.jobs.active],
                    ["succeeded", usage.data.jobs.succeeded],
                    ["failed", usage.data.jobs.failed],
                    ["cancelled", usage.data.jobs.cancelled],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <dt className="label-mono text-subtle-foreground">
                      {humanizeToken(label)}
                    </dt>
                    <dd
                      data-testid={`usage-jobs-${label}`}
                      className="numeric mt-1 text-title-md font-medium text-foreground"
                    >
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </article>
          </div>

          <div>
            <h3 className="text-ui font-medium text-foreground">
              Provider access and sponsorship
            </h3>
            <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
              Personal availability depends on your own configured credential or
              an active administrator grant for that provider. Sponsored access
              never shares an administrator credential with your account, and
              sponsorship never grants administrator privileges.
            </p>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
              {usage.data.sponsorship.map((item) => (
                <article
                  key={item.provider}
                  data-testid={`sponsorship-status-${item.provider}`}
                  className="glass-inset rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="text-ui font-medium capitalize text-foreground">
                        {item.provider}
                      </h4>
                      <p className="text-caption text-subtle-foreground">
                        {item.provider === "exa"
                          ? "Research retrieval"
                          : "Generation"}
                      </p>
                    </div>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <Badge tone={item.providerEnabled ? "solid" : "outline"}>
                        Provider {item.providerEnabled ? "enabled" : "disabled"}
                      </Badge>
                      <Badge
                        tone={
                          item.sponsoredStatus === "active"
                            ? "solid"
                            : "outline"
                        }
                      >
                        {item.sponsoredStatus === "active"
                          ? "Sponsored"
                          : item.sponsoredStatus === "revoked"
                            ? "Sponsorship revoked"
                            : "Not sponsored"}
                      </Badge>
                    </div>
                  </div>

                  {item.sponsoredStatus === "active" ? (
                    <p className="mt-3 flex items-center gap-2 text-caption text-foreground">
                      <BadgeCheck aria-hidden className="size-4" />
                      Active sponsored access: {item.grant?.dailyUnits} units/day
                      · {item.grant?.monthlyUnits} units/month ·{" "}
                      {item.grant?.concurrencyLimit} concurrent job
                      {item.grant?.concurrencyLimit === 1 ? "" : "s"}.
                    </p>
                  ) : item.sponsoredStatus === "revoked" ? (
                    <p className="mt-3 flex items-center gap-2 text-caption text-foreground">
                      <ShieldAlert aria-hidden className="size-4" />
                      Previously granted access was revoked. Personal access is
                      unavailable unless you configure your own credential.
                    </p>
                  ) : (
                    <p className="mt-3 text-caption text-subtle-foreground">
                      No sponsorship grant is active for your account on this
                      provider.
                    </p>
                  )}

                  <dl className="mt-3 grid grid-cols-2 gap-2 text-caption">
                    <div>
                      <dt className="text-subtle-foreground">
                        Your credential
                      </dt>
                      <dd className="mt-0.5 text-foreground">
                        {item.personalCredentialConfigured
                          ? item.personalCredentialEnabled
                            ? "Configured and enabled"
                            : "Configured, disabled"
                          : "Not configured"}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-subtle-foreground">
                        Sponsored provider availability
                      </dt>
                      <dd className="mt-0.5 text-foreground">
                        {item.providerAvailable
                          ? "Available for eligible sponsored users"
                          : "Unavailable until enabled and configured by an administrator"}
                      </dd>
                    </div>
                  </dl>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
