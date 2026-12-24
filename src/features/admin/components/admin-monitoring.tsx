"use client";

import * as React from "react";
import {
  Activity,
  HeartPulse,
  RefreshCw,
  ScrollText,
  ShieldAlert,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { humanizeToken, toUserMessage } from "@/domain/contracts";
import {
  adminAuditActions,
  backendAdminAuditActions,
  type AdminAuditAction,
  type AdminJobSummary,
} from "@/domain/admin";
import { generationOperations } from "@/domain/generation";
import { formatAdminDate } from "@/features/admin/admin-format";
import {
  useAdminAudit,
  useAdminJobs,
  useAdminOverview,
} from "@/features/admin/queries/admin-queries";

const JOB_STATES = [
  "all",
  "queued",
  "retrieving",
  "generating",
  "validating",
  "publishing",
  "succeeded",
  "failed",
  "cancelled",
  "retry_wait",
] as const;

function stateTone(
  state: AdminJobSummary["state"],
): "solid" | "outline" {
  if (state === "failed" || state === "succeeded") return "solid";
  return "outline";
}

function ErrorSummary({ overview }: { overview: ReturnType<typeof useAdminOverview> }) {
  if (overview.isPending) {
    return (
      <p role="status" className="text-caption text-subtle-foreground">
        Loading error summary...
      </p>
    );
  }
  if (overview.isError) {
    return (
      <p role="alert" className="text-caption text-foreground">
        Error summary unavailable.
      </p>
    );
  }
  const entries = Object.entries(overview.data.jobs.byErrorCode);
  return (
    <div data-testid="admin-error-summary">
      <p className="label-mono text-subtle-foreground">Safe error codes</p>
      {entries.length === 0 ? (
        <p className="mt-2 text-caption text-subtle-foreground">
          No generation job errors have been recorded.
        </p>
      ) : (
        <ul className="mt-2 flex flex-wrap gap-1.5">
          {entries
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([code, count]) => (
              <li key={code}>
                <Badge tone="solid">
                  {humanizeToken(code)} · {count}
                </Badge>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

export function AdminMonitoringPanel() {
  const runtime = useApplicationRuntime();
  const auditActionOptions: readonly AdminAuditAction[] =
    runtime.mode === "api"
      ? [...adminAuditActions, ...backendAdminAuditActions]
      : adminAuditActions;
  const [jobState, setJobState] =
    React.useState<(typeof JOB_STATES)[number]>("all");
  const [operation, setOperation] = React.useState<string>("all");
  const [auditAction, setAuditAction] =
    React.useState<"all" | AdminAuditAction>("all");
  const overview = useAdminOverview();
  const jobs = useAdminJobs({
    state: jobState,
    operation,
  });
  const audit = useAdminAudit({ action: auditAction });

  return (
    <div className="flex flex-col gap-5">
      <section aria-labelledby="admin-health-heading" className="surface-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label-mono text-subtle-foreground">Operational health</p>
            <h2
              id="admin-health-heading"
              className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
            >
              <HeartPulse aria-hidden className="size-4" />
              Provider health and honest unavailable states
            </h2>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={overview.isFetching}
            onClick={() => void overview.refetch()}
          >
            <RefreshCw aria-hidden className="size-3.5" />
            Refresh
          </Button>
        </div>
        {overview.isPending ? (
          <p role="status" className="mt-3 text-caption text-subtle-foreground">
            Loading operational health...
          </p>
        ) : overview.isError ? (
          <p role="alert" className="mt-3 text-caption text-foreground">
            Operational health unavailable. {toUserMessage(overview.error)}
          </p>
        ) : (
          <div className="mt-3 grid gap-3 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <dl
              data-testid="admin-health"
              className="glass-inset grid grid-cols-2 gap-3 rounded-2xl p-3 text-caption"
            >
              <div>
                <dt className="text-subtle-foreground">Mock runtime</dt>
                <dd className="mt-1">
                  <Badge tone="solid">
                    {humanizeToken(overview.data.health.mockRuntime)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-subtle-foreground">Local storage</dt>
                <dd className="mt-1">
                  <Badge tone="outline">
                    {humanizeToken(overview.data.health.storage)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-subtle-foreground">Live provider health</dt>
                <dd className="mt-1">
                  <Badge tone="outline">
                    {humanizeToken(overview.data.health.liveProviderHealth)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-subtle-foreground">Live usage / billing</dt>
                <dd className="mt-1">
                  <Badge tone="outline">
                    {humanizeToken(overview.data.health.liveUsageBilling)}
                  </Badge>
                </dd>
              </div>
              <p className="col-span-2 text-subtle-foreground">
                {overview.data.health.note}
              </p>
            </dl>
            <div className="glass-inset flex flex-col gap-3 rounded-2xl p-3">
              <div>
                <p className="label-mono text-subtle-foreground">
                  Provider availability configuration
                </p>
                <ul className="mt-2 flex flex-col gap-1.5 text-caption">
                  {overview.data.providers.map((provider) => (
                    <li
                      key={provider.provider}
                      className="flex flex-wrap items-center justify-between gap-2"
                    >
                      <span className="capitalize text-foreground">
                        {provider.provider}
                      </span>
                      <span className="flex flex-wrap gap-1.5">
                        <Badge tone={provider.enabled ? "solid" : "outline"}>
                          {provider.enabled ? "Enabled" : "Disabled"}
                        </Badge>
                        <Badge
                          tone={
                            provider.credentialConfigured ? "solid" : "outline"
                          }
                        >
                          {provider.credentialConfigured
                            ? "Credential configured"
                            : "No credential"}
                        </Badge>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              <ErrorSummary overview={overview} />
            </div>
          </div>
        )}
      </section>

      <section aria-labelledby="admin-jobs-heading" className="surface-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label-mono text-subtle-foreground">Generation monitoring</p>
            <h2
              id="admin-jobs-heading"
              className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
            >
              <Activity aria-hidden className="size-4" />
              Generation-job summaries
            </h2>
            <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
              {runtime.mode === "api"
                ? "The accepted backend reports that generation-job monitoring is not available yet (available:false). No job rows or counts are fabricated; the section shows an explicit unavailable state."
                : "Redacted mock job metadata only: no prompts, titles, source text or private research content. Pagination uses a full-dataset fingerprint; concurrent job changes require an explicit reload."}
            </p>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={overview.isFetching}
            onClick={() => {
              void jobs.refetch();
              void overview.refetch();
            }}
          >
            <RefreshCw aria-hidden className="size-3.5" />
            Refresh
          </Button>
        </div>

        {overview.data ? (
          <dl className="glass-inset mt-3 grid grid-cols-3 gap-3 rounded-2xl p-3 text-caption sm:grid-cols-6">
            {(
              [
                ["total", overview.data.jobs.total],
                ["active", overview.data.jobs.active],
                ["retry_wait", overview.data.jobs.retryWait],
                ["succeeded", overview.data.jobs.succeeded],
                ["failed", overview.data.jobs.failed],
                ["cancelled", overview.data.jobs.cancelled],
              ] as const
            ).map(([label, value]) => (
              <div key={label}>
                <dt className="text-subtle-foreground">
                  {humanizeToken(label)}
                </dt>
                <dd className="numeric mt-0.5 text-ui text-foreground">{value}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">State filter</span>
            <select
              id="admin-jobs-state"
              data-testid="admin-jobs-state-filter"
              className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
              value={jobState}
              onChange={(event) =>
                setJobState(event.target.value as (typeof JOB_STATES)[number])
              }
            >
              {JOB_STATES.map((state) => (
                <option key={state} value={state}>
                  {state === "all" ? "All states" : humanizeToken(state)}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">
              Operation filter
            </span>
            <select
              id="admin-jobs-operation"
              data-testid="admin-jobs-operation-filter"
              className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
              value={operation}
              onChange={(event) => setOperation(event.target.value)}
            >
              <option value="all">All operations</option>
              {generationOperations.map((item) => (
                <option key={item} value={item}>
                  {humanizeToken(item)}
                </option>
              ))}
            </select>
          </label>
        </div>

        {jobs.isPending ? (
          <p role="status" className="mt-4 text-caption text-subtle-foreground">
            Loading generation jobs...
          </p>
        ) : jobs.isError && jobs.items.length === 0 ? (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
            <p className="text-caption text-foreground">
              Generation jobs could not be loaded. {toUserMessage(jobs.error)}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => jobs.reload()}>
              Reload
            </Button>
          </div>
        ) : jobs.items.length === 0 ? (
          <p
            className="glass-inset mt-4 rounded-2xl p-4 text-caption text-subtle-foreground"
            data-testid="admin-jobs-empty"
          >
            No simulated generation jobs match the current filters.
          </p>
        ) : (
          <>
            <ul className="mt-4 flex flex-col gap-2" data-testid="admin-jobs-list">
              {jobs.items.map((job) => (
                <li
                  key={job.id}
                  data-testid={`admin-job-row-${job.id}`}
                  className="glass-inset rounded-2xl p-3 text-caption"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-subtle-foreground">
                      {job.id}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={stateTone(job.state)}>
                        {humanizeToken(job.state)}
                      </Badge>
                      <Badge tone="outline">
                        {humanizeToken(job.operation)}
                      </Badge>
                      <Badge tone="outline">{job.targetType}</Badge>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-subtle-foreground">
                    <span>
                      Attempt {job.attempt}/{job.maxAttempts}
                    </span>
                    <span>
                      Error: {job.safeErrorCode ?? "none"}
                    </span>
                    <span>
                      Cache: {job.cacheStatus ?? "—"}
                    </span>
                    <span>
                      Quota: {job.quotaUnits ?? "—"} ({job.quotaState ?? "none"})
                    </span>
                    <span>Created {formatAdminDate(job.createdAt)}</span>
                    <span>Updated {formatAdminDate(job.updatedAt)}</span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-caption text-subtle-foreground">
              <span data-testid="admin-jobs-count">
                Showing {jobs.items.length} of {jobs.total} matching jobs.
              </span>
              {jobs.isConflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-jobs-conflict-reload"
                  onClick={() => jobs.reload()}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  Jobs changed — reload
                </Button>
              ) : jobs.hasNextPage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-jobs-load-more"
                  disabled={jobs.isFetchingNextPage}
                  onClick={() => jobs.fetchNextPage()}
                >
                  {jobs.isFetchingNextPage ? "Loading..." : "Load more jobs"}
                </Button>
              ) : (
                <Badge tone="outline">All filtered jobs loaded</Badge>
              )}
            </div>
          </>
        )}
      </section>

      <section aria-labelledby="admin-audit-heading" className="surface-card rounded-2xl p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label-mono text-subtle-foreground">Administrative audit</p>
            <h2
              id="admin-audit-heading"
              className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
            >
              <ScrollText aria-hidden className="size-4" />
              Administrative activity
            </h2>
            <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
              Append-only simulated administrator events recorded atomically with
              the mutation they describe. Displays never include credentials,
              tokens, encryption material or private research content.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">Action filter</span>
              <select
                id="admin-audit-action"
                data-testid="admin-audit-action-filter"
                className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
                value={auditAction}
                onChange={(event) =>
                  setAuditAction(event.target.value as "all" | AdminAuditAction)
                }
              >
                <option value="all">All actions</option>
                {auditActionOptions.map((action) => (
                  <option key={action} value={action}>
                    {action}
                  </option>
                ))}
              </select>
            </label>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={false}
              onClick={() => void audit.refetch()}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Refresh
            </Button>
          </div>
        </div>

        {audit.isPending ? (
          <p role="status" className="mt-4 text-caption text-subtle-foreground">
            Loading audit events...
          </p>
        ) : audit.isError && audit.items.length === 0 ? (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
            <p className="text-caption text-foreground">
              Audit events could not be loaded. {toUserMessage(audit.error)}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => audit.reload()}>
              Reload
            </Button>
          </div>
        ) : audit.items.length === 0 ? (
          <p
            className="glass-inset mt-4 rounded-2xl p-4 text-caption text-subtle-foreground"
            data-testid="admin-audit-empty"
          >
            No administrative audit events match the current filter.
          </p>
        ) : (
          <>
            <ol className="mt-4 divide-y divide-hairline" data-testid="admin-audit-list">
              {audit.items.map((event) => (
                <li
                  key={event.id}
                  data-testid={`admin-audit-row-${event.id}`}
                  className="py-3 text-caption"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2">
                      <Badge tone="outline">
                        {humanizeToken(event.action.replace(/\./g, " "))}
                      </Badge>
                      <span className="text-subtle-foreground">
                        {event.targetType}: {event.targetId}
                      </span>
                    </span>
                    <span className="text-subtle-foreground">
                      {formatAdminDate(event.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1 text-subtle-foreground">
                    Actor{" "}
                    <span className="font-mono text-[11px]">
                      {event.actorId}
                    </span>
                  </p>
                  {Object.keys(event.metadata).length > 0 ? (
                    <p className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-subtle-foreground">
                      {Object.entries(event.metadata).map(([key, value]) => (
                        <span key={key}>
                          {humanizeToken(key)}:{" "}
                          <span className="text-foreground">
                            {value === null ? "—" : String(value)}
                          </span>
                        </span>
                      ))}
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-caption text-subtle-foreground">
              <span data-testid="admin-audit-count">
                Showing {audit.items.length} of {audit.total} matching audit events.
              </span>
              {audit.isConflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-audit-conflict-reload"
                  onClick={() => audit.reload()}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  Audit changed — reload
                </Button>
              ) : audit.hasNextPage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-audit-load-more"
                  disabled={audit.isFetchingNextPage}
                  onClick={() => audit.fetchNextPage()}
                >
                  {audit.isFetchingNextPage ? "Loading..." : "Load more audit events"}
                </Button>
              ) : (
                <Badge tone="outline">All filtered audit events loaded</Badge>
              )}
            </div>
          </>
        )}
      </section>

      <div className="glass-inset flex items-start gap-2 rounded-2xl border border-hairline p-3 text-caption text-muted-foreground">
        <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
        <p>
          Monitoring is limited to the local mock runtime. Live provider health
          checks, queue workers and production usage accounting are unavailable
          and will require backend integration and server enforcement in FE-12.
        </p>
      </div>
    </div>
  );
}

