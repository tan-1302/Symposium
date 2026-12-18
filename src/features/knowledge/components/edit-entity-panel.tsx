"use client";

import * as React from "react";
import { AlertTriangle, LoaderCircle, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  exactPlainTextFromRichDoc,
  plainTextFromRichDoc,
  richDocFromPlainText,
} from "@/domain/content";
import { isSymposiumError, toUserMessage } from "@/domain/contracts";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
  getStatusLabel,
  type Connection,
  type GraphNodeDTO,
  type Observation,
} from "@/domain/graph";

import {
  formSignature,
  validateConnectionUpdate,
  validateObservationUpdate,
  valuesFromConnection,
  valuesFromObservation,
  type EntityFormValues,
  type FormFieldErrors,
} from "@/features/knowledge/forms/entity-form-models";
import {
  DimensionField,
  Field,
  TagField,
} from "@/features/knowledge/components/form-fields";
import { LinkStyleField } from "@/features/knowledge/components/link-style-field";
import { MemberPicker } from "@/features/knowledge/components/member-picker";
import { findParallelRelationship } from "@/features/knowledge/forms/relationship-duplicates";
import {
  blocksFromRichDoc,
  createDefaultBlocks,
} from "@/features/research/document-model";
import { ResearchBlockEditor } from "@/features/research/components/research-block-editor";
import {
  useEntityDetail,
  useKnowledgeMutations,
} from "@/features/knowledge/queries/knowledge-queries";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";

function failureDetails(error: unknown): {
  message: string;
  fieldErrors: FormFieldErrors;
  conflict: boolean;
} {
  if (isSymposiumError(error)) {
    const fieldErrors: Record<string, string> = {};
    for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
      if (messages[0]) fieldErrors[field] = messages[0];
    }
    return {
      message: error.message,
      fieldErrors,
      conflict: error.code === "conflict",
    };
  }
  return { message: toUserMessage(error), fieldErrors: {}, conflict: false };
}

export interface EditEntityPanelProps {
  entityRef: EntityRef;
  onClose: () => void;
  registerDirtyGuard: (guard: (() => boolean) | null) => void;
}

