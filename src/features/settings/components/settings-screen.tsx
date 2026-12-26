"use client";

import * as React from "react";
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  Download,
  LogOut,
  Palette,
  RefreshCw,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  UserRound,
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
import { Skeleton } from "@/components/ui/skeleton";
import { PageScroll } from "@/components/layout/page-scroll";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import {
  isConflictError,
  toUserMessage,
} from "@/domain/contracts";
import {
  userPreferencesSchema,
  type AccountExportPreview,
  type UserPreferences,
} from "@/domain/account";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";
import { PlaygroundBackgroundSelector } from "@/features/playground/components/playground-background-selector";
import { useAuthActions } from "@/features/auth/use-auth-actions";
import {
  broadcastAccountMutation,
  useAccountMutationSync,
} from "@/features/account/account-sync";
import { CredentialsSection } from "@/features/settings/components/credentials-section";
import { UsageSection } from "@/features/settings/components/usage-section";
import {
  credentialsKey,
  exportPreviewKey,
  settingsKey,
  usageSummaryKey,
  useExportPreview,
  useSettings,
} from "@/features/settings/queries/settings-queries";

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

const selectClass =
  "glass-inset h-11 w-full rounded-xl px-3.5 text-ui text-foreground outline-none transition-[border-color] duration-150 focus-ring focus-visible:border-hairline-strong disabled:cursor-not-allowed disabled:opacity-55";

