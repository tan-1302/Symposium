"use client";

import * as React from "react";
import {
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  FlaskConical,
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
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { toUserMessage } from "@/domain/contracts";
import {
  credentialProviders,
  type CredentialProvider,
  type CredentialStatus,
  type CredentialTestResult,
} from "@/domain/account";
import {
  useAccountQueryInvalidation,
  useCredentials,
} from "@/features/settings/queries/settings-queries";

const PROVIDER_LABELS: Record<
  CredentialProvider,
  { readonly title: string; readonly role: string }
> = {
  exa: {
    title: "Exa",
    role: "Research retrieval provider",
  },
  groq: {
    title: "Groq",
    role: "Generation provider",
  },
};

function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function CredentialsSection() {
  const runtime = useApplicationRuntime();
  const isApiMode = runtime.mode === "api";
  const credentials = useCredentials();
  const invalidate = useAccountQueryInvalidation();
  const [pending, setPending] = React.useState<{
    provider: CredentialProvider;
    action: "save" | "remove" | "test";
  } | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [testResult, setTestResult] = React.useState<CredentialTestResult | null>(
    null,
  );
  const [removing, setRemoving] = React.useState<CredentialStatus | null>(null);
  const inputRefs = React.useRef<
    Partial<Record<CredentialProvider, HTMLInputElement | null>>
  >({});

  function statusFor(provider: CredentialProvider): CredentialStatus {
    return (
      credentials.data?.find((item) => item.provider === provider) ?? {
        provider,
        configured: false,
        enabled: false,
        maskedSuffix: null,
        lastTestStatus: "not_tested",
        lastTestedAt: null,
        version: 1,
        updatedAt: null,
      }
    );
  }

  async function saveCredential(provider: CredentialProvider) {
    const input = inputRefs.current[provider];
    const value = input?.value ?? "";
    setError(null);
    setFeedback(null);
    setTestResult(null);
    if (value.trim().length < 8) {
      setError(
        isApiMode
          ? "Enter at least 8 characters. The value is sent only to the configured credential endpoint and is never stored or cached in this browser."
          : "Enter at least 8 characters for the synthetic test credential. Use test values only; real provider keys are not required and must not be entered.",
      );
      return;
    }
    setPending({ provider, action: "save" });
    try {
      const status = await runtime.account.setCredential({
        provider,
        apiKey: value,
      });
      if (input) input.value = "";
      await invalidate("credentials");
      await invalidate("usage");
      setFeedback(
        isApiMode
          ? `${PROVIDER_LABELS[provider].title} credential metadata saved (${status.maskedSuffix ?? "masked"}). The submitted value was discarded from the browser and never cached.`
          : `${PROVIDER_LABELS[provider].title} simulated credential metadata saved (${status.maskedSuffix ?? "masked"}). The submitted value was discarded and never stored or cached.`,
      );
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(null);
    }
  }

  async function testCredential(provider: CredentialProvider) {
    setError(null);
    setFeedback(null);
    setTestResult(null);
    setPending({ provider, action: "test" });
    try {
      const result = await runtime.account.testCredential({ provider });
      setTestResult(result);
      await invalidate("credentials");
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(null);
    }
  }

  async function removeCredential(provider: CredentialProvider) {
    setError(null);
    setFeedback(null);
    setTestResult(null);
    setPending({ provider, action: "remove" });
    try {
      await runtime.account.removeCredential({ provider });
      const input = inputRefs.current[provider];
      if (input) input.value = "";
      await invalidate("credentials");
      await invalidate("usage");
      setRemoving(null);
      setFeedback(
        isApiMode
          ? `${PROVIDER_LABELS[provider].title} credential metadata removed.`
          : `${PROVIDER_LABELS[provider].title} simulated credential metadata removed.`,
      );
    } catch (cause) {
      setError(toUserMessage(cause));
    } finally {
      setPending(null);
    }
  }

  return (
    <section
      aria-labelledby="settings-credentials-heading"
      className="surface-card rounded-2xl p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Personal BYOK</p>
          <h2
            id="settings-credentials-heading"
            className="mt-1 flex items-center gap-2 font-serif text-title-lg font-semibold text-foreground"
          >
            <KeyRound aria-hidden className="size-4" />
            Personal API credentials
          </h2>
          <p className="mt-1 max-w-3xl text-caption text-muted-foreground">
            {isApiMode
              ? "Configure, replace, validate format/decryption or remove Exa and Groq credentials through the server. Inputs are write-only, cleared after success, and never cached in browser storage. Encryption, redaction and secret storage are server-managed."
              : "Configure, replace, test or remove simulated Exa and Groq credential metadata. Inputs are write-only and never repopulated. In this demo the submitted value is discarded immediately: only a synthetic configured/disabled record and masked fixture suffix are stored."}
          </p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => void credentials.refetch()}
          disabled={credentials.isFetching}
        >
          <RefreshCw aria-hidden className="size-3.5" />
          Refresh
        </Button>
      </div>

      <div
        className="glass-inset mt-4 rounded-2xl border border-hairline p-3 text-caption text-muted-foreground"
        role="note"
      >
        {isApiMode ? (
          <>
            <strong className="font-medium text-foreground">
              Format/decryption validation only:
            </strong>{" "}
            the accepted backend does not perform a live Exa or Groq
            connectivity test, and validation results are not persisted. No
            provider request is made when you run validation.
          </>
        ) : (
          <>
            <strong className="font-medium text-foreground">
              Simulated validation:
            </strong>{" "}
            this local demo does not call Exa or Groq. Never enter a real API
            key here; use synthetic test values such as{" "}
            <code className="rounded bg-black/5 px-1 py-0.5">
              demo-exa-test-0001
            </code>{" "}
            or{" "}
            <code className="rounded bg-black/5 px-1 py-0.5">
              demo-groq-test-0001
            </code>
            . Production BYOK encryption is a backend responsibility.
          </>
        )}
      </div>

      {feedback ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
        >
          {feedback}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-xl border border-hairline px-3 py-2 text-caption text-foreground"
        >
          {error}
        </p>
      ) : null}
      {testResult ? (
        <p
          role="status"
          data-testid="credential-test-result"
          className="mt-4 flex flex-wrap items-center gap-2 rounded-xl border border-hairline bg-black/5 px-3 py-2 text-caption text-foreground"
        >
          <ShieldCheck aria-hidden className="size-4" />
          <span>
            {PROVIDER_LABELS[testResult.provider].title}: {testResult.message}
          </span>
        </p>
      ) : null}

      {credentials.isPending ? (
        <div role="status" className="mt-5">
          <span className="sr-only">Loading credential metadata...</span>
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 2 }, (_, index) => (
              <div
                key={index}
                className="glass-inset flex flex-col gap-3 rounded-xl p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-2">
                    <Skeleton className="h-4 w-20" />
                    <Skeleton className="h-3 w-32" />
                  </div>
                  <Skeleton className="h-6 w-24 rounded-full" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <Skeleton className="h-8 w-full" />
                  <Skeleton className="h-8 w-full" />
                </div>
                <Skeleton className="h-11 w-full rounded-xl" />
              </div>
            ))}
          </div>
        </div>
      ) : credentials.isError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Credential metadata could not be loaded.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => void credentials.refetch()}>
            Retry
          </Button>
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {credentialProviders.map((provider) => {
            const status = statusFor(provider);
            const labels = PROVIDER_LABELS[provider];
            const busy = pending?.provider === provider;
            return (
              <article
                key={provider}
                data-testid={`credential-card-${provider}`}
                className="glass-inset flex flex-col gap-3 rounded-2xl p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-ui font-medium text-foreground">
                      {labels.title}
                    </h3>
                    <p className="text-caption text-subtle-foreground">
                      {labels.role}
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Badge tone={status.configured ? "solid" : "outline"}>
                      {status.configured ? "Configured" : "Not configured"}
                    </Badge>
                    <Badge tone={status.enabled ? "solid" : "outline"}>
                      {status.enabled ? "Enabled" : "Disabled"}
                    </Badge>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-2 text-caption">
                  <div>
                    <dt className="text-subtle-foreground">Masked metadata</dt>
                    <dd className="mt-0.5 text-foreground" data-testid={`credential-masked-${provider}`}>
                      {status.maskedSuffix ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">
                      {isApiMode ? "Validation status" : "Last simulated check"}
                    </dt>
                    <dd className="mt-0.5 text-foreground">
                      {isApiMode
                        ? "Format check is not persisted"
                        : status.lastTestStatus === "simulated_pass"
                          ? "Simulated pass"
                          : status.lastTestStatus === "simulated_fail"
                            ? "Simulated failure"
                            : "Not tested"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">Updated</dt>
                    <dd className="mt-0.5 text-foreground">
                      {formatDate(status.updatedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-subtle-foreground">
                      {isApiMode ? "Row version" : "Metadata version"}
                    </dt>
                    <dd className="mt-0.5 text-foreground">
                      {isApiMode ? "Not exposed by endpoint" : status.version}
                    </dd>
                  </div>
                </dl>

                <form
                  className="flex flex-col gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveCredential(provider);
                  }}
                >
                  <label className="flex flex-col gap-1.5">
                    <span className="label-mono text-subtle-foreground">
                      {status.configured
                        ? "Replace credential (write-only)"
                        : "Configure credential (write-only)"}
                    </span>
                    <Input
                      ref={(element) => {
                        inputRefs.current[provider] = element;
                      }}
                      id={`credential-input-${provider}`}
                      type="password"
                      name={`${isApiMode ? "personal" : "synthetic"}-${provider}-credential`}
                      autoComplete="off"
                      spellCheck={false}
                      data-1p-ignore
                      data-testid={`credential-input-${provider}`}
                      placeholder={
                        isApiMode
                          ? "API key (write-only; never stored in browser)"
                          : "Synthetic test value, never stored"
                      }
                      disabled={busy}
                    />
                    <span className="text-caption text-subtle-foreground">
                      The field is cleared after successful submission and is
                      never repopulated from stored metadata.
                    </span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="submit"
                      size="sm"
                      disabled={busy}
                      data-testid={`credential-save-${provider}`}
                    >
                      {pending?.provider === provider && pending.action === "save"
                        ? "Saving..."
                        : status.configured
                          ? "Replace credential"
                          : "Configure credential"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy || !status.configured}
                      data-testid={`credential-test-${provider}`}
                      onClick={() => void testCredential(provider)}
                    >
                      <FlaskConical aria-hidden className="size-3.5" />
                      {pending?.provider === provider && pending.action === "test"
                        ? "Checking..."
                        : isApiMode
                          ? "Validate format / decryption"
                          : "Run simulated check"}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busy || !status.configured}
                      data-testid={`credential-remove-${provider}`}
                      onClick={() => setRemoving(status)}
                    >
                      <Trash2 aria-hidden className="size-3.5" />
                      Remove
                    </Button>
                  </div>
                </form>
              </article>
            );
          })}
        </div>
      )}

      <Dialog open={removing !== null} onOpenChange={(open) => !open && setRemoving(null)}>
        <DialogContent>
          <DialogTitle>
            {isApiMode
              ? "Remove stored credential metadata?"
              : "Remove simulated credential metadata?"}
          </DialogTitle>
          <DialogDescription>
            {removing
              ? isApiMode
                ? `${PROVIDER_LABELS[removing.provider].title} will be marked not configured and disabled for personal use. The stored server credential is revoked by the backend; sponsorship access is managed separately by an administrator.`
                : `${PROVIDER_LABELS[removing.provider].title} will be marked not configured and disabled for personal use. No secret exists in this demo to delete; sponsorship access is managed separately by an administrator.`
              : ""}
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setRemoving(null)}
              disabled={pending !== null}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => removing && void removeCredential(removing.provider)}
              disabled={pending !== null}
            >
              {pending?.action === "remove" ? "Removing..." : "Remove credential"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
