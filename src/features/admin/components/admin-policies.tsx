"use client";

import * as React from "react";
import { RefreshCw, Save, ShieldAlert, SlidersHorizontal } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useQueryClient } from "@tanstack/react-query";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { isConflictError, toUserMessage } from "@/domain/contracts";
import {
  updateUsagePolicyInputSchema,
  type UsagePolicy,
  type UsagePolicyValues,
} from "@/domain/admin";
import { formatAdminDate } from "@/features/admin/admin-format";
import {
  adminKeys,
  useAdminInvalidate,
  useAdminOverview,
  useAdminUsagePolicy,
} from "@/features/admin/queries/admin-queries";

type FieldKey =
  | "globalDailyUnits"
  | "globalMonthlyUnits"
  | "perUserDailyUnits"
  | "perUserMonthlyUnits"
  | "sponsoredDailyUnits"
  | "sponsoredMonthlyUnits"
  | "defaultConcurrencyLimit"
  | "exaDailyUnits"
  | "exaMonthlyUnits"
  | "exaMaxConcurrent"
  | "groqDailyUnits"
  | "groqMonthlyUnits"
  | "groqMaxConcurrent";

const FIELD_DEFS: readonly {
  readonly key: FieldKey;
  readonly label: string;
  readonly hint: string;
  readonly max: number;
}[] = [
  { key: "globalDailyUnits", label: "Global daily units", hint: "Across all users and providers per UTC day.", max: 10_000_000 },
  { key: "globalMonthlyUnits", label: "Global monthly units", hint: "Across all users and providers per month.", max: 100_000_000 },
  { key: "perUserDailyUnits", label: "Per-user daily units", hint: "Default daily ceiling for a regular account.", max: 1_000_000 },
  { key: "perUserMonthlyUnits", label: "Per-user monthly units", hint: "Default monthly ceiling for a regular account.", max: 10_000_000 },
  { key: "sponsoredDailyUnits", label: "Sponsored daily ceiling", hint: "Maximum daily units a sponsored grant may receive.", max: 1_000_000 },
  { key: "sponsoredMonthlyUnits", label: "Sponsored monthly ceiling", hint: "Maximum monthly units a sponsored grant may receive.", max: 10_000_000 },
  { key: "defaultConcurrencyLimit", label: "Default concurrency", hint: "Whole-number concurrent job ceiling.", max: 100 },
  { key: "exaDailyUnits", label: "Exa daily units", hint: "Provider-specific daily limit for Exa retrieval.", max: 1_000_000 },
  { key: "exaMonthlyUnits", label: "Exa monthly units", hint: "Provider-specific monthly limit for Exa retrieval.", max: 10_000_000 },
  { key: "exaMaxConcurrent", label: "Exa max concurrent", hint: "Provider-specific concurrent ceiling for Exa.", max: 100 },
  { key: "groqDailyUnits", label: "Groq daily units", hint: "Provider-specific daily limit for Groq generation.", max: 1_000_000 },
  { key: "groqMonthlyUnits", label: "Groq monthly units", hint: "Provider-specific monthly limit for Groq generation.", max: 10_000_000 },
  { key: "groqMaxConcurrent", label: "Groq max concurrent", hint: "Provider-specific concurrent ceiling for Groq.", max: 100 },
];

function draftFromPolicy(policy: UsagePolicy): Record<FieldKey, string> {
  return {
    globalDailyUnits: String(policy.globalDailyUnits),
    globalMonthlyUnits: String(policy.globalMonthlyUnits),
    perUserDailyUnits: String(policy.perUserDailyUnits),
    perUserMonthlyUnits: String(policy.perUserMonthlyUnits),
    sponsoredDailyUnits: String(policy.sponsoredDailyUnits),
    sponsoredMonthlyUnits: String(policy.sponsoredMonthlyUnits),
    defaultConcurrencyLimit: String(policy.defaultConcurrencyLimit),
    exaDailyUnits: String(policy.providerLimits.exa.dailyUnits),
    exaMonthlyUnits: String(policy.providerLimits.exa.monthlyUnits),
    exaMaxConcurrent: String(policy.providerLimits.exa.maxConcurrent),
    groqDailyUnits: String(policy.providerLimits.groq.dailyUnits),
    groqMonthlyUnits: String(policy.providerLimits.groq.monthlyUnits),
    groqMaxConcurrent: String(policy.providerLimits.groq.maxConcurrent),
  };
}