export function EditEntityPanel({
  entityRef,
  onClose,
  registerDirtyGuard,
}: EditEntityPanelProps) {
  const detail = useEntityDetail(entityRef);
  const graph = usePlaygroundGraph("canvas");
  const candidates: readonly GraphNodeDTO[] = graph.data?.snapshot.nodes ?? [];
  const mutations = useKnowledgeMutations();
  const runtime = useApplicationRuntime();

  const [draft, setDraft] = React.useState<EntityFormValues | null>(null);
  const [baselineOverride, setBaselineOverride] =
    React.useState<EntityFormValues | null>(null);
  const [versionOverride, setVersionOverride] = React.useState<number | null>(
    null,
  );
  const [errors, setErrors] = React.useState<FormFieldErrors>({});
  const [message, setMessage] = React.useState<string | null>(null);
  const [conflict, setConflict] = React.useState<
    Observation | Connection | null
  >(null);

  const entity = detail.data ?? null;
  const serverValues = React.useMemo<EntityFormValues | null>(() => {
    if (!entity) return null;
    return entityRef.type === "observation"
      ? valuesFromObservation(entity as Observation)
      : valuesFromConnection(entity as Connection);
  }, [entity, entityRef.type]);

  // Derived form state: the server entity is the baseline until a conflict
  // recovery deliberately adopts a newer version while keeping the draft.
  const baselineValues = baselineOverride ?? serverValues;
  const values = draft ?? baselineValues;
  const version = versionOverride ?? entity?.version ?? null;

  const dirty =
    draft !== null &&
    baselineValues !== null &&
    formSignature(draft) !== formSignature(baselineValues);

  React.useEffect(() => {
    registerDirtyGuard(() => dirty);
    return () => registerDirtyGuard(null);
  }, [dirty, registerDirtyGuard]);

  function update(patch: Partial<EntityFormValues>) {
    if (!values) return;
    setDraft({ ...values, ...patch });
    setErrors({});
    setMessage(null);
  }

  function enableStructuredRawEditor() {
    if (!values) return;
    const source =
      values.rawContext ??
      (values.rawThought ? richDocFromPlainText(values.rawThought) : null);
    update({
      rawStructured: true,
      rawBlocks: source ? blocksFromRichDoc(source) : createDefaultBlocks(),
      rawStructuredDirty: false,
      rawDirty: false,
    });
  }

  function reloadLatest(keepEdits: boolean) {
    if (!conflict) return;
    const latest =
      entityRef.type === "observation"
        ? valuesFromObservation(conflict as Observation)
        : valuesFromConnection(conflict as Connection);
    setBaselineOverride(latest);
    setVersionOverride(conflict.version);
    if (!keepEdits) setDraft(latest);
    setMessage(
      keepEdits
        ? "The latest version is now the save target. Your edits were preserved; review them and save again."
        : "Latest version loaded. Your unsaved edits were discarded.",
    );
    setErrors({});
    setConflict(null);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setErrors({});
    setMessage(null);

    if (!values || !entity || version === null) return;

    if (entityRef.type === "observation") {
      const observation = entity as Observation;
      const result = validateObservationUpdate(observation, version, values);
      if (!result.ok) {
        setErrors(result.fieldErrors);
        setMessage(result.message);
        return;
      }
      try {
        await mutations.updateObservation.mutateAsync({
          id: observation.id,
          input: result.input,
        });
        onClose();
      } catch (error) {
        const failure = failureDetails(error);
        setErrors(failure.fieldErrors);
        setMessage(failure.message);
        if (failure.conflict) {
          const latest = await runtime.knowledge.getObservation(observation.id);
          setConflict(latest);
        }
      }
      return;
    }

    const connection = entity as Connection;
    const result = validateConnectionUpdate(connection, version, values);
    if (!result.ok) {
      setErrors(result.fieldErrors);
      setMessage(result.message);
      return;
    }
    try {
      await mutations.updateConnection.mutateAsync({
        id: connection.id,
        input: result.input,
      });
      onClose();
    } catch (error) {
      const failure = failureDetails(error);
      setErrors(failure.fieldErrors);
      setMessage(failure.message);
      if (failure.conflict) {
        const latest = await runtime.knowledge.getConnection(connection.id);
        setConflict(latest);
      }
    }
  }

  const pending =
    mutations.updateObservation.isPending ||
    mutations.updateConnection.isPending;

  if (detail.isPending || (!values && !detail.isError)) {
    return (
      <div className="flex flex-1 items-center justify-center px-5 py-12">
        <p
          role="status"
          className="flex items-center gap-2.5 text-ui-sm text-muted-foreground"
        >
          <LoaderCircle
            className="size-5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          Loading the latest version…
        </p>
      </div>
    );
  }

  if (detail.isError || !values || !entity) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-5 py-12 text-center">
        <AlertTriangle
          className="size-5 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p role="alert" className="text-ui-sm text-foreground">
          {toUserMessage(detail.error)}
        </p>
        <Button variant="secondary" size="sm" onClick={() => void detail.refetch()}>
          Retry
        </Button>
      </div>
    );
  }

  const isObservation = entityRef.type === "observation";
  const kindLabel = isObservation
    ? getObservationKindLabel((entity as Observation).kind)
    : getRelationshipKindLabel((entity as Connection).kind);
  const membershipChanged =
    !isObservation &&
    values.memberIds.join("|") !== (entity as Connection).memberIds.join("|");
  const parallelRelationship = !isObservation
    ? findParallelRelationship(
        graph.data?.snapshot.relationships ?? [],
        values.memberIds,
        entity.id,
      )
    : undefined;
  const originalRawText = values.rawContext
    ? values.rawEditable
      ? exactPlainTextFromRichDoc(values.rawContext) ?? ""
      : plainTextFromRichDoc(values.rawContext)
    : "";

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-subtle flex-1 overflow-y-auto px-5 pb-4">
        <div className="glass-inset rounded-2xl px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="label-mono text-subtle-foreground">
              {kindLabel}
            </span>
            <span className="numeric text-caption text-subtle-foreground">
              v{version}
            </span>
          </div>
          <p
            className="numeric mt-1.5 truncate text-caption text-subtle-foreground"
            title={entity.id}
          >
            {entity.id}
          </p>
          <p className="mt-1.5 text-ui-sm text-muted-foreground">
            {getStatusLabel(entity.status)} · created{" "}
            {entity.createdAt.slice(0, 10)} · updated{" "}
            {entity.updatedAt.slice(0, 10)}
          </p>
        </div>

        {message ? (
          <p
            role="alert"
            className="glass-inset mt-4 flex items-start gap-2.5 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-foreground"
          >
            <AlertTriangle
              className="mt-0.5 size-5 shrink-0"
              strokeWidth={1.75}
              aria-hidden="true"
            />
            {message}
          </p>
        ) : null}

        {conflict ? (
          <div role="alert" className="glass-inset mt-4 rounded-2xl px-3.5 py-3">
            <p className="text-ui-sm text-foreground">
              This entity changed since you opened it. Nothing was overwritten.
            </p>
            <div className="mt-2.5 flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void reloadLatest(true)}
              >
                <RefreshCw
                  className="size-4"
                  strokeWidth={1.75}
                  aria-hidden="true"
                />
                Keep my edits
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void reloadLatest(false)}
              >
                Discard my edits
              </Button>
            </div>
          </div>
        ) : null}

        {membershipChanged ? (
          <p className="glass-inset mt-4 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-muted-foreground">
            Changing membership clears the active research pointer and returns
            this relationship to draft. Historical membership, research and
            revisions are preserved.
          </p>
        ) : null}

        {parallelRelationship ? (
          <p
            role="status"
            className="glass-inset mt-3 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-muted-foreground"
          >
            Another relationship between these nodes already exists (
            {parallelRelationship.title ?? "untitled"}). Parallel relationships
            remain supported.
          </p>
        ) : null}

        {!isObservation ? (
          <div className="mt-3">
            <Field
              label={
                (entity as Connection).kind === "connection"
                  ? "Members"
                  : "Endpoints"
              }
              htmlFor="edit-members"
              required
            >
              <MemberPicker
                id="edit-members"
                candidates={candidates}
                value={values.memberIds}
                onChange={(memberIds) => update({ memberIds })}
                exact={
                  (entity as Connection).kind === "self-string" ? 2 : undefined
                }
                disabled={pending}
                error={errors.memberIds}
              />
            </Field>
          </div>
        ) : null}

        {isObservation &&
        (entity as Observation).kind === "self-observation" ? (
          <Field
            label="Original personal content"
            htmlFor="edit-raw-thought"
            hint={
              values.rawStructured
                ? "Structured personal document. Edit each paragraph independently; untouched blocks, marks, safe links and LaTeX are preserved. Metadata-only changes never rewrite this document."
                : "Private. Line breaks and consecutive spaces are preserved exactly. Use the structured editor to add headings, lists, quotations, tables, code, safe links or mathematics."
            }
            error={errors.rawThought}
          >
            {values.rawStructured ? (
              <div id="edit-raw-thought" data-testid="structured-raw-editor">
                <ResearchBlockEditor
                  blocks={values.rawBlocks}
                  disabled={pending}
                  onChange={(next) =>
                    update({
                      rawBlocks: next,
                      rawStructuredDirty: true,
                    })
                  }
                />
                {values.rawEditable && !values.rawStructuredDirty ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="mt-2"
                    disabled={pending}
                    onClick={() => update({ rawStructured: false })}
                  >
                    Use quick text editor
                  </Button>
                ) : null}
              </div>
            ) : (
              <>
                <Textarea
                  id="edit-raw-thought"
                  value={values.rawThought}
                  onChange={(event) =>
                    update({
                      rawThought: event.target.value,
                      rawDirty: event.target.value !== originalRawText,
                    })
                  }
                  disabled={pending}
                  aria-invalid={Boolean(errors.rawThought)}
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="mt-2"
                  disabled={pending}
                  onClick={enableStructuredRawEditor}
                >
                  Use structured editor
                </Button>
              </>
            )}
          </Field>
        ) : null}

        <Field
          label={
            (isObservation
              ? (entity as Observation).kind === "self-observation"
              : (entity as Connection).kind === "self-string")
              ? "Title (optional)"
              : "Title"
          }
          htmlFor="edit-title"
          required={
            isObservation
              ? (entity as Observation).kind === "observation"
              : (entity as Connection).kind === "connection"
          }
          error={errors.title}
        >
          <Input
            id="edit-title"
            value={values.title}
            onChange={(event) => update({ title: event.target.value })}
            maxLength={160}
            disabled={pending}
            aria-invalid={Boolean(errors.title)}
            autoComplete="off"
          />
        </Field>

        <Field
          label="Safe summary (optional)"
          htmlFor="edit-summary"
          hint="The only description shown on the canvas, in the inspector and in search results."
          error={errors.safeSummary}
        >
          <Textarea
            id="edit-summary"
            value={values.safeSummary}
            onChange={(event) => update({ safeSummary: event.target.value })}
            disabled={pending}
            aria-invalid={Boolean(errors.safeSummary)}
          />
        </Field>

        {isObservation ? (
          <>
            <Field
              label="Dimension (optional)"
              htmlFor="edit-dimension"
              error={errors.dimension}
            >
              <DimensionField
                id="edit-dimension"
                value={values.dimension}
                onChange={(dimension) => update({ dimension })}
                error={errors.dimension}
              />
            </Field>
            <Field label="Tags" htmlFor="edit-tags" error={errors.tags}>
              <TagField
                id="edit-tags"
                value={values.tags}
                onChange={(tags) => update({ tags })}
                error={errors.tags}
              />
            </Field>
          </>
        ) : null}

        {!isObservation &&
        (entity as Connection).kind === "self-string" ? (
          <>
            <Field
              label="Personal rationale"
              htmlFor="edit-rationale"
              required
              hint="Your reason for linking these two nodes. Search never exposes it."
              error={errors.rationale}
            >
              <Textarea
                id="edit-rationale"
                value={values.rationale}
                onChange={(event) => update({ rationale: event.target.value })}
                disabled={pending}
                aria-invalid={Boolean(errors.rationale)}
              />
            </Field>
            <Field
              label="Personal styling"
              htmlFor="edit-style"
              hint="Monochromatic only: tone, weight and dash."
            >
              <LinkStyleField
                style={values.style}
                onChange={(style) => update({ style })}
                disabled={pending}
              />
            </Field>
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-hairline px-5 py-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          disabled={pending}
        >
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