function ToggleRow({
  id,
  label,
  description,
  checked,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-hairline p-3.5 transition-colors duration-150 hover:bg-tint has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-70"
    >
      <span className="min-w-0">
        <span className="block text-ui-sm font-medium text-foreground">
          {label}
        </span>
        <span className="mt-0.5 block text-caption leading-relaxed text-subtle-foreground">
          {description}
        </span>
      </span>
      <input
        id={id}
        type="checkbox"
        role="switch"
        aria-checked={checked}
        className="relative mt-1 h-6 w-11 shrink-0 cursor-pointer appearance-none rounded-full border border-hairline-strong bg-surface-recessed transition-colors duration-200 after:absolute after:top-1/2 after:left-0.5 after:size-4 after:-translate-y-1/2 after:rounded-full after:bg-surface-raised after:shadow-sm after:transition-transform after:duration-200 checked:border-foreground checked:bg-foreground checked:after:translate-x-5 focus-ring disabled:cursor-not-allowed"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

function ExportDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const preview = useExportPreview(open && !isApiMode);
  const [downloaded, setDownloaded] = React.useState<string | null>(null);

  function download(data: AccountExportPreview) {
    const payload = JSON.stringify(
      {
        schemaVersion: data.schemaVersion,
        exportedAt: data.exportedAt,
        counts: data.counts,
        excluded: data.excluded,
        data: data.data,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    try {
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `symposium-export-${data.data && typeof data.data === "object" && "account" in data.data && data.data.account && typeof data.data.account === "object" && "username" in data.data.account ? String((data.data.account as { username?: unknown }).username ?? "account") : "account"}.json`;
      anchor.click();
      setDownloaded("Export JSON downloaded. It excludes locked Stage 2 content, credentials and administrator data.");
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogTitle>Privacy export preview</DialogTitle>
        <DialogDescription>
          {isApiMode
            ? "The accepted backend does not yet provide a server-authorized export endpoint. No client-side export is generated from private data."
            : "Preview of your own workspace data in a versioned JSON export. Locked Stage 2 content for unrevealed revisions, provider credentials, administrator configuration and attachment binaries are excluded."}
        </DialogDescription>
        {isApiMode ? (
          <div
            role="status"
            data-testid="export-unavailable"
            className="mt-4 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
          >
            Account export is unavailable in API mode until a backend export
            endpoint is added with locked Stage 2 exclusion enforced
            server-side.
          </div>
        ) : preview.isPending ? (
          <p role="status" className="mt-4 text-caption text-subtle-foreground">
            Building export preview...
          </p>
        ) : preview.isError ? (
          <div role="alert" className="mt-4 flex flex-wrap items-center gap-2">
            <p className="text-caption text-foreground">
              Export preview could not be built.
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => void preview.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {Object.entries(preview.data.counts).map(([key, value]) => (
                <Badge key={key} tone="outline">
                  {key}: {value}
                </Badge>
              ))}
            </div>
            <div className="glass-inset rounded-xl p-3">
              <p className="label-mono text-subtle-foreground">Excluded</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-caption text-muted-foreground">
                {preview.data.excluded.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
            <pre
              data-testid="export-preview-json"
              className="scrollbar-subtle max-h-72 overflow-auto rounded-xl border border-hairline bg-surface-recessed p-3 text-caption text-foreground"
            >
              {JSON.stringify(
                {
                  schemaVersion: preview.data.schemaVersion,
                  exportedAt: preview.data.exportedAt,
                  counts: preview.data.counts,
                  excluded: preview.data.excluded,
                  data: preview.data.data,
                },
                null,
                2,
              )}
            </pre>
            {downloaded ? (
              <p role="status" className="text-caption text-foreground">
                {downloaded}
              </p>
            ) : null}
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
                Close
              </Button>
              <Button
                type="button"
                size="sm"
                data-testid="export-download-button"
                onClick={() => download(preview.data)}
              >
                <Download aria-hidden className="size-3.5" />
                Download JSON
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DeleteDemoAccountDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const runtime = useApplicationRuntime();
  const { clearActorState, signOut } = useAuthActions();
  const [confirmation, setConfirmation] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  function closeDialog() {
    setConfirmation("");
    setError(null);
    onOpenChange(false);
  }

  async function deleteDemo() {
    if (confirmation.trim() !== "DELETE") return;
    setPending(true);
    setError(null);
    try {
      // Cancel/clear actor queries first, reset while this route is still
      // mounted (avoiding a concurrent login-layout DB transaction racing the
      // destructive delete), then complete sign-out/navigation.
      await clearActorState();
      if (runtime.capabilities.demo) {
        await runtime.capabilities.demo.resetDemoData();
      }
      await signOut();
      closeDialog();
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : closeDialog())}>
      <DialogContent>
        <DialogTitle>Delete demo account data</DialogTitle>
        <DialogDescription>
          Demo-only operation. This signs you out and resets the local
          IndexedDB demo dataset, including any accounts registered in this
          browser. Production account deletion requires verified reauthentication
          and backend deletion with cascade/audit guarantees (FE-12).
        </DialogDescription>
        <label className="mt-4 flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">
            Type DELETE to confirm
          </span>
          <Input
            value={confirmation}
            autoComplete="off"
            data-testid="delete-account-confirmation"
            disabled={pending}
            onChange={(event) => setConfirmation(event.target.value)}
          />
        </label>
        {error ? (
          <p role="alert" className="mt-3 text-caption text-foreground">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={closeDialog} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            data-testid="delete-account-confirm"
            disabled={pending || confirmation.trim() !== "DELETE"}
            onClick={() => void deleteDemo()}
          >
            <Trash2 aria-hidden className="size-3.5" />
            {pending ? "Resetting..." : "Delete demo data"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function PreferencesForm() {
  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const queryClient = useQueryClient();
  const session = runtime.session;
  const settings = useSettings();
  const [draft, setDraft] = React.useState<UserPreferences | null>(null);
  const [draftVersion, setDraftVersion] = React.useState<number | null>(null);
  const [pending, setPending] = React.useState(false);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [fieldErrors, setFieldErrors] = React.useState<Record<string, string[]>>({});
  const [exportOpen, setExportOpen] = React.useState(false);
  const [deleteOpen, setDeleteOpen] = React.useState(false);

  if (settings.isPending || !settings.data) {
    return (
      <section className="surface-card rounded-2xl p-5 sm:p-6">
        {settings.isError ? (
          <div role="alert" className="flex flex-wrap items-center gap-2">
            <p className="text-caption text-foreground">
              Settings could not be loaded. {toUserMessage(settings.error)}
            </p>
            <Button type="button" size="sm" variant="outline" onClick={() => void settings.refetch()}>
              Retry
            </Button>
          </div>
        ) : (
          <div role="status">
            <span className="sr-only">Loading preferences...</span>
            <Skeleton className="h-3 w-28" />
            <Skeleton className="mt-3 h-6 w-64 max-w-[70%]" />
            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-11 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          </div>
        )}
      </section>
    );
  }

  const currentSettings = settings.data;
  const effectiveDraft = draft ?? currentSettings.preferences;
  const dirty = draft !== null;
  const loadedVersion = draftVersion ?? currentSettings.version;
  const externalChange =
    draft !== null &&
    draftVersion !== null &&
    currentSettings.version !== draftVersion;

  function updateDraft(updater: (current: UserPreferences) => UserPreferences) {
    setDraft(updater(effectiveDraft));
    setDraftVersion((version) => version ?? currentSettings.version);
    setFeedback(null);
    setError(null);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setFeedback(null);
    setFieldErrors({});
    setConflict(false);
    const parsed = userPreferencesSchema.safeParse(effectiveDraft);
    if (!parsed.success) {
      const next: Record<string, string[]> = {};
      for (const issue of parsed.error.issues) {
        const path = issue.path.join(".") || "preferences";
        next[path] = [...(next[path] ?? []), issue.message];
      }
      setFieldErrors(next);
      setError("Check the highlighted preferences and save again.");
      return;
    }
    setPending(true);
    try {
      const saved = await runtime.account.updateSettings({
        expectedVersion: loadedVersion,
        preferences: parsed.data,
      });
      queryClient.setQueryData(
        settingsKey(session.workspaceId, session.userId),
        saved,
      );
      queryClient.removeQueries({
        queryKey: exportPreviewKey(session.workspaceId, session.userId),
        exact: false,
      });
      broadcastAccountMutation(session, ["settings", "export"]);
      setDraft(null);
      setDraftVersion(null);
      setFeedback(`Preferences saved (version ${saved.version}).`);
    } catch (cause) {
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "Settings changed in another tab or session. Reload the latest version; your draft is kept until you choose.",
        );
      } else {
        setFieldErrors(fieldErrorsFrom(cause));
        setError(toUserMessage(cause));
      }
    } finally {
      setPending(false);
    }
  }

  async function reloadLatest() {
    setError(null);
    setFeedback(null);
    setConflict(false);
    setFieldErrors({});
    const result = await settings.refetch();
    if (result.data) {
      setDraft(null);
      setDraftVersion(null);
      setFeedback("Latest saved settings loaded.");
    }
  }

  return (
    <>
      <form
        onSubmit={(event) => void save(event)}
        className="surface-card flex flex-col gap-5 rounded-2xl p-5 sm:p-6"
        aria-label="Account preferences"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="label-mono text-subtle-foreground">Persisted preferences</p>
            <h2 className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground">
              <SlidersHorizontal aria-hidden className="size-4" />
              Research, notification and privacy preferences
            </h2>
            <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
              {isApiMode
                ? "Stored per account on the server with optimistic version checks. The accepted backend settings contract persists language, default provider mode and weekly digest; unsupported preferences are disabled until the backend exposes them."
                : "Stored per account in IndexedDB with optimistic version checks. Saving with a stale version surfaces a recoverable conflict."}
            </p>
          </div>
          <Badge tone="outline" data-testid="settings-version">
            Version {loadedVersion}
          </Badge>
        </div>

        {externalChange ? (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-surface px-3.5 py-2.5 text-caption text-foreground"
          >
            <span>
              Settings changed in another tab. Reload the latest version to
              continue safely; your unsaved draft has not been overwritten.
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
            data-testid="settings-save-feedback"
            className="rounded-xl border border-success-border bg-success-surface px-3.5 py-2.5 text-caption text-foreground"
          >
            {feedback}
          </p>
        ) : null}
        {error ? (
          <div
            role="alert"
            className="rounded-xl border border-danger-border bg-danger-surface px-3.5 py-2.5 text-caption text-foreground"
          >
            <p>{error}</p>
            {conflict ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-2"
                data-testid="settings-reload-latest"
                onClick={() => void reloadLatest()}
              >
                <RefreshCw aria-hidden className="size-3.5" />
                Reload latest
              </Button>
            ) : null}
          </div>
        ) : null}

        <fieldset className="glass-inset rounded-2xl p-4">
          <legend className="px-1 text-ui font-medium text-foreground">
            Account preferences
          </legend>
          <label className="mt-2 flex max-w-sm flex-col gap-1.5">
            <span className="label-mono text-subtle-foreground">Language</span>
            <select
              id="settings-language"
              className={selectClass}
              value={effectiveDraft.language}
              disabled={pending}
              onChange={(event) =>
                updateDraft((current) => ({
                  ...current,
                  language: event.target.value as UserPreferences["language"],
                }))
              }
            >
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="es">Español (Spanish)</option>
            </select>
            <span className="text-caption text-subtle-foreground">
              {isApiMode
                ? "Stored as a base locale tag on the server; interface copy remains English in this milestone."
                : "Locale preference is persisted for future localisation; interface copy remains English in this milestone."}
            </span>
          </label>
        </fieldset>

        <fieldset className="glass-inset rounded-2xl p-4">
          <legend className="px-1 text-ui font-medium text-foreground">
            Research and generation preferences
          </legend>
          <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Default provider mode
              </span>
              <select
                id="settings-provider-mode"
                className={selectClass}
                value={effectiveDraft.generation.providerMode}
                disabled={pending}
                onChange={(event) =>
                  updateDraft((current) => ({
                    ...current,
                    generation: {
                      ...current.generation,
                      providerMode: event.target
                        .value as UserPreferences["generation"]["providerMode"],
                    },
                  }))
                }
              >
                <option value="byok">Personal BYOK credential</option>
                <option value="sponsored">Sponsored access (if eligible)</option>
              </select>
              <span className="text-caption text-subtle-foreground">
                Preference only; eligibility is enforced by server provider
                status and sponsorship grants.
              </span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Generation mode
              </span>
              <select
                id="settings-generation-mode"
                className={selectClass}
                value={effectiveDraft.generation.mode}
                disabled={pending || isApiMode}
                onChange={(event) =>
                  updateDraft((current) => ({
                    ...current,
                    generation: {
                      ...current.generation,
                      mode: event.target
                        .value as UserPreferences["generation"]["mode"],
                    },
                  }))
                }
              >
                <option value="standard">Standard</option>
                <option value="thorough">Thorough</option>
              </select>
              <span className="text-caption text-subtle-foreground">
                {isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; disabled in API mode."
                  : "Saved for the future generation pipeline; the FE-06 local simulator does not execute external provider work."}
              </span>
            </label>
          </div>
          <div className="mt-3 grid gap-2">
            <ToggleRow
              id="settings-cache-reuse"
              label="Reuse compatible simulated generation results"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; disabled in API mode."
                  : "Allows deterministic cache lookups for compatible simulated requests."
              }
              checked={effectiveDraft.generation.cacheReuse}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  generation: { ...current.generation, cacheReuse: checked },
                }))
              }
            />
            <ToggleRow
              id="settings-private-context"
              label="Default consent for private context"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; per-request consent remains mandatory."
                  : "Off by default. Per-request explicit consent remains mandatory before private content could be sent to a provider."
              }
              checked={effectiveDraft.generation.privateContextConsent}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  generation: {
                    ...current.generation,
                    privateContextConsent: checked,
                  },
                }))
              }
            />
          </div>
        </fieldset>

        <fieldset className="glass-inset rounded-2xl p-4">
          <legend className="flex items-center gap-2 px-1 text-ui font-medium text-foreground">
            <Bell aria-hidden className="size-4" />
            Notification preferences
          </legend>
          <p className="mt-1 text-caption text-subtle-foreground">
            {isApiMode
              ? "The backend stores notification flags only; delivery channels and delivery status are not implemented yet."
              : "Delivery is not wired in this local demo; notification channels and delivery status remain deferred to production integration."}
          </p>
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <ToggleRow
              id="settings-notify-generation"
              label="Generation finished"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; disabled in API mode."
                  : "Future notification when a job reaches a terminal state."
              }
              checked={effectiveDraft.notifications.generationComplete}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  notifications: {
                    ...current.notifications,
                    generationComplete: checked,
                  },
                }))
              }
            />
            <ToggleRow
              id="settings-notify-weekly"
              label={isApiMode ? "Weekly digest" : "Weekly review"}
              description={
                isApiMode
                  ? "Server-stored weekly digest preference; delivery is not implemented yet."
                  : "Future weekly research summary preference."
              }
              checked={effectiveDraft.notifications.weeklyReview}
              disabled={pending}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  notifications: { ...current.notifications, weeklyReview: checked },
                }))
              }
            />
            <ToggleRow
              id="settings-notify-checklist"
              label="Checklist reminders"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; disabled in API mode."
                  : "Future reminders for due checklist tasks."
              }
              checked={effectiveDraft.notifications.checklistReminders}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  notifications: {
                    ...current.notifications,
                    checklistReminders: checked,
                  },
                }))
              }
            />
          </div>
        </fieldset>

        <fieldset className="glass-inset rounded-2xl p-4">
          <legend className="flex items-center gap-2 px-1 text-ui font-medium text-foreground">
            <ShieldCheck aria-hidden className="size-4" />
            Privacy preferences and data
          </legend>
          <div className="mt-3 grid gap-2">
            <ToggleRow
              id="settings-export-activity"
              label="Include activity events in export"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; export is unavailable in API mode."
                  : "Adds safe activity metadata events to your export preview and JSON download."
              }
              checked={effectiveDraft.privacy.includeActivityInExport}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  privacy: { ...current.privacy, includeActivityInExport: checked },
                }))
              }
            />
            <ToggleRow
              id="settings-export-stage2"
              label="Include revealed Stage 2 content in export"
              description={
                isApiMode
                  ? "Not persisted by the accepted backend settings contract yet; locked Stage 2 content is always protected server-side."
                  : "Only revisions you explicitly revealed are eligible; locked Stage 2 content is always excluded."
              }
              checked={effectiveDraft.privacy.includeRevealedStageTwoInExport}
              disabled={pending || isApiMode}
              onChange={(checked) =>
                updateDraft((current) => ({
                  ...current,
                  privacy: {
                    ...current.privacy,
                    includeRevealedStageTwoInExport: checked,
                  },
                }))
              }
            />
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              data-testid="open-export-preview"
              disabled={isApiMode}
              title={
                isApiMode
                  ? "Server export endpoint is not available yet"
                  : undefined
              }
              onClick={() => setExportOpen(true)}
            >
              <Download aria-hidden className="size-3.5" />
              Preview privacy export
            </Button>
            {!isApiMode ? (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                data-testid="open-delete-account"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 aria-hidden className="size-3.5" />
                Delete demo account data
              </Button>
            ) : null}
          </div>
          {isApiMode ? (
            <p
              role="note"
              data-testid="privacy-api-unavailable"
              className="mt-3 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
            >
              Export preview and account deletion are not available from the
              accepted backend yet. They fail explicitly rather than simulating
              success or deleting client-side data. Production deletion will
              require verified reauthentication, cascades and audit guarantees.
            </p>
          ) : null}
          <p className="mt-3 text-caption text-subtle-foreground">
            {isApiMode
              ? "Research is private by default and every request is authorized server-side. Do not enter secrets into notes or research content."
              : "All research is private by default. Local demo data is stored unencrypted in this browser; do not enter real secrets or sensitive personal data."}
          </p>
        </fieldset>

        {Object.keys(fieldErrors).length > 0 ? (
          <ul role="alert" className="list-disc pl-5 text-caption text-foreground">
            {Object.entries(fieldErrors).map(([field, messages]) => (
              <li key={field}>
                {field}: {messages.join(" ")}
              </li>
            ))}
          </ul>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-caption text-subtle-foreground">
            {dirty ? "Unsaved preference changes." : "No unsaved changes."}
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
              }}
            >
              Discard draft
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={pending || !dirty}
              data-testid="settings-save-button"
            >
              <Save aria-hidden className="size-3.5" />
              {pending ? "Saving..." : "Save preferences"}
            </Button>
          </div>
        </div>
      </form>
      <ExportDialog open={exportOpen} onOpenChange={setExportOpen} />
      <DeleteDemoAccountDialog open={deleteOpen} onOpenChange={setDeleteOpen} />
    </>
  );
}