function buildPolicyValues(
  draft: Record<FieldKey, string>,
): { values: UsagePolicyValues | null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const parsed = new Map<FieldKey, number>();
  for (const def of FIELD_DEFS) {
    const raw = draft[def.key].trim();
    if (!/^\d+$/.test(raw)) {
      errors[def.key] = `${def.label} must be a positive whole number.`;
      continue;
    }
    const value = Number(raw);
    if (!Number.isSafeInteger(value) || value < 1 || value > def.max) {
      errors[def.key] = `${def.label} must be between 1 and ${def.max.toLocaleString()}.`;
      continue;
    }
    parsed.set(def.key, value);
  }
  if (Object.keys(errors).length > 0) {
    return { values: null, errors };
  }
  const values: UsagePolicyValues = {
    globalDailyUnits: parsed.get("globalDailyUnits")!,
    globalMonthlyUnits: parsed.get("globalMonthlyUnits")!,
    perUserDailyUnits: parsed.get("perUserDailyUnits")!,
    perUserMonthlyUnits: parsed.get("perUserMonthlyUnits")!,
    sponsoredDailyUnits: parsed.get("sponsoredDailyUnits")!,
    sponsoredMonthlyUnits: parsed.get("sponsoredMonthlyUnits")!,
    defaultConcurrencyLimit: parsed.get("defaultConcurrencyLimit")!,
    providerLimits: {
      exa: {
        dailyUnits: parsed.get("exaDailyUnits")!,
        monthlyUnits: parsed.get("exaMonthlyUnits")!,
        maxConcurrent: parsed.get("exaMaxConcurrent")!,
      },
      groq: {
        dailyUnits: parsed.get("groqDailyUnits")!,
        monthlyUnits: parsed.get("groqMonthlyUnits")!,
        maxConcurrent: parsed.get("groqMaxConcurrent")!,
      },
    },
  };
  const check = updateUsagePolicyInputSchema.safeParse({
    expectedVersion: 1,
    policy: values,
  });
  if (!check.success) {
    for (const issue of check.error.issues) {
      const path = issue.path.join(".");
      const key = path.includes("providerLimits.exa.dailyUnits")
        ? "exaDailyUnits"
        : path.includes("providerLimits.exa.monthlyUnits")
          ? "exaMonthlyUnits"
          : path.includes("providerLimits.groq.dailyUnits")
            ? "groqDailyUnits"
            : path.includes("providerLimits.groq.monthlyUnits")
              ? "groqMonthlyUnits"
              : path.includes("providerLimits.exa.maxConcurrent")
                ? "exaMaxConcurrent"
                : path.includes("providerLimits.groq.maxConcurrent")
                  ? "groqMaxConcurrent"
                  : issue.path[issue.path.length - 1];
      const mapped = typeof key === "string" ? key : "form";
      errors[mapped] = issue.message;
    }
    return { values: null, errors };
  }
  return { values: check.data.policy, errors: {} };
}

