"use client";

import * as React from "react";
import {
  FlaskConical,
  KeyRound,
  RefreshCw,
  ServerCog,
  ShieldOff,
  Trash2,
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
import {
  credentialProviders,
  type CredentialProvider,
} from "@/domain/account";
import type { ProviderConfig } from "@/domain/admin";
import { formatAdminDate } from "@/features/admin/admin-format";
import {
  useAdminInvalidate,
  useAdminProviderConfigs,
} from "@/features/admin/queries/admin-queries";

const PROVIDER_COPY: Record<
  CredentialProvider,
  { readonly title: string; readonly subtitle: string }
> = {
  exa: { title: "Exa", subtitle: "Research retrieval provider" },
  groq: { title: "Groq", subtitle: "Generation provider" },
};

export function AdminProvidersPanel() {
  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const configs = useAdminProviderConfigs();
  const invalidate = useAdminInvalidate();
  const inputRefs = React.useRef<
    Partial<Record<CredentialProvider, HTMLInputElement | null>>
  >({});
  const [pending, setPending] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState(false);
  const [testMessage, setTestMessage] = React.useState<string | null>(null);
  const [confirmToggle, setConfirmToggle] = React.useState<ProviderConfig | null>(
    null,
  );
  const [confirmRemove, setConfirmRemove] = React.useState<ProviderConfig | null>(
    null,
  );

  async function runAction(key: string, action: () => Promise<void>) {
    setPending(key);
    setError(null);
    setConflict(false);
    setFeedback(null);
    setTestMessage(null);
    try {
      await action();
    } catch (cause) {
      if (isConflictError(cause)) {
        setConflict(true);
        setError(
          "Provider configuration changed in another session. Reload the latest configuration before retrying.",
        );
      } else {
        setError(toUserMessage(cause));
      }
    } finally {
      setPending(null);
    }
  }

  async function reloadConfigs() {
    setError(null);
    setConflict(false);
    setFeedback("Latest provider configuration loaded.");
    for (const provider of credentialProviders) {
      const input = inputRefs.current[provider];
      if (input) input.value = "";
    }
    await configs.refetch();
  }

  function toggleProvider(config: ProviderConfig) {
    return runAction(`toggle:${config.provider}`, async () => {
      const updated = await runtime.admin.setProviderEnabled({
        provider: config.provider,
        expectedVersion: config.version,
        enabled: !config.enabled,
      });
      setConfirmToggle(null);
      await invalidate();
      setFeedback(
        `${PROVIDER_COPY[config.provider].title} is now ${updated.enabled ? "enabled" : "disabled"} for eligible sponsored access (version ${updated.version}).`,
      );
    });
  }

  function saveCredential(config: ProviderConfig) {
    const input = inputRefs.current[config.provider];
    const value = input?.value ?? "";
    if (value.trim().length < 8) {
      setTestMessage(null);
      setError(
        isApiMode
          ? "Enter at least 8 characters. The value is sent only to the configured credential endpoint and is never cached or logged."
          : "Enter at least 8 characters for the synthetic test credential. Use test values only; never enter a real provider key in this demo.",
      );
      return;
    }
    void runAction(`credential:${config.provider}`, async () => {
      const updated = await runtime.admin.setSponsoredCredential({
        provider: config.provider,
        expectedVersion: config.credentialVersion ?? config.version,
        apiKey: value,
      });
      if (input) input.value = "";
      await invalidate();
      setFeedback(
        isApiMode
          ? `${PROVIDER_COPY[config.provider].title} credential metadata saved (${updated.maskedSuffix ?? "masked"}). The submitted value was discarded from the browser and is never cached, logged or shared with sponsored users.`
          : `${PROVIDER_COPY[config.provider].title} simulated administrator credential metadata saved (${updated.maskedSuffix ?? "masked"}, version ${updated.version}). The submitted value was discarded and is never stored, cached or shared with sponsored users.`,
      );
    });
  }

  function removeCredential(config: ProviderConfig) {
    void runAction(`remove:${config.provider}`, async () => {
      await runtime.admin.removeSponsoredCredential({
        provider: config.provider,
        expectedVersion: config.credentialVersion ?? config.version,
      });
      const input = inputRefs.current[config.provider];
      if (input) input.value = "";
      setConfirmRemove(null);
      await invalidate();
      setFeedback(
        isApiMode
          ? `${PROVIDER_COPY[config.provider].title} administrator credential metadata removed. Sponsored availability is now unavailable until a new credential is configured.`
          : `${PROVIDER_COPY[config.provider].title} simulated administrator credential metadata removed. Sponsored availability is now unavailable until a new credential is configured.`,
      );
    });
  }

  function testCredential(config: ProviderConfig) {
    void runAction(`test:${config.provider}`, async () => {
      const result = await runtime.admin.testSponsoredCredential({
        provider: config.provider,
      });
      await invalidate();
      setTestMessage(
        `${PROVIDER_COPY[config.provider].title}: ${result.message}`,
      );
    });
  }

  return (
    <section aria-labelledby="admin-providers-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Sponsored provider configuration</p>
          <h2
            id="admin-providers-heading"
            className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
          >
            <ServerCog aria-hidden className="size-4" />
            Provider credentials and availability
          </h2>
          <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
            {isApiMode
              ? "Configure administrator-managed Exa and Groq credentials, replace or remove them, and enable or disable availability through server-authorized endpoints. Inputs are write-only and never repopulated; submitted values are cleared after success and never cached or logged."
              : "Configure administrator-managed Exa and Groq credential metadata, replace or remove it, enable or disable availability and run a simulated check. Inputs are write-only and never repopulated; submitted values are discarded and never stored. Sponsored users never receive administrator credentials."}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void reloadConfigs()}
          disabled={configs.isFetching}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Reload
        </Button>
      </div>

      <div
        role="note"
        className="glass-inset rounded-2xl border border-hairline p-3 text-caption text-muted-foreground"
      >
        {isApiMode ? (
          <>
            <strong className="font-medium text-foreground">
              Server-managed validation:
            </strong>{" "}
            credential storage and policy updates are authorized by the backend.
            The accepted backend does not expose an administrator credential
            test endpoint, so the test action is unavailable; enabling a
            provider never makes a live provider request from this screen.
          </>
        ) : (
          <>
            <strong className="font-medium text-foreground">
              Simulated only:
            </strong>{" "}
            no request is made to Exa or Groq. Use synthetic test values such as{" "}
            <code className="rounded bg-tint px-1 py-0.5">
              demo-admin-exa-0001
            </code>{" "}
            or{" "}
            <code className="rounded bg-tint px-1 py-0.5">
              demo-admin-groq-0001
            </code>
            . Real credential encryption, rotation and provider health checks
            require the backend.
          </>
        )}
      </div>

      {feedback ? (
        <p
          role="status"
          data-testid="admin-provider-feedback"
          className="rounded-xl border border-hairline bg-tint px-3 py-2 text-caption text-foreground"
        >
          {feedback}
        </p>
      ) : null}
      {error ? (
        <div
          role="alert"
          data-testid="admin-provider-error"
          className="rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
        >
          <p>{error}</p>
          {conflict ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => void reloadConfigs()}
            >
              <RefreshCw aria-hidden className="size-3.5" />
              Reload latest configuration
            </Button>
          ) : null}
        </div>
      ) : null}
      {testMessage ? (
        <p
          role="status"
          data-testid="admin-provider-test-result"
          className="rounded-xl border border-hairline bg-tint px-3 py-2 text-caption text-foreground"
        >
          {testMessage}
        </p>
      ) : null}

      {configs.isPending ? (
        <p role="status" className="surface-card rounded-2xl p-5 text-caption text-subtle-foreground">
          Loading provider configuration...
        </p>
      ) : configs.isError ? (
        <div role="alert" className="surface-card flex flex-wrap items-center gap-2 rounded-2xl p-5">
          <p className="text-caption text-foreground">
            Provider configuration could not be loaded.{" "}
            {toUserMessage(configs.error)}
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void configs.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {configs.data.map((config) => {
            const copy = PROVIDER_COPY[config.provider];
            const available = config.enabled && config.credentialConfigured;
            const busy = pending !== null && pending.endsWith(config.provider);
            return (
              <article
                key={config.provider}
                data-testid={`admin-provider-card-${config.provider}`}
                className="surface-card flex flex-col gap-4 rounded-2xl p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-ui font-medium text-foreground">
                      {copy.title}
                    </h3>
                    <p className="text-caption text-subtle-foreground">
                      {copy.subtitle}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Badge tone={available ? "solid" : "outline"}>
                      {available ? "Available" : "Unavailable"}
                    </Badge>
                    <Badge tone={config.enabled ? "solid" : "outline"}>
                      {config.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                    <Badge
                      tone={config.credentialConfigured ? "solid" : "outline"}
                    >
                      {config.credentialConfigured
                        ? "Credential configured"
                        : "No credential"}
                    </Badge>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-caption">
                  <div>
                    <dt className="text-subtle-foreground">Masked metadata</dt>
                    <dd
                      className="mt-0.5 text-foreground"
                      data-testid={`admin-provider-masked-${config.provider}`}
                    >
                      {config.maskedSuffix ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">
                      {isApiMode ? "Validation" : "Simulated check"}
                    </dt>
                    <dd className="mt-0.5 text-foreground">
                      {isApiMode
                        ? "Not available by admin API"
                        : config.lastTestStatus === "simulated_pass"
                          ? "Simulated pass"
                          : config.lastTestStatus === "simulated_fail"
                            ? "Simulated failure"
                            : "Not tested"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">Updated</dt>
                    <dd className="mt-0.5 text-foreground">
                      {formatAdminDate(config.updatedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">Version</dt>
                    <dd className="mt-0.5 text-foreground">{config.version}</dd>
                  </div>
                </dl>

                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={config.enabled ? "ghost" : "outline"}
                    data-testid={`admin-provider-toggle-${config.provider}`}
                    disabled={busy}
                    onClick={() => setConfirmToggle(config)}
                  >
                    {config.enabled ? "Disable provider..." : "Enable provider..."}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid={`admin-provider-test-${config.provider}`}
                    disabled={busy || !config.credentialConfigured || isApiMode}
                    title={
                      isApiMode
                        ? "The accepted backend has no administrator credential test endpoint."
                        : undefined
                    }
                    onClick={() => testCredential(config)}
                  >
                    <FlaskConical aria-hidden className="size-3.5" />
                    {busy && pending === `test:${config.provider}`
                      ? "Checking..."
                      : isApiMode
                        ? "Test unavailable"
                        : "Run simulated check"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    data-testid={`admin-provider-credential-remove-${config.provider}`}
                    disabled={busy || !config.credentialConfigured}
                    onClick={() => setConfirmRemove(config)}
                  >
                    <Trash2 aria-hidden className="size-3.5" />
                    Remove credential...
                  </Button>
                </div>

                <form
                  className="glass-inset flex flex-col gap-2 rounded-2xl p-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    saveCredential(config);
                  }}
                >
                  <label className="flex flex-col gap-1.5">
                    <span className="label-mono text-subtle-foreground">
                      <KeyRound aria-hidden className="mr-1 inline size-3.5" />
                      {config.credentialConfigured
                        ? "Replace administrator credential (write-only)"
                        : "Configure administrator credential (write-only)"}
                    </span>
                    <Input
                      ref={(element) => {
                        inputRefs.current[config.provider] = element;
                      }}
                      id={`admin-credential-input-${config.provider}`}
                      data-testid={`admin-provider-credential-input-${config.provider}`}
                      type="password"
                      name={`${isApiMode ? "admin" : "synthetic-admin"}-${config.provider}-credential`}
                      autoComplete="off"
                      spellCheck={false}
                      data-1p-ignore
                      placeholder={
                        isApiMode
                          ? "API key (write-only; never stored in browser)"
                          : "Synthetic test value, never stored"
                      }
                      disabled={busy}
                    />
                    <span className="text-caption text-subtle-foreground">
                      Cleared after successful submission and never repopulated
                      from stored metadata. Not shared with sponsored users.
                    </span>
                  </label>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      data-testid={`admin-provider-credential-save-${config.provider}`}
                      disabled={busy}
                    >
                      {busy && pending === `credential:${config.provider}`
                        ? "Saving..."
                        : config.credentialConfigured
                          ? "Replace credential"
                          : "Configure credential"}
                    </Button>
                  </div>
                </form>
              </article>
            );
          })}
        </div>
      )}

      <Dialog
        open={confirmToggle !== null}
        onOpenChange={(open) => !open && setConfirmToggle(null)}
      >
        <DialogContent>
          <DialogTitle>
            {confirmToggle?.enabled
              ? "Disable sponsored provider availability?"
              : "Enable sponsored provider availability?"}
          </DialogTitle>
          <DialogDescription>
            {confirmToggle?.enabled
              ? `${PROVIDER_COPY[confirmToggle.provider].title} will become unavailable for sponsored and personal generation flows. Existing research and grants are preserved.`
              : confirmToggle
                ? `${PROVIDER_COPY[confirmToggle.provider].title} will become available again only where a granted sponsorship and configured administrator credential both exist.`
                : ""}
          </DialogDescription>
          {error ? (
            <div role="alert" className="mt-3 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground">
              <p>{error}</p>
              {conflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  data-testid="admin-provider-dialog-reload"
                  onClick={() => {
                    setConfirmToggle(null);
                    setConfirmRemove(null);
                    void reloadConfigs();
                  }}
                >
                  Reload latest configuration
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending !== null}
              onClick={() => setConfirmToggle(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="admin-provider-toggle-confirm"
              disabled={pending !== null}
              onClick={() => confirmToggle && toggleProvider(confirmToggle)}
            >
              {pending?.startsWith("toggle:")
                ? "Saving..."
                : confirmToggle?.enabled
                  ? "Confirm disable"
                  : "Confirm enable"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={confirmRemove !== null}
        onOpenChange={(open) => !open && setConfirmRemove(null)}
      >
        <DialogContent>
          <DialogTitle className="flex items-center gap-2">
            <ShieldOff aria-hidden className="size-4" />
            Remove administrator credential metadata?
          </DialogTitle>
          <DialogDescription>
            {confirmRemove
              ? `${PROVIDER_COPY[confirmRemove.provider].title} will be marked without a credential and become unavailable for sponsored access. No secret exists in the mock store to delete.`
              : ""}
          </DialogDescription>
          {error ? (
            <div role="alert" className="mt-3 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground">
              <p>{error}</p>
              {conflict ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  data-testid="admin-provider-dialog-reload"
                  onClick={() => {
                    setConfirmToggle(null);
                    setConfirmRemove(null);
                    void reloadConfigs();
                  }}
                >
                  Reload latest configuration
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={pending !== null}
              onClick={() => setConfirmRemove(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="admin-provider-remove-confirm"
              disabled={pending !== null}
              onClick={() => confirmRemove && removeCredential(confirmRemove)}
            >
              {pending?.startsWith("remove:") ? "Removing..." : "Confirm removal"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
