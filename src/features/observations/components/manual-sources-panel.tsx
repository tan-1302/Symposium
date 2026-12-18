"use client";

import * as React from "react";
import { AlertTriangle, ExternalLink, LoaderCircle, Pencil, Plus, RefreshCw, Unlink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import {
  manualSourceInputSchema,
  type ManualSourceDTO,
  type ManualSourceInput,
} from "@/domain/sources";
import { safeExternalUrl } from "@/lib/url";

import { formatIsoDate } from "@/features/observations/workspace-model";
import { useManualSourceMutations } from "@/features/observations/queries/source-queries";

interface SourceFormState {
  title: string;
  url: string;
  authors: string;
  publisher: string;
  publishedAt: string;
  retrievedAt: string;
  sourceType: "manual" | "web";
  snippet: string;
  citationKey: string;
}

function emptyForm(): SourceFormState {
  return {
    title: "",
    url: "",
    authors: "",
    publisher: "",
    publishedAt: "",
    retrievedAt: "",
    sourceType: "manual",
    snippet: "",
    citationKey: "",
  };
}

function dateToIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00.000Z`;
  }
  return new Date(trimmed).toISOString();
}

function formFromItem(item: ManualSourceDTO): SourceFormState {
  return {
    title: item.title,
    url: item.url,
    authors: item.authors.join(", "),
    publisher: item.publisher ?? "",
    publishedAt: item.publishedAt ? item.publishedAt.slice(0, 10) : "",
    retrievedAt: item.retrievedAt ? item.retrievedAt.slice(0, 10) : "",
    sourceType: item.sourceType === "web" ? "web" : "manual",
    snippet: item.snippet ?? "",
    citationKey: item.citationKey ?? "",
  };
}

function inputFromForm(form: SourceFormState): ManualSourceInput {
  const authors = form.authors
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  return {
    title: form.title.trim(),
    url: form.url.trim(),
    authors,
    publisher: form.publisher.trim() || null,
    publishedAt: dateToIso(form.publishedAt),
    retrievedAt: dateToIso(form.retrievedAt),
    sourceType: form.sourceType,
    snippet: form.snippet.trim() || null,
    citationKey: form.citationKey.trim() || null,
  };
}

function errorText(error: unknown): string {
  if (isSymposiumError(error)) {
    const first = Object.values(error.fieldErrors ?? {}).flat().find(Boolean);
    return first ?? error.message;
  }
  return toUserMessage(error);
}

export function ManualSourcesPanel({
  entityRef,
  items,
  isPending,
  error,
  onRetry,
  archived,
}: {
  entityRef: Parameters<typeof useManualSourceMutations>[0];
  items: readonly ManualSourceDTO[];
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  archived: boolean;
}) {
  const mutations = useManualSourceMutations(entityRef);
  const [formOpen, setFormOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ManualSourceDTO | null>(null);
  const [form, setForm] = React.useState<SourceFormState>(emptyForm);
  const [message, setMessage] = React.useState<string | null>(null);
  const [confirmUnlink, setConfirmUnlink] = React.useState<string | null>(null);
  const pending =
    mutations.create.isPending ||
    mutations.update.isPending ||
    mutations.unlink.isPending;

  function openCreate() {
    setEditing(null);
    setForm(emptyForm());
    setMessage(null);
    setFormOpen(true);
  }

  function openEdit(item: ManualSourceDTO) {
    setEditing(item);
    setForm(formFromItem(item));
    setMessage(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditing(null);
    setForm(emptyForm());
    setMessage(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setMessage(null);
    const input = inputFromForm(form);
    const parsed = manualSourceInputSchema.safeParse(input);
    if (!parsed.success) {
      setMessage(parsed.error.issues[0]?.message ?? "Check the source fields.");
      return;
    }
    try {
      if (editing) {
        await mutations.update.mutateAsync({
          linkKey: editing.linkKey,
          input: parsed.data,
        });
      } else {
        await mutations.create.mutateAsync(parsed.data);
      }
      closeForm();
    } catch (caught) {
      setMessage(errorText(caught));
    }
  }

  async function confirmUnlinkItem(item: ManualSourceDTO) {
    if (pending) return;
    setMessage(null);
    try {
      await mutations.unlink.mutateAsync(item.linkKey);
      setConfirmUnlink(null);
    } catch (caught) {
      setMessage(errorText(caught));
    }
  }

  return (
    <div className="mt-9 border-t border-hairline pt-7">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Manual sources</p>
          <h3 className="mt-1.5 font-serif text-title-lg font-semibold tracking-[-0.01em] text-foreground">
            Your source references
          </h3>
          <p className="mt-1.5 max-w-[64ch] text-ui-sm leading-relaxed text-muted-foreground">
            Manual sources are linked to this observation with pre-reveal
            visibility. Generated research revision sources remain immutable.
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={archived || pending || formOpen}
          onClick={openCreate}
        >
          <Plus className="size-4" aria-hidden="true" />
          Add manual source
        </Button>
      </div>

      {formOpen ? (
        <form
          onSubmit={submit}
          className="surface-card mt-4 rounded-2xl px-4 py-4"
          data-testid="manual-source-form"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-ui font-medium text-foreground">
              {editing ? "Edit manual source" : "New manual source"}
            </p>
            <Badge tone="outline">Pre-reveal</Badge>
          </div>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="label-mono text-subtle-foreground">
                Title (required)
              </span>
              <Input
                id="manual-source-title"
                className="mt-1.5"
                value={form.title}
                disabled={pending}
                maxLength={300}
                placeholder="Source title"
                onChange={(event) =>
                  setForm({ ...form, title: event.target.value })
                }
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="label-mono text-subtle-foreground">
                URL (safe http or https)
              </span>
              <Input
                id="manual-source-url"
                className="mt-1.5"
                value={form.url}
                disabled={pending}
                spellCheck={false}
                placeholder="https://example.org/source"
                onChange={(event) =>
                  setForm({ ...form, url: event.target.value })
                }
              />
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Authors (comma separated)
              </span>
              <Input
                id="manual-source-authors"
                className="mt-1.5"
                value={form.authors}
                disabled={pending}
                placeholder="Ada Lovelace, Grace Hopper"
                onChange={(event) =>
                  setForm({ ...form, authors: event.target.value })
                }
              />
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Publisher
              </span>
              <Input
                id="manual-source-publisher"
                className="mt-1.5"
                value={form.publisher}
                disabled={pending}
                onChange={(event) =>
                  setForm({ ...form, publisher: event.target.value })
                }
              />
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Published date
              </span>
              <Input
                id="manual-source-published-at"
                type="date"
                className="mt-1.5"
                value={form.publishedAt}
                disabled={pending}
                onChange={(event) =>
                  setForm({ ...form, publishedAt: event.target.value })
                }
              />
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Retrieved date
              </span>
              <Input
                id="manual-source-retrieved-at"
                type="date"
                className="mt-1.5"
                value={form.retrievedAt}
                disabled={pending}
                onChange={(event) =>
                  setForm({ ...form, retrievedAt: event.target.value })
                }
              />
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Source type
              </span>
              <select
                id="manual-source-type"
                value={form.sourceType}
                disabled={pending}
                onChange={(event) =>
                  setForm({
                    ...form,
                    sourceType: event.target.value as "manual" | "web",
                  })
                }
                className="glass-inset mt-1.5 h-11 w-full rounded-xl px-3 text-ui text-foreground outline-none focus-ring"
              >
                <option value="manual">Manual reference</option>
                <option value="web">Web reference</option>
              </select>
            </label>
            <label className="block">
              <span className="label-mono text-subtle-foreground">
                Citation key
              </span>
              <Input
                id="manual-source-citation-key"
                className="mt-1.5"
                value={form.citationKey}
                disabled={pending}
                maxLength={80}
                placeholder="waves"
                onChange={(event) =>
                  setForm({ ...form, citationKey: event.target.value })
                }
              />
            </label>
            <label className="block sm:col-span-2">
              <span className="label-mono text-subtle-foreground">
                Preview snippet
              </span>
              <Textarea
                id="manual-source-snippet"
                className="mt-1.5"
                value={form.snippet}
                disabled={pending}
                maxLength={2000}
                placeholder="A short preview shown in the workspace"
                onChange={(event) =>
                  setForm({ ...form, snippet: event.target.value })
                }
              />
            </label>
          </div>
          {message ? (
            <p
              role="alert"
              className="glass-inset mt-3 flex items-start gap-2 rounded-xl px-3 py-2.5 text-ui-sm text-foreground"
            >
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0"
                aria-hidden="true"
              />
              {message}
            </p>
          ) : null}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={closeForm}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? (
                <LoaderCircle
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              ) : null}
              {editing ? "Save source" : "Add source"}
            </Button>
          </div>
        </form>
      ) : null}

      {!formOpen && message ? (
        <p
          role="alert"
          className="glass-inset mt-4 flex items-start gap-2 rounded-xl px-3 py-2.5 text-ui-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {message}
        </p>
      ) : null}

      <div className="mt-5">
        {isPending ? (
          <p
            role="status"
            className="flex items-center gap-2 text-ui-sm text-muted-foreground"
          >
            <LoaderCircle
              className="size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            Loading manual sources…
          </p>
        ) : error ? (
          <div
            role="alert"
            className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-3.5 py-3"
          >
            <p className="text-ui-sm text-foreground">
              Manual sources could not be loaded.
            </p>
            <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
              <RefreshCw className="size-4" aria-hidden="true" />
              Retry
            </Button>
          </div>
        ) : items.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-hairline px-4 py-6 text-center text-ui-sm text-muted-foreground">
            No manual sources yet. Add a validated reference to keep it attached
            to this observation.
          </p>
        ) : (
          <ul className="divide-y divide-hairline">
            {items.map((item) => {
              const href = safeExternalUrl(item.url);
              return (
                <li
                  key={item.linkKey}
                  data-manual-source={item.id}
                  className="py-4 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone="outline">
                          {item.sourceType === "web" ? "Web" : "Manual"}
                        </Badge>
                        <Badge tone="neutral">Pre-reveal</Badge>
                        {item.citationKey ? (
                          <span className="numeric text-caption text-subtle-foreground">
                            [{item.citationKey}]
                          </span>
                        ) : null}
                      </div>
                      <h4 className="mt-2 text-ui-lg font-medium text-foreground">
                        {href ? (
                          <a
                            href={href}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="inline-flex items-center gap-1.5 underline decoration-hairline-strong underline-offset-4 hover:decoration-foreground focus-ring rounded-sm"
                          >
                            {item.title}
                            <ExternalLink className="size-4" aria-hidden="true" />
                          </a>
                        ) : (
                          item.title
                        )}
                      </h4>
                      <p className="mt-1 text-ui-sm text-subtle-foreground">
                        {[
                          item.authors.join(", "),
                          item.publisher,
                          item.publishedAt ? formatIsoDate(item.publishedAt) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "No author metadata"}
                      </p>
                      {item.snippet ? (
                        <p className="mt-2 max-w-[68ch] text-ui leading-relaxed text-muted-foreground">
                          {item.snippet}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 flex-wrap gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={archived || pending}
                        aria-label={`Edit source ${item.title}`}
                        onClick={() => openEdit(item)}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                        Edit
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={archived || pending}
                        aria-label={`Unlink source ${item.title}`}
                        onClick={() => setConfirmUnlink(item.linkKey)}
                      >
                        <Unlink className="size-4" aria-hidden="true" />
                        Unlink
                      </Button>
                    </div>
                  </div>
                  {confirmUnlink === item.linkKey ? (
                    <div
                      role="alertdialog"
                      aria-label={`Confirm unlink ${item.title}`}
                      className="glass-inset mt-3 flex flex-wrap items-center gap-2 rounded-xl px-3 py-2.5"
                    >
                      <p className="min-w-0 flex-1 text-ui-sm text-foreground">
                        Unlink this source from this observation? Generated
                        research revisions are not modified.
                      </p>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        disabled={pending}
                        onClick={() => void confirmUnlinkItem(item)}
                      >
                        Confirm unlink
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={pending}
                        onClick={() => setConfirmUnlink(null)}
                      >
                        Cancel
                      </Button>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