export function AdminPoliciesPanel() {
  const runtime = useApplicationRuntime();
  const queryClient = useQueryClient();
  const actorId = runtime.session.userId;
  const policy = useAdminUsagePolicy();
  const overview = useAdminOverview();
  const invalidate = useAdminInvalidate();
  const [draft, setDraft] = React.useState<Record<FieldKey, string> | null>(null);
  const [draftVersion, setDraftVersion] = React.useState<number | null>(null);
  const [pending, setPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {},
  );

  if (policy.isPending || !policy.data) {
    return (
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        {policy.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-caption text-foreground">
              Usage policy could not be loaded. {toUserMessage(policy.error)}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => void policy.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <p role="status" className="text-caption text-subtle-foreground">
            Loading usage policy...
          </p>
        )}
      </section>
    );
  }

  const currentPolicy = policy.data;
  const effectiveDraft = draft ?? draftFromPolicy(currentPolicy);
  const dirty = draft !== null;
  const loadedVersion = draftVersion ?? currentPolicy.version;
  const externalChange =
    draft !== null &&
    draftVersion !== null &&
    currentPolicy.version !== draftVersion;

  async function reloadLatest() {
    setError(null);
    setConflict(false);
    setFieldErrors({});
    const result = await policy.refetch();
    if (result.data) {
      setDraft(null);
      setDraftVersion(null);
      setFeedback("Latest usage policy loaded.");
    }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setConflict(false);
    setFieldErrors({});
    const checked = buildPolicyValues(effectiveDraft);
    if (!checked.values) {
      setFieldErrors(checked.errors);
      setError("Rejected: fix the highlighted policy limits before saving.");
      return;
    }
    setPending(true);
    try {
      const saved = await runtime.admin.updateUsagePolicy({
        expectedVersion: loadedVersion,
        policy: checked.values,
      });
      queryClient.setQueryData(adminKeys(actorId).policy, saved);
      setDraft(null);
      setDraftVersion(null);
      setFeedback(
        `Usage policy saved as version ${saved.version}. Development configuration only; not approved production billing policy.`,
      );
      await invalidate();
    } catch (cause) {
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "Usage policy changed in another session. Reload the latest version before saving again; your draft is preserved.",
        );
      } else {
        setError(toUserMessage(cause));
      }
    } finally {
      setPending(false);
    }
  }

  const simulatedUsage = overview.data?.usage;
  const health = overview.data?.health;

  return (
    <section aria-labelledby="admin-policy-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Usage policy configuration</p>
          <h2
            id="admin-policy-heading"
            className="mt-1 flex items-center gap-2 text-title-md font-medium text-foreground"
          >
            <SlidersHorizontal aria-hidden className="size-4" />
            Usage policies
          </h2>
          <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
            Configure global, per-user, sponsored-user and provider-specific
            limits with daily and monthly periods. Negative, malformed,
            zero and unsupported limits are rejected. These are development
            configuration defaults, not approved production billing policy.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline" data-testid="policy-version">
            Version {loadedVersion}
          </Badge>
          <span className="text-caption text-subtle-foreground">
            Updated {formatAdminDate(currentPolicy.updatedAt)}
          </span>
        </div>
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <form
          onSubmit={(event) => void save(event)}
          className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5"
          aria-label="Usage policy configuration"
          noValidate
        >
          {externalChange ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
            >
              <span>
                Usage policy changed in another tab or session. Reload the
                latest version; your unsaved draft has not been overwritten.
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void reloadLatest()}>
                <RefreshCw aria-hidden className="size-3.5" />
                Reload latest
              </Button>
            </div>
          ) : null}
          {feedback ? (
            <p
              role="status"
              data-testid="policy-save-feedback"
              className="rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
            >
              {feedback}
            </p>
          ) : null}
          {error ? (
            <div
              role="alert"
              data-testid="policy-error"
              className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
            >
              <p>{error}</p>
              {conflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  data-testid="policy-reload-latest"
                  onClick={() => void reloadLatest()}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  Reload latest
                </Button>
              ) : null}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            {FIELD_DEFS.map((def) => (
              <label key={def.key} className="flex flex-col gap-1.5">
                <span className="label-mono text-subtle-foreground">
                  {def.label}
                </span>
                <input
                  id={`policy-${def.key}`}
                  data-testid={`policy-${def.key}`}
                  type="text"
                  inputMode="numeric"
                  value={effectiveDraft[def.key]}
                  disabled={pending}
                  aria-invalid={fieldErrors[def.key] ? true : undefined}
                  onChange={(event) => {
                    const value = event.target.value;
                    setDraft((current) => ({
                      ...(current ?? effectiveDraft),
                      [def.key]: value,
                    }));
                    setDraftVersion((version) => version ?? currentPolicy.version);
                    setFeedback(null);
                    setError(null);
                  }}
                  className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-focus)] disabled:opacity-60"
                />
                {fieldErrors[def.key] ? (
                  <span
                    role="alert"
                    className="text-caption text-foreground"
                  >
                    {fieldErrors[def.key]}
                  </span>
                ) : (
                  <span className="text-caption text-subtle-foreground">
                    {def.hint}
                  </span>
                )}
              </label>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-caption text-subtle-foreground">
              {dirty ? "Unsaved policy changes." : "No unsaved changes."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={pending || !dirty}
                onClick={() => {
                  setDraft(null);
                  setDraftVersion(null);
                  setError(null);
                  setConflict(false);
                  setFieldErrors({});
                }}
              >
                Discard draft
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={pending}
                data-testid="policy-save-button"
              >
                <Save aria-hidden className="size-3.5" />
                {pending ? "Saving..." : "Save usage policy"}
              </Button>
            </div>
          </div>
        </form>

        <aside className="flex flex-col gap-4">
          <div className="surface-card rounded-2xl p-4">
            <p className="label-mono text-subtle-foreground">
              Simulated usage (persisted buckets)
            </p>
            <h3 className="mt-1 text-ui font-medium text-foreground">
              Actual local usage vs configured policy
            </h3>
            {overview.isPending ? (
              <p role="status" className="mt-2 text-caption text-subtle-foreground">
                Loading simulated usage...
              </p>
            ) : overview.isError ? (
              <p role="alert" className="mt-2 text-caption text-foreground">
                Simulated usage summary unavailable.
              </p>
            ) : simulatedUsage ? (
              <dl className="mt-3 grid grid-cols-2 gap-3 text-caption">
                <div>
                  <dt className="text-subtle-foreground">Quota buckets</dt>
                  <dd className="numeric mt-0.5 text-ui text-foreground">
                    {simulatedUsage.quotaBuckets}
                  </dd>
                </div>
                <div>
                  <dt className="text-subtle-foreground">Total allowance</dt>
                  <dd className="numeric mt-0.5 text-ui text-foreground">
                    {simulatedUsage.totalAllowance}
                  </dd>
                </div>
                <div>
                  <dt className="text-subtle-foreground">Used</dt>
                  <dd className="numeric mt-0.5 text-ui text-foreground">
                    {simulatedUsage.totalUsed}
                  </dd>
                </div>
                <div>
                  <dt className="text-subtle-foreground">Reserved</dt>
                  <dd className="numeric mt-0.5 text-ui text-foreground">
                    {simulatedUsage.totalReserved}
                  </dd>
                </div>
              </dl>
            ) : null}
            <p className="mt-3 text-caption text-subtle-foreground">
              {simulatedUsage?.note ??
                "Simulated demo quota aggregates only; production provider usage is unavailable."}
            </p>
          </div>
          <div className="glass-inset flex items-start gap-2 rounded-2xl border border-hairline p-4 text-caption text-muted-foreground">
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            <div>
              <p className="font-medium text-foreground">
                Live usage, billing and provider health: unavailable
              </p>
              <p className="mt-1">
                {health?.note ??
                  "Production usage accounting, cost ledger, provider health checks and billing are not connected in this mock build. Development defaults here are not approved production billing policy."}
              </p>
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