function AccountSection() {
  const runtime = useApplicationRuntime();
  const { signOut } = useAuthActions();
  const account = runtime.authState.account;
  const session = runtime.session;
  const [pending, setPending] = React.useState(false);
  if (!account) return null;
  return (
    <section
      aria-labelledby="settings-account-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <p className="label-mono text-subtle-foreground">Identity & session</p>
      <h2
        id="settings-account-heading"
        className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
      >
        <UserRound aria-hidden className="size-4" />
        Account
      </h2>
      <div className="mt-4 grid gap-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-end">
        <dl className="grid gap-3 text-ui-sm sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="label-mono text-subtle-foreground">Signed in as</dt>
            <dd className="mt-1 truncate text-foreground" data-testid="settings-account-email">
              {account.email}
            </dd>
          </div>
          <div>
            <dt className="label-mono text-subtle-foreground">Username</dt>
            <dd className="mt-1 truncate text-foreground">@{account.username}</dd>
          </div>
          <div>
            <dt className="label-mono text-subtle-foreground">Workspace</dt>
            <dd className="mt-1 truncate text-foreground">{session.workspaceName}</dd>
          </div>
          <div>
            <dt className="label-mono text-subtle-foreground">Platform role</dt>
            <dd className="mt-1 flex flex-wrap gap-1.5">
              <Badge tone="outline">
                {account.platformRole === "admin"
                  ? "Administrator"
                  : "Regular user"}
              </Badge>
              {account.platformRole === "admin" ? (
                <Link
                  href="/admin"
                  className="text-caption text-muted-foreground underline underline-offset-2 hover:text-foreground"
                >
                  Open administration
                </Link>
              ) : null}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/profile"
            className="inline-flex h-11 items-center rounded-full border border-hairline px-4 text-ui-sm text-foreground transition-colors duration-150 hover:border-hairline-strong hover:bg-tint focus-ring"
          >
            Edit profile
          </Link>
          <Link
            href="/login"
            className="inline-flex h-11 items-center rounded-full border border-hairline px-4 text-ui-sm text-foreground transition-colors duration-150 hover:border-hairline-strong hover:bg-tint focus-ring"
          >
            Switch account
          </Link>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending}
            data-testid="settings-sign-out"
            onClick={async () => {
              setPending(true);
              try {
                await signOut();
              } finally {
                setPending(false);
              }
            }}
          >
            <LogOut aria-hidden className="size-3.5" />
            {pending ? "Signing out..." : "Sign out"}
          </Button>
        </div>
      </div>
      <p className="mt-3 text-caption leading-relaxed text-subtle-foreground">
        Mock authentication only (fake identities, no password verification).
        Session restoration, account switching and protected-route guards are
        active; Supabase identity integration remains FE-12.
      </p>
    </section>
  );
}

