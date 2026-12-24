"use client";

import * as React from "react";
import {
  RefreshCw,
  Search,
  ShieldCheck,
  UserCog,
  Users,
} from "lucide-react";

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
import { credentialProviders } from "@/domain/account";
import type { AdminUserSummary } from "@/domain/admin";
import { SponsorDialog } from "@/features/admin/components/sponsor-dialog";
import {
  useAdminInvalidate,
  useAdminUsers,
} from "@/features/admin/queries/admin-queries";

function SponsorshipBadges({ user }: { user: AdminUserSummary }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {credentialProviders.map((provider) => {
        const grant = user.sponsorships.find((item) => item.provider === provider);
        if (!grant) {
          return (
            <Badge key={provider} tone="outline">
              {provider}: none
            </Badge>
          );
        }
        return (
          <Badge
            key={provider}
            tone={grant.active ? "solid" : "outline"}
            title={
              grant.active
                ? `${grant.dailyUnits}/day · ${grant.monthlyUnits}/month · ${grant.concurrencyLimit} concurrent`
                : "Revoked sponsorship"
            }
          >
            {provider}: {grant.active ? "active" : "revoked"}
          </Badge>
        );
      })}
    </div>
  );
}

function StatusConfirmDialog({
  target,
  onClose,
  onReload,
  onSaved,
}: {
  target: { user: AdminUserSummary; status: "active" | "disabled" };
  onClose: () => void;
  onReload: () => void;
  onSaved: (message: string) => void;
}) {
  const runtime = useApplicationRuntime();
  const invalidate = useAdminInvalidate();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);

  async function apply() {
    setPending(true);
    setError(null);
    setConflict(false);
    try {
      await runtime.admin.setUserStatus({
        userId: target.user.userId,
        expectedVersion: target.user.version,
        status: target.status,
      });
      await invalidate();
      onSaved(
        `${target.user.displayName} is now ${target.status === "active" ? "active" : "disabled"}.`,
      );
      onClose();
    } catch (cause) {
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "This user account changed in another session. Reload the latest state before changing its status.",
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
      <DialogContent>
        <DialogTitle>
          {target.status === "disabled"
            ? "Disable this demo account?"
            : "Re-enable this demo account?"}
        </DialogTitle>
        <DialogDescription>
          {target.status === "disabled"
            ? `${target.user.displayName} (${target.user.email}) will be signed out on restore and cannot sign in or call account services until re-enabled. Their private research data is not modified.`
            : `${target.user.displayName} (${target.user.email}) will be able to sign in and use their workspace again.`}
        </DialogDescription>
        {error ? (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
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
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            data-testid="admin-status-confirm-button"
            disabled={pending}
            onClick={() => void apply()}
          >
            {pending
              ? "Saving..."
              : target.status === "disabled"
                ? "Confirm disable"
                : "Confirm enable"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function AdminUsersPanel({
  mode,
  onSwitchTab,
}: {
  mode: "users" | "sponsored";
  onSwitchTab?: (tab: "users") => void;
}) {
  const runtime = useApplicationRuntime();
  const actorId = runtime.session.userId;
  const [search, setSearch] = React.useState("");
  const deferredSearch = React.useDeferredValue(search);
  const [status, setStatus] = React.useState<"all" | "active" | "disabled">("all");
  const [sponsorship, setSponsorship] = React.useState<
    "all" | "sponsored" | "unsponsored"
  >("all");
  const effectiveSponsorship = mode === "sponsored" ? "sponsored" : sponsorship;
  const list = useAdminUsers({
    q: deferredSearch.trim() || undefined,
    status,
    sponsorship: effectiveSponsorship,
  });
  const [sponsorTarget, setSponsorTarget] =
    React.useState<AdminUserSummary | null>(null);
  const [statusTarget, setStatusTarget] = React.useState<{
    user: AdminUserSummary;
    status: "active" | "disabled";
  } | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  function handleSaved(message: string) {
    setFeedback(message);
    setError(null);
  }

  return (
    <section
      aria-labelledby={
        mode === "sponsored" ? "admin-sponsorship-heading" : "admin-users-heading"
      }
      className="flex flex-col gap-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">
            {mode === "sponsored" ? "Provider-specific access" : "Account summaries"}
          </p>
          <h2
            id={
              mode === "sponsored"
                ? "admin-sponsorship-heading"
                : "admin-users-heading"
            }
            className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
          >
            {mode === "sponsored" ? (
              <ShieldCheck aria-hidden className="size-4" />
            ) : (
              <Users aria-hidden className="size-4" />
            )}
            {mode === "sponsored" ? "Sponsored users" : "User management"}
          </h2>
          <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
            {mode === "sponsored"
              ? "Users with active or revoked sponsorship grants. Open a user to update limits or revoke access. Sponsorship never grants administrator privileges and never exposes the administrator's credentials."
              : "Bounded, revision-validated user listing with search and filters. Only safe account metadata and sponsorship state are shown; private research content is never loaded."}
          </p>
        </div>
        {mode === "sponsored" ? (
          <Button type="button" size="sm" variant="outline" onClick={() => onSwitchTab?.("users")}>
            Grant from Users tab
          </Button>
        ) : null}
      </div>

      <div className="glass-inset grid gap-3 rounded-2xl p-3 sm:grid-cols-[minmax(0,1.4fr)_repeat(2,minmax(0,0.8fr))]">
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">Search users</span>
          <span className="relative">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-subtle-foreground"
            />
            <Input
              id="admin-user-search"
              data-testid="admin-user-search"
              value={search}
              maxLength={160}
              placeholder="Name, username, email or workspace"
              className="pl-8"
              onChange={(event) => setSearch(event.target.value)}
            />
          </span>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">Account status</span>
          <select
            id="admin-user-status"
            data-testid="admin-user-status-filter"
            className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
            value={status}
            onChange={(event) =>
              setStatus(event.target.value as "all" | "active" | "disabled")
            }
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="disabled">Disabled</option>
          </select>
        </label>
        {mode === "users" ? (
          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">Sponsorship</span>
            <select
              id="admin-user-sponsorship"
              data-testid="admin-user-sponsorship-filter"
              className="h-9 rounded-xl border border-hairline bg-transparent px-3 text-ui-sm text-foreground"
              value={sponsorship}
              onChange={(event) =>
                setSponsorship(
                  event.target.value as "all" | "sponsored" | "unsponsored",
                )
              }
            >
              <option value="all">All users</option>
              <option value="sponsored">Sponsored</option>
              <option value="unsponsored">Not sponsored</option>
            </select>
          </label>
        ) : (
          <div className="flex items-end">
            <p className="text-caption text-subtle-foreground">
              Filter: sponsored only · revision-validated continuation
            </p>
          </div>
        )}
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="admin-user-feedback"
          className="rounded-xl border border-hairline bg-tint px-3 py-2 text-caption text-foreground"
        >
          {feedback}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground">
          {error}
        </p>
      ) : null}

      {list.isPending ? (
        <p role="status" className="surface-card rounded-2xl p-5 text-caption text-subtle-foreground">
          Loading users...
        </p>
      ) : list.isError && list.items.length === 0 ? (
        <div
          role="alert"
          className="surface-card flex flex-wrap items-center gap-2 rounded-2xl p-5"
        >
          <p className="text-caption text-foreground">
            Users could not be loaded. {toUserMessage(list.error)}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => list.reload()}>
            Reload
          </Button>
        </div>
      ) : list.items.length === 0 ? (
        <p
          className="surface-card rounded-2xl p-5 text-caption text-subtle-foreground"
          data-testid="admin-users-empty"
        >
          {mode === "sponsored"
            ? "No sponsored users match the current filters. Grant sponsorship from the Users tab."
            : "No users match the current search and filters."}
        </p>
      ) : (
        <>
          <ul className="flex flex-col gap-3" data-testid="admin-users-list">
            {list.items.map((user) => {
              const isSelf = user.userId === actorId;
              const isAdmin = user.platformRole === "admin";
              const accountLocked = isSelf || isAdmin;
              return (
                <li
                  key={user.userId}
                  data-testid={`admin-user-row-${user.username}`}
                  className="surface-card rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-ui font-medium text-foreground">
                        {user.displayName}
                        <span className="text-subtle-foreground">
                          @{user.username}
                        </span>
                        {isSelf ? <Badge tone="outline">You</Badge> : null}
                      </p>
                      <p className="mt-0.5 text-caption text-subtle-foreground">
                        {user.email} · {user.workspaceName}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        <Badge tone={user.status === "active" ? "solid" : "outline"}>
                          {user.status}
                        </Badge>
                        <Badge tone={isAdmin ? "solid" : "outline"}>
                          {isAdmin ? "Administrator" : "Regular user"}
                        </Badge>
                        <Badge tone="outline">v{user.version}</Badge>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        data-testid={`admin-user-manage-${user.username}`}
                        disabled={isAdmin || user.status !== "active"}
                        title={
                          isAdmin
                            ? "Sponsorship applies to regular accounts only"
                            : user.status !== "active"
                              ? "Re-enable the account before granting sponsorship"
                              : undefined
                        }
                        onClick={() => setSponsorTarget(user)}
                      >
                        <UserCog aria-hidden className="size-3.5" />
                        Sponsorship
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={user.status === "active" ? "ghost" : "outline"}
                        data-testid={`admin-user-toggle-${user.username}`}
                        disabled={accountLocked}
                        title={
                          isSelf
                            ? "Administrators cannot change their own status"
                            : isAdmin
                              ? "Administrator accounts cannot be disabled here"
                              : undefined
                        }
                        onClick={() =>
                          setStatusTarget({
                            user,
                            status: user.status === "active" ? "disabled" : "active",
                          })
                        }
                      >
                        {user.status === "active" ? "Disable..." : "Enable..."}
                      </Button>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-col gap-1.5 border-t border-hairline pt-3">
                    <p className="label-mono text-subtle-foreground">
                      Sponsorship grants
                    </p>
                    <SponsorshipBadges user={user} />
                    {user.sponsorships.some((grant) => grant.active) ? (
                      <p className="text-caption text-subtle-foreground">
                        {user.sponsorships
                          .filter((grant) => grant.active)
                          .map(
                            (grant) =>
                              `${grant.provider}: ${grant.dailyUnits} units/day · ${grant.monthlyUnits}/month · ${grant.concurrencyLimit} concurrent`,
                          )
                          .join(" | ")}
                      </p>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-subtle-foreground">
            <span data-testid="admin-users-count">
              Showing {list.items.length} of {list.total} matching users.
            </span>
            <div className="flex flex-wrap gap-2">
              {list.isConflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-users-conflict-reload"
                  onClick={() => list.reload()}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  List changed — reload
                </Button>
              ) : list.hasNextPage ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  data-testid="admin-users-load-more"
                  disabled={list.isFetchingNextPage}
                  onClick={() => list.fetchNextPage()}
                >
                  {list.isFetchingNextPage ? "Loading..." : "Load more users"}
                </Button>
              ) : (
                <Badge tone="outline">All results loaded</Badge>
              )}
            </div>
          </div>
        </>
      )}

      {sponsorTarget ? (
        <SponsorDialog
          user={sponsorTarget}
          onClose={() => setSponsorTarget(null)}
          onReload={() => list.reload()}
          onSaved={handleSaved}
        />
      ) : null}
      {statusTarget ? (
        <StatusConfirmDialog
          target={statusTarget}
          onClose={() => setStatusTarget(null)}
          onReload={() => list.reload()}
          onSaved={handleSaved}
        />
      ) : null}
    </section>
  );
}
