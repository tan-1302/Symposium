"use client";

import * as React from "react";
import Link from "next/link";
import {
  Activity,
  BookOpen,
  CheckSquare,
  CircleDot,
  FolderKanban,
  Link2,
  NotebookPen,
  Pencil,
  RefreshCw,
  Sparkles,
  UserRound,
  Waypoints,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { PageScroll } from "@/components/layout/page-scroll";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import {
  humanizeToken,
  isConflictError,
  toUserMessage,
} from "@/domain/contracts";
import type { ActivityEvent } from "@/domain/collections";
import type { ProfileStats, UserProfile } from "@/domain/account";
import { CollectionsPanel } from "@/features/notes/components/collections-panel";
import {
  PROFILE_ACTIVITY_LIMIT,
  useProfile,
  useProfileActivity,
  useProfileStats,
  useUpdateProfile,
} from "@/features/profile/queries/profile-queries";
import { useAccountMutationSync } from "@/features/account/account-sync";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
}

function humanizeEvent(value: string): string {
  return humanizeToken(value.replace(/\./g, " "));
}

function formatDate(value: string | null | undefined): string {
  if (!value) return "Not yet";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

const STAT_CARDS: readonly {
  readonly key: keyof ProfileStats;
  readonly label: string;
  readonly icon: React.ComponentType<{ className?: string }>;
  readonly href: string;
  readonly hint: string;
}[] = [
  {
    key: "observations",
    label: "Observations",
    icon: CircleDot,
    href: "/playground",
    hint: "Formal observations in this workspace",
  },
  {
    key: "selfObservations",
    label: "Self-Observations",
    icon: UserRound,
    href: "/playground",
    hint: "Personal sense-making nodes",
  },
  {
    key: "connections",
    label: "Connections",
    icon: Link2,
    href: "/playground",
    hint: "Structured cross-entity relationships",
  },
  {
    key: "selfStrings",
    label: "Self-Strings",
    icon: Waypoints,
    href: "/playground",
    hint: "Personal rationale relationships",
  },
  {
    key: "researchEntries",
    label: "Research entries",
    icon: Sparkles,
    href: "/playground",
    hint: "Notes attached to observations and connections",
  },
  {
    key: "notes",
    label: "Notes",
    icon: NotebookPen,
    href: "/notes",
    hint: "Active research notebook notes",
  },
  {
    key: "checklists",
    label: "Checklists",
    icon: CheckSquare,
    href: "/checklist",
    hint: "Active research checklists",
  },
  {
    key: "collections",
    label: "Collections",
    icon: FolderKanban,
    href: "#collections",
    hint: "Active typed entity collections",
  },
];

function activityLink(event: ActivityEvent): string | null {
  switch (event.entityType) {
    case "observation":
      return `/observations/${event.entityId}`;
    case "connection":
      return `/connections/${event.entityId}`;
    case "note":
      return `/notes/${event.entityId}`;
    case "checklist":
      return `/checklist/${event.entityId}`;
    case "collection":
      return "#collections";
    case "checklist_item":
      return "/checklist";
    default:
      return null;
  }
}

function safeMetadataSummary(metadata: Record<string, unknown>): string {
  const allowed = new Set([
    "memberCount",
    "itemCount",
    "status",
    "kind",
    "priority",
    "previousStatus",
  ]);
  const parts: string[] = [];
  for (const [key, value] of Object.entries(metadata)) {
    if (!allowed.has(key)) continue;
    if (
      typeof value === "number" ||
      typeof value === "boolean" ||
      (typeof value === "string" && value.length <= 64)
    ) {
      parts.push(`${humanizeToken(key)}: ${String(value)}`);
    }
  }
  return parts.join(" · ");
}

function ProfileIdentity({
  profile,
  accountEmail,
  accountRole,
  accountStatus,
  accountCreatedAt,
  workspaceName,
}: {
  profile: UserProfile;
  accountEmail: string;
  accountRole: string;
  accountStatus: string;
  accountCreatedAt: string;
  workspaceName: string;
}) {
  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const update = useUpdateProfile();
  const [editing, setEditing] = React.useState(false);
  const [displayName, setDisplayName] = React.useState(profile.displayName);
  const [username, setUsername] = React.useState(profile.username);
  const [bio, setBio] = React.useState(profile.bio);
  const [avatarPath, setAvatarPath] = React.useState(profile.avatarPath ?? "");
  const [loadedVersion, setLoadedVersion] = React.useState(profile.version);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<
    Record<string, string[]>
  >({});

  if (loadedVersion !== profile.version && !editing) {
    setLoadedVersion(profile.version);
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setBio(profile.bio);
    setAvatarPath(profile.avatarPath ?? "");
  }

  function openEditor() {
    setDisplayName(profile.displayName);
    setUsername(profile.username);
    setBio(profile.bio);
    setAvatarPath(profile.avatarPath ?? "");
    setLoadedVersion(profile.version);
    setError(null);
    setConflict(false);
    setFieldErrors({});
    setFeedback(null);
    setEditing(true);
  }

  async function reloadLatest() {
    setError(null);
    setConflict(false);
    setFieldErrors({});
    const result = await runtime.account.getProfile();
    setLoadedVersion(result.version);
    setDisplayName(result.displayName);
    setUsername(result.username);
    setBio(result.bio);
    setAvatarPath(result.avatarPath ?? "");
    await update.reset();
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setConflict(false);
    setFieldErrors({});
    setFeedback(null);
    try {
      const saved = await update.mutateAsync({
        expectedVersion: loadedVersion,
        displayName,
        username,
        bio,
        avatarPath: avatarPath.trim() ? avatarPath.trim() : null,
      });
      setLoadedVersion(saved.version);
      setDisplayName(saved.displayName);
      setUsername(saved.username);
      setBio(saved.bio);
      setAvatarPath(saved.avatarPath ?? "");
      setEditing(false);
      setFeedback("Profile saved.");
    } catch (cause) {
      const nextFieldErrors = isConflictError(cause)
        ? {}
        : fieldErrorsFrom(cause);
      setFieldErrors(nextFieldErrors);
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "This profile changed in another tab or session. Reload the latest profile before saving again.",
        );
      } else {
        setError(toUserMessage(cause));
      }
    }
  }

  return (
    <section
      aria-labelledby="profile-identity-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div
            aria-hidden
            className="flex size-16 shrink-0 items-center justify-center rounded-full border border-hairline-strong bg-surface-recessed font-serif text-[1.6rem] leading-none font-medium text-foreground"
          >
            {initials(profile.displayName) || "S"}
          </div>
          <div className="min-w-0">
            <p className="label-mono text-subtle-foreground">Researcher profile</p>
            <h2
              id="profile-identity-heading"
              data-testid="profile-display-name"
              className="mt-1 truncate text-title-lg font-medium text-foreground"
            >
              {profile.displayName}
            </h2>
            <p className="mt-0.5 flex flex-wrap items-center gap-2 text-ui-sm text-muted-foreground">
              <span data-testid="profile-username">@{profile.username}</span>
              <span aria-hidden>·</span>
              <span>{profile.email}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <Badge tone="outline">{accountRole}</Badge>
              <Badge tone={accountStatus === "active" ? "solid" : "outline"}>
                {humanizeToken(accountStatus)}
              </Badge>
              {profile.avatarPath ? (
                <Badge tone="outline" data-testid="profile-avatar-reference">
                  Avatar: {profile.avatarPath}
                </Badge>
              ) : (
                <Badge tone="outline">Monogram avatar</Badge>
              )}
            </div>
          </div>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => (editing ? setEditing(false) : openEditor())}
          data-testid="profile-edit-button"
        >
          <Pencil aria-hidden className="size-3.5" />
          {editing ? "Close editor" : "Edit profile"}
        </Button>
      </div>

      <p
        data-testid="profile-bio"
        className="mt-4 max-w-3xl text-ui text-muted-foreground"
      >
        {profile.bio || "No biography yet. Add a short note about your research interests."}
      </p>

      <dl className="mt-5 grid gap-3 border-t border-hairline pt-4 text-ui-sm sm:grid-cols-2 lg:grid-cols-4">
        <div>
          <dt className="label-mono text-subtle-foreground">Account</dt>
          <dd className="mt-1 truncate text-foreground" data-testid="profile-email">
            {accountEmail}
          </dd>
        </div>
        <div>
          <dt className="label-mono text-subtle-foreground">Workspace</dt>
          <dd className="mt-1 truncate text-foreground">{workspaceName}</dd>
        </div>
        <div>
          <dt className="label-mono text-subtle-foreground">Platform role</dt>
          <dd className="mt-1 text-foreground">{accountRole}</dd>
        </div>
        <div>
          <dt className="label-mono text-subtle-foreground">Member since</dt>
          <dd className="mt-1 text-foreground">{formatDate(accountCreatedAt)}</dd>
        </div>
      </dl>

      {feedback ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-success-border bg-success-surface px-3.5 py-2.5 text-caption text-foreground"
        >
          {feedback}
        </p>
      ) : null}

      {editing ? (
        <form
          onSubmit={(event) => void save(event)}
          className="glass-inset mt-5 grid gap-4 rounded-2xl p-4"
          aria-label="Edit profile"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Display name
              </span>
              <Input
                id="profile-display-name-input"
                value={displayName}
                required
                maxLength={120}
                disabled={update.isPending || isApiMode}
                onChange={(event) => setDisplayName(event.target.value)}
              />
              {isApiMode ? (
                <span className="text-caption text-subtle-foreground">
                  The accepted backend profile stores username only. Display
                  name is derived from your username until a displayName field
                  is added to the API contract.
                </span>
              ) : null}
              {fieldErrors.displayName?.[0] ? (
                <span className="text-caption text-foreground" role="alert">
                  {fieldErrors.displayName[0]}
                </span>
              ) : null}
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">Username</span>
              <Input
                id="profile-username-input"
                value={username}
                required
                maxLength={32}
                disabled={update.isPending}
                onChange={(event) => setUsername(event.target.value)}
              />
              {fieldErrors.username?.[0] ? (
                <span className="text-caption text-foreground" role="alert">
                  {fieldErrors.username[0]}
                </span>
              ) : null}
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">
              Biography
            </span>
            <Textarea
              id="profile-bio-input"
              value={bio}
              maxLength={600}
              rows={3}
              disabled={update.isPending}
              onChange={(event) => setBio(event.target.value)}
            />
            {fieldErrors.bio?.[0] ? (
              <span className="text-caption text-foreground" role="alert">
                {fieldErrors.bio[0]}
              </span>
            ) : null}
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">
              Avatar reference
            </span>
            <Input
              id="profile-avatar-input"
              value={avatarPath}
              maxLength={512}
              placeholder="Synthetic reference, e.g. avatars/avery-monogram"
              disabled={update.isPending}
              onChange={(event) => setAvatarPath(event.target.value)}
            />
            <span className="text-caption text-subtle-foreground">
              {isApiMode
                ? "Only references accepted by the profile API can be stored; binary avatar storage is not part of the current backend contract, so a monogram is rendered."
                : "Avatar binary uploads arrive with the private Storage integration; the demo stores only a reference and renders a monogram."}
            </span>
            {fieldErrors.avatarPath?.[0] ? (
              <span className="text-caption text-foreground" role="alert">
                {fieldErrors.avatarPath[0]}
              </span>
            ) : null}
          </label>
          {error ? (
            <div
              role="alert"
              className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
            >
              <p>{error}</p>
              {conflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={() => void reloadLatest()}
                >
                  <RefreshCw aria-hidden className="size-3.5" />
                  Reload latest
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setEditing(false)}
              disabled={update.isPending}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={update.isPending}
              data-testid="profile-save-button"
            >
              {update.isPending ? "Saving..." : "Save profile"}
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function fieldErrorsFrom(cause: unknown): Record<string, string[]> {
  if (
    cause &&
    typeof cause === "object" &&
    "fieldErrors" in cause &&
    cause.fieldErrors &&
    typeof cause.fieldErrors === "object"
  ) {
    return cause.fieldErrors as Record<string, string[]>;
  }
  return {};
}

function StatsSection() {
  const stats = useProfileStats();
  return (
    <section
      aria-labelledby="profile-stats-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Persisted workspace data</p>
          <h2
            id="profile-stats-heading"
            className="mt-1 font-serif text-title-lg font-semibold text-foreground"
          >
            Research statistics
          </h2>
          <p className="mt-1 max-w-2xl text-caption leading-relaxed text-muted-foreground">
            Counts are read directly from the active workspace in IndexedDB.
            Archived entities, notes, checklists and collections are excluded;
            no placeholder metrics are shown.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void stats.refetch()}
          disabled={stats.isFetching}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          {stats.isFetching ? "Refreshing..." : "Refresh"}
        </Button>
      </div>
      {stats.isPending ? (
        <div role="status" className="mt-5">
          <span className="sr-only">Loading research statistics...</span>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {Array.from({ length: 8 }, (_, index) => (
              <div
                key={index}
                className="glass-inset flex flex-col gap-2.5 rounded-xl p-3.5"
              >
                <Skeleton className="h-3 w-16" />
                <Skeleton className="h-6 w-10" />
                <Skeleton className="h-3 w-24" />
              </div>
            ))}
          </div>
        </div>
      ) : stats.isError ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Statistics could not be loaded.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void stats.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
          {STAT_CARDS.map((card) => {
            const Icon = card.icon;
            const value = stats.data[card.key];
            return (
              <Link
                key={card.key}
                href={card.href}
                data-testid={`profile-stat-${card.key}`}
                className="glass-inset group flex flex-col gap-2 rounded-xl p-3.5 transition-colors duration-150 hover:bg-tint focus-ring"
              >
                <span className="flex items-center justify-between gap-2">
                  <Icon aria-hidden className="size-4 text-subtle-foreground" />
                  <span className="numeric text-title-lg font-medium text-foreground">
                    {value}
                  </span>
                </span>
                <span className="text-ui-sm font-medium text-foreground">
                  {card.label}
                </span>
                <span className="text-caption text-subtle-foreground">
                  {card.hint}
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </section>
  );
}

function ActivitySection() {
  const activity = useProfileActivity(PROFILE_ACTIVITY_LIMIT);
  return (
    <section
      aria-labelledby="profile-activity-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Audit trail</p>
          <h2
            id="profile-activity-heading"
            className="mt-1 font-serif text-title-lg font-semibold text-foreground"
          >
            Recent activity
          </h2>
          <p className="mt-1 max-w-2xl text-caption leading-relaxed text-muted-foreground">
            Latest safe metadata events recorded for your workspace. Private
            content is never copied into activity records.
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void activity.refetch()}
          disabled={activity.isFetching}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Refresh
        </Button>
      </div>
      {activity.isPending ? (
        <div role="status" className="mt-5">
          <span className="sr-only">Loading recent activity...</span>
          <div className="grid gap-3">
            {Array.from({ length: 3 }, (_, index) => (
              <div key={index} className="flex items-start gap-3">
                <Skeleton className="mt-0.5 size-4 rounded-full" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-48 max-w-[70%]" />
                  <Skeleton className="h-3 w-64 max-w-[85%]" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : activity.isError ? (
        <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Recent activity could not be loaded.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void activity.refetch()}>
            Retry
          </Button>
        </div>
      ) : activity.data.items.length === 0 ? (
        <p
          className="glass-inset mt-4 rounded-2xl p-4 text-caption text-subtle-foreground"
          data-testid="profile-activity-empty"
        >
          No workspace activity has been recorded yet. Creating a note,
          checklist or collection records a safe activity event here.
        </p>
      ) : (
        <>
          <ol
            className="mt-4 divide-y divide-hairline"
            data-testid="profile-activity-list"
          >
            {activity.data.items.map((event) => {
              const href = activityLink(event);
              const metadata = safeMetadataSummary(event.metadata);
              return (
                <li key={event.id} className="flex items-start gap-3 py-3">
                  <Activity
                    aria-hidden
                    className="mt-0.5 size-4 shrink-0 text-subtle-foreground"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-ui-sm text-foreground">
                      {href ? (
                        <Link
                          href={href}
                          className="underline decoration-hairline underline-offset-2 hover:decoration-current"
                        >
                          {humanizeEvent(event.event)}
                        </Link>
                      ) : (
                        humanizeEvent(event.event)
                      )}
                    </p>
                    <p className="mt-0.5 text-caption text-subtle-foreground">
                      {humanizeToken(event.entityType)} · {formatDate(event.createdAt)}
                      {metadata ? ` · ${metadata}` : ""}
                    </p>
                  </div>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-caption text-subtle-foreground">
            Showing the latest {activity.data.items.length} of {activity.data.total} recorded events.
          </p>
        </>
      )}
    </section>
  );
}

function ProfileContent() {
  const runtime = useApplicationRuntime();
  const profile = useProfile();
  const session = runtime.session;
  useAccountMutationSync(session.workspaceId, session.userId);
  const account = runtime.authState.account;
  const roleLabel =
    account?.platformRole === "admin"
      ? "Platform administrator · workspace owner"
      : "Workspace owner · platform user";

  return (
    <PageScroll data-testid="profile-scroll">
      <div className="relative isolate mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-7 pb-24 sm:px-6 lg:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 bg-[radial-gradient(65%_100%_at_25%_0%,var(--atmosphere-glow),transparent_75%)]"
        />
        <header className="flex flex-col gap-2 border-b border-hairline pb-6">
          <p className="chapter-overline">Profile · Intellectual identity</p>
          <h1 className="font-serif text-[clamp(2.2rem,4vw,2.9rem)] leading-[1.06] font-medium tracking-[-0.03em] text-foreground">
            Researcher identity
          </h1>
          <p className="max-w-3xl text-ui leading-relaxed text-muted-foreground">
            Your profile, persisted research counts, recent workspace activity,
            account details and collections. Everything here is private to your
            account and workspace.
          </p>
        </header>

        {profile.isPending ? (
          <div
            role="status"
            className="surface-card rounded-2xl p-5 sm:p-6"
          >
            <span className="sr-only">Loading profile...</span>
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-4">
                <Skeleton className="size-16 rounded-2xl" />
                <div className="space-y-2.5">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-6 w-44" />
                  <Skeleton className="h-4 w-56 max-w-full" />
                </div>
              </div>
              <Skeleton className="h-11 w-28 rounded-full" />
            </div>
            <Skeleton className="mt-5 h-4 w-full max-w-xl" />
            <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {Array.from({ length: 4 }, (_, index) => (
                <Skeleton key={index} className="h-10 w-full" />
              ))}
            </div>
          </div>
        ) : profile.isError ? (
          <div
            role="alert"
            className="surface-card flex flex-wrap items-center gap-3 rounded-2xl p-5"
          >
            <p className="text-caption text-foreground">
              Profile could not be loaded. {toUserMessage(profile.error)}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => void profile.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <ProfileIdentity
            profile={profile.data}
            accountEmail={profile.data.email}
            accountRole={roleLabel}
            accountStatus={account?.status ?? "active"}
            accountCreatedAt={account?.createdAt ?? profile.data.createdAt}
            workspaceName={session.workspaceName}
          />
        )}

        <StatsSection />
        <ActivitySection />

        <section
          id="collections"
          aria-labelledby="profile-collections-heading"
          className="surface-card scroll-mt-24 rounded-2xl p-5 sm:p-6"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
            <div>
              <p className="label-mono text-subtle-foreground">Typed membership</p>
              <h2
                id="profile-collections-heading"
                className="mt-1 font-serif text-title-lg font-semibold text-foreground"
              >
                Research collections
              </h2>
              <p className="mt-1 max-w-2xl text-caption leading-relaxed text-muted-foreground">
                Create collections, edit details, order typed observation and
                connection members, and archive or restore them without deleting
                member research.
              </p>
            </div>
            <Link
              href="/notes"
              className="inline-flex h-10 items-center gap-1.5 rounded-full px-2 text-caption text-muted-foreground underline decoration-hairline underline-offset-4 hover:text-foreground focus-ring"
            >
              <BookOpen aria-hidden className="size-3.5" />
              Open research notebook
            </Link>
          </div>
          <CollectionsPanel />
        </section>
      </div>
    </PageScroll>
  );
}

export function ProfileScreen() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return (
    <ProfileContent key={`${session.workspaceId}:${session.userId}`} />
  );
}