function SettingsBody() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const queryClient = useQueryClient();
  useAccountMutationSync(session.workspaceId, session.userId);

  // Cross-tab account mutations invalidate queries; keep local invalidation
  // helpers available for future settings groups.
  React.useEffect(() => {
    return () => {
      queryClient.removeQueries({
        queryKey: credentialsKey(session.workspaceId, session.userId),
        exact: true,
      });
      queryClient.removeQueries({
        queryKey: usageSummaryKey(session.workspaceId, session.userId),
        exact: true,
      });
      queryClient.removeQueries({
        queryKey: exportPreviewKey(session.workspaceId, session.userId),
        exact: false,
      });
    };
  }, [queryClient, session.workspaceId, session.userId]);

  return (
    <PageScroll data-testid="settings-scroll">
      <div className="relative isolate mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-7 pb-24 sm:px-6 lg:py-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-72 bg-[radial-gradient(65%_100%_at_25%_0%,var(--atmosphere-glow),transparent_75%)]"
        />
        <header className="flex flex-col gap-2 border-b border-hairline pb-6">
          <p className="chapter-overline">Settings · Precision control panel</p>
          <h1 className="font-serif text-[clamp(2.2rem,4vw,2.9rem)] leading-[1.06] font-medium tracking-[-0.03em] text-foreground">
            Workspace configuration
          </h1>
          <p className="max-w-3xl text-ui leading-relaxed text-muted-foreground">
            Appearance, account preferences, personal simulated credentials,
            usage, sponsorship and privacy controls. Changes are validated and
            persisted in the local mock repository.
          </p>
        </header>

        <section
          aria-labelledby="appearance-heading"
          className="surface-card rounded-[14px] p-5 sm:p-6"
        >
          <p className="label-mono text-subtle-foreground">Device appearance</p>
          <h2
            id="appearance-heading"
            className="mt-1.5 flex items-center gap-2.5 font-serif text-[1.45rem] font-semibold tracking-[-0.02em] text-foreground"
          >
            <span className="flex size-8 items-center justify-center rounded-[8px] border border-hairline bg-surface text-[var(--accent-ink)]">
              <Palette aria-hidden className="size-4" />
            </span>
            Appearance
          </h2>
          <p className="mt-2 max-w-3xl text-caption leading-relaxed text-muted-foreground">
            Nine designed themes — Obsidian, Pearl, Sand, Ember, Glacier,
            Oxford, Rosé, Abyss and Saffron — apply through the
            application-wide theme system and persist on this device across
            reloads. Each preview card is rendered with the theme&apos;s own
            tokens. Theme preference is device-local; synchronising it to a
            server account preference requires a future backend contract
            update.
          </p>
          <div className="mt-5">
            <ThemeSwitcher variant="cards" />
          </div>
          <p className="mt-4 flex flex-wrap items-center gap-2 text-caption text-subtle-foreground">
            <span className="label-mono rounded-[5px] border border-hairline px-1.5 py-0.5">
              Local preference
            </span>
            Saved as <code className="font-mono text-[11px]">symposium.theme.v1</code> on
            this device.
          </p>
          <div className="mt-6 border-t border-hairline pt-5">
            <h3 className="label-mono text-subtle-foreground">
              Playground background
            </h3>
            <p className="mt-1.5 max-w-3xl text-caption leading-relaxed text-muted-foreground">
              Choose the atmospheric backdrop shared by Canvas, Web, Focus,
              Cluster and Sphere. Both backgrounds follow the active theme and
              respond subtly around the pointer without intercepting graph
              interactions. The same switch is available in the Playground
              overlay.
            </p>
            <div className="mt-3.5">
              <PlaygroundBackgroundSelector variant="settings" />
            </div>
            <p className="mt-3 flex flex-wrap items-center gap-2 text-caption text-subtle-foreground">
              <span className="label-mono rounded-[5px] border border-hairline px-1.5 py-0.5">
                Local preference
              </span>
              Saved as{" "}
              <code className="font-mono text-[11px]">
                symposium.playground.background.v1
              </code>{" "}
              on this device.
            </p>
          </div>
        </section>

        <AccountSection />
        <PreferencesForm />
        <CredentialsSection />
        <UsageSection />
      </div>
    </PageScroll>
  );
}

export function SettingsScreen() {
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  return (
    <SettingsBody
      key={`${session.workspaceId}:${session.userId}`}
    />
  );
}
