"use client";

import * as React from "react";
import { RefreshCw, ShieldAlert, UserCog } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { isConflictError, toUserMessage } from "@/domain/contracts";
import {
  credentialProviders,
  type CredentialProvider,
  type SponsorGrant,
} from "@/domain/account";
import type { AdminUserSummary } from "@/domain/admin";
import {
  useAdminInvalidate,
  useAdminUsagePolicy,
} from "@/features/admin/queries/admin-queries";
import { broadcastAccountMutation } from "@/features/account/account-sync";

function parseLimit(value: string, label: string, max: number): number | string {
  if (!/^\d+$/.test(value.trim())) {
    return `${label} must be a positive whole number.`;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > max) {
    return `${label} must be a whole number between 1 and ${max}.`;
  }
  return parsed;
}

export function SponsorDialog({
  user,
  onClose,
  onReload,
  onSaved,
}: {
  user: AdminUserSummary;
  onClose: () => void;
  onReload: () => void;
  onSaved: (message: string) => void;
}) {
  const runtime = useApplicationRuntime();
  const invalidate = useAdminInvalidate();
  const policy = useAdminUsagePolicy();
  const initialProvider: CredentialProvider =
    user.sponsorships.find((grant) => grant.active)?.provider ??
    credentialProviders[0];
  const [provider, setProvider] =
    React.useState<CredentialProvider>(initialProvider);

  function grantFor(target: CredentialProvider): SponsorGrant | null {
    return (
      user.sponsorships.find((grant) => grant.provider === target) ?? null
    );
  }

  const grant = grantFor(provider);
  const [dailyUnits, setDailyUnits] = React.useState(
    String(grant?.dailyUnits ?? 20),
  );
  const [monthlyUnits, setMonthlyUnits] = React.useState(
    String(grant?.monthlyUnits ?? 200),
  );
  const [concurrencyLimit, setConcurrencyLimit] = React.useState(
    String(grant?.concurrencyLimit ?? 2),
  );
  const [confirmAction, setConfirmAction] = React.useState<
    "grant" | "revoke" | null
  >(null);
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string>>(
    {},
  );

  function changeProvider(next: CredentialProvider) {
    setProvider(next);
    const target = grantFor(next);
    setDailyUnits(String(target?.dailyUnits ?? 20));
    setMonthlyUnits(String(target?.monthlyUnits ?? 200));
    setConcurrencyLimit(String(target?.concurrencyLimit ?? 2));
    setConfirmAction(null);
    setError(null);
    setConflict(false);
    setFieldErrors({});
  }

  const providerCeiling = policy.data?.providerLimits[provider];
  const dailyCeiling = Math.min(
    policy.data?.sponsoredDailyUnits ?? 1_000_000,
    providerCeiling?.dailyUnits ?? 1_000_000,
  );
  const monthlyCeiling = Math.min(
    policy.data?.sponsoredMonthlyUnits ?? 10_000_000,
    providerCeiling?.monthlyUnits ?? 10_000_000,
  );
  const concurrencyCeiling = Math.min(
    policy.data?.defaultConcurrencyLimit ?? 100,
    providerCeiling?.maxConcurrent ?? 100,
  );

  function validateGrantInputs():
    | { dailyUnits: number; monthlyUnits: number; concurrencyLimit: number }
    | null {
    const daily = parseLimit(dailyUnits, "Daily units", dailyCeiling);
    const monthly = parseLimit(monthlyUnits, "Monthly units", monthlyCeiling);
    const concurrency = parseLimit(
      concurrencyLimit,
      "Concurrency limit",
      concurrencyCeiling,
    );
    const errors: Record<string, string> = {};
    if (typeof daily === "string") errors.dailyUnits = daily;
    if (typeof monthly === "string") errors.monthlyUnits = monthly;
    if (typeof concurrency === "string") errors.concurrencyLimit = concurrency;
    if (typeof daily === "number" && typeof monthly === "number" && monthly < daily) {
      errors.monthlyUnits = "Monthly units must be at least daily units.";
    }
    setFieldErrors(errors);
    if (Object.keys(errors).length > 0) return null;
    return {
      dailyUnits: daily as number,
      monthlyUnits: monthly as number,
      concurrencyLimit: concurrency as number,
    };
  }

  async function mutate(action: "grant" | "revoke") {
    setError(null);
    setConflict(false);
    setPending(true);
    try {
      if (action === "revoke") {
        await runtime.admin.setSponsorship({
          userId: user.userId,
          provider,
          active: false,
          expectedVersion: grant?.version ?? 0,
        });
        await invalidate();
        broadcastAccountMutation(
          { workspaceId: user.workspaceId, userId: user.userId },
          ["usage"],
        );
        onSaved(
          `Revoked ${provider} sponsorship for ${user.displayName}. Sponsor access no longer applies; administrator privileges were never involved.`,
        );
        onClose();
      } else {
        const limits = validateGrantInputs();
        if (!limits) {
          setPending(false);
          return;
        }
        await runtime.admin.setSponsorship({
          userId: user.userId,
          provider,
          active: true,
          expectedVersion: grant?.version ?? 0,
          ...limits,
        });
        await invalidate();
        broadcastAccountMutation(
          { workspaceId: user.workspaceId, userId: user.userId },
          ["usage"],
        );
        onSaved(
          `Granted ${provider} sponsorship to ${user.displayName} (${limits.dailyUnits}/day, ${limits.monthlyUnits}/month, ${limits.concurrencyLimit} concurrent). No administrator privileges were granted.`,
        );
        onClose();
      }
    } catch (cause) {
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "Sponsorship changed in another session. Reload the latest user list before applying a new change.",
        );
      } else {
        setError(toUserMessage(cause));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl">
        <DialogTitle className="flex items-center gap-2">
          <UserCog aria-hidden className="size-4" />
          Manage sponsorship · {user.displayName}
        </DialogTitle>
        <DialogDescription>
          Grant or revoke provider-specific sponsored access with explicit
          usage restrictions. Sponsorship is independent of workspace
          ownership and never grants administrator privileges.
        </DialogDescription>

        <div className="mt-4 grid gap-4">
          <div className="glass-inset flex flex-wrap items-center justify-between gap-2 rounded-2xl p-3">
            <div>
              <p className="text-ui-sm font-medium text-foreground">
                {user.displayName}{" "}
                <span className="text-subtle-foreground">@{user.username}</span>
              </p>
              <p className="text-caption text-subtle-foreground">
                {user.email} · {user.workspaceName}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Badge tone="outline">
                {user.platformRole === "admin" ? "Administrator" : "Regular user"}
              </Badge>
              <Badge tone={user.status === "active" ? "solid" : "outline"}>
                {user.status}
              </Badge>
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">Provider</span>
            <select
              id="sponsor-provider"
              data-testid="sponsor-provider"
              className="h-10 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
              value={provider}
              disabled={pending}
              onChange={(event) =>
                changeProvider(event.target.value as CredentialProvider)
              }
            >
              {credentialProviders.map((item) => (
                <option key={item} value={item}>
                  {item === "exa" ? "Exa · research retrieval" : "Groq · generation"}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={grant?.active ? "solid" : "outline"}
            >
              {grant?.active
                ? "Active grant"
                : grant
                  ? "Revoked grant"
                  : "No grant exists"}
            </Badge>
            <span className="text-caption text-subtle-foreground">
              Version {grant?.version ?? 0} · updated{" "}
              {grant ? new Date(grant.updatedAt).toLocaleString() : "never"}
            </span>
          </div>

          <fieldset className="glass-inset grid gap-3 rounded-2xl p-3 sm:grid-cols-3">
            <legend className="px-1 text-caption text-subtle-foreground">
              Usage restrictions for active sponsorship
            </legend>
            <p
              className="text-caption text-subtle-foreground sm:col-span-3"
              data-testid="sponsor-policy-ceilings"
            >
              Policy ceilings for {provider}: {dailyCeiling} units/day ·{" "}
              {monthlyCeiling} units/month · {concurrencyCeiling} concurrent
              {policy.isPending ? " (loading current policy...)" : ""}
            </p>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Daily units
              </span>
              <Input
                id="sponsor-daily"
                data-testid="sponsor-daily"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={dailyUnits}
                disabled={pending}
                onChange={(event) => setDailyUnits(event.target.value)}
              />
              {fieldErrors.dailyUnits ? (
                <span role="alert" className="text-caption text-foreground">
                  {fieldErrors.dailyUnits}
                </span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Monthly units
              </span>
              <Input
                id="sponsor-monthly"
                data-testid="sponsor-monthly"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={monthlyUnits}
                disabled={pending}
                onChange={(event) => setMonthlyUnits(event.target.value)}
              />
              {fieldErrors.monthlyUnits ? (
                <span role="alert" className="text-caption text-foreground">
                  {fieldErrors.monthlyUnits}
                </span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Concurrency
              </span>
              <Input
                id="sponsor-concurrency"
                data-testid="sponsor-concurrency"
                type="number"
                inputMode="numeric"
                min={1}
                step={1}
                value={concurrencyLimit}
                disabled={pending}
                onChange={(event) => setConcurrencyLimit(event.target.value)}
              />
              {fieldErrors.concurrencyLimit ? (
                <span role="alert" className="text-caption text-foreground">
                  {fieldErrors.concurrencyLimit}
                </span>
              ) : null}
            </label>
          </fieldset>

          {error ? (
            <div
              role="alert"
              data-testid="sponsor-error"
              className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
            >
              <p>{error}</p>
              {conflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => {
                    onReload();
                    onClose();
                  }}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  Reload and close
                </Button>
              ) : null}
            </div>
          ) : null}

          {confirmAction ? (
            <div
              role="alertdialog"
              aria-label="Confirm sponsorship change"
              data-testid="sponsor-confirm-panel"
              className="rounded-2xl border border-hairline bg-black/5 p-3 text-caption text-foreground"
            >
              <p className="flex items-start gap-2">
                <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
                {confirmAction === "grant"
                  ? `Confirm granting active ${provider} sponsorship to ${user.displayName}? This grants provider-specific eligibility only and does not grant administrator privileges.`
                  : `Confirm revoking ${provider} sponsorship for ${user.displayName}? Their user-facing sponsored access will become revoked immediately.`}
              </p>
              <div className="mt-3 flex flex-wrap justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={pending}
                  onClick={() => setConfirmAction(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  data-testid="sponsor-confirm-button"
                  disabled={pending}
                  onClick={() => void mutate(confirmAction)}
                >
                  {pending
                    ? "Applying..."
                    : confirmAction === "grant"
                      ? "Confirm grant"
                      : "Confirm revoke"}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={pending}>
              Close
            </Button>
            {grant?.active ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={pending}
                data-testid="sponsor-revoke-button"
                onClick={() => {
                  setFieldErrors({});
                  setError(null);
                  setConfirmAction("revoke");
                }}
              >
                Revoke sponsorship
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              disabled={pending}
              data-testid="sponsor-grant-button"
              onClick={() => {
                const limits = validateGrantInputs();
                if (!limits) return;
                setError(null);
                setConfirmAction("grant");
              }}
            >
              {grant?.active ? "Update grant..." : "Grant sponsorship..."}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
