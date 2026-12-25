"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, LoaderCircle, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { isSimulatedQuotaExhaustedError } from "@/domain/quota";
import {
  isSymposiumError,
  toUserMessage,
} from "@/domain/contracts";
import {
  getObservationKindLabel,
  getRelationshipKindLabel,
  type GraphNodeDTO,
  type KnowledgeEntityKind,
  type ObservationKind,
  type RelationshipKind,
} from "@/domain/graph";

import {
  defaultFormValues,
  formSignature,
  validateConnectionCreate,
  validateObservationCreate,
  validateSelfObservationCreate,
  validateSelfStringCreate,
  type EntityFormValues,
  type FormFieldErrors,
} from "@/features/knowledge/forms/entity-form-models";
import { findParallelRelationship } from "@/features/knowledge/forms/relationship-duplicates";
import {
  DimensionField,
  Field,
  TagField,
} from "@/features/knowledge/components/form-fields";
import { LinkStyleField } from "@/features/knowledge/components/link-style-field";
import { MemberPicker } from "@/features/knowledge/components/member-picker";
import { useKnowledgeMutations } from "@/features/knowledge/queries/knowledge-queries";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

const KINDS: readonly KnowledgeEntityKind[] = [
  "observation",
  "self-observation",
  "connection",
  "self-string",
];

const KIND_COPY: Record<KnowledgeEntityKind, string> = {
  observation:
    "A formal observation. Save it as a manual draft, or create it and start simulated research from deterministic local fixtures. Generation never blocks the Playground.",
  "self-observation":
    "A private quick capture. Raw thoughts stay separate from the safe graph preview; no AI is involved.",
  connection:
    "A formal relationship between two or more observations. Membership order is preserved; you can save a draft or start simulated relationship research immediately.",
  "self-string":
    "A personal thread between exactly two nodes. Saving is immediate and never calls a provider.",
};

function kindLabel(kind: KnowledgeEntityKind): string {
  return kind === "observation" || kind === "self-observation"
    ? getObservationKindLabel(kind)
    : getRelationshipKindLabel(kind);
}

function failureDetails(error: unknown): {
  message: string;
  fieldErrors: FormFieldErrors;
} {
  if (isSymposiumError(error)) {
    const fieldErrors: Record<string, string> = {};
    for (const [field, messages] of Object.entries(error.fieldErrors ?? {})) {
      if (messages[0]) fieldErrors[field] = messages[0];
    }
    return { message: error.message, fieldErrors };
  }
  return { message: toUserMessage(error), fieldErrors: {} };
}

interface CreateDraftMap {
  observation: EntityFormValues;
  "self-observation": EntityFormValues;
  connection: EntityFormValues;
  "self-string": EntityFormValues;
}

export function CreateEntityPanel({
  initialKind,
  seedMemberIds,
  seedTitle,
  onClose,
  registerDirtyGuard,
}: {
  initialKind: KnowledgeEntityKind;
  seedMemberIds: readonly string[];
  seedTitle?: string;
  onClose: () => void;
  registerDirtyGuard: (guard: (() => boolean) | null) => void;
}) {
  const [kind, setKind] = React.useState<KnowledgeEntityKind>(initialKind);
  const [forms, setForms] = React.useState<CreateDraftMap>(() => {
    const seeded = (target: KnowledgeEntityKind) => {
      const values = defaultFormValues(target);
      if (
        seedTitle &&
        (target === "observation" || target === "self-observation")
      ) {
        return { ...values, title: seedTitle };
      }
      return values;
    };
    return {
      observation: seeded("observation"),
      "self-observation": seeded("self-observation"),
      connection: defaultFormValues("connection", seedMemberIds),
      "self-string": defaultFormValues("self-string", seedMemberIds),
    };
  });
  const [initialSignatures] = React.useState(() =>
    (Object.keys(forms) as KnowledgeEntityKind[]).map((item) =>
      formSignature(forms[item]),
    ),
  );
  const [errors, setErrors] = React.useState<FormFieldErrors>({});
  const [message, setMessage] = React.useState<string | null>(null);
  const [generating, setGenerating] = React.useState(false);
  const attempt = React.useRef<{ signature: string; key: string } | null>(null);
  const generationAttempt = React.useRef<{
    signature: string;
    entityId: string;
    key: string;
  } | null>(null);
  const router = useRouter();
  const runtime = useApplicationRuntime();

  const graph = usePlaygroundGraph("canvas");
  const candidates: readonly GraphNodeDTO[] = graph.data?.snapshot.nodes ?? [];
  const mutations = useKnowledgeMutations();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const requestFocus = useKnowledgeEditorStore((state) => state.requestFocus);

  const values = forms[kind];
  const pending =
    mutations.createObservation.isPending ||
    mutations.createConnection.isPending ||
    generating;

  const dirty = KINDS.some(
    (item, index) => formSignature(forms[item]) !== initialSignatures[index],
  );

  React.useEffect(() => {
    registerDirtyGuard(() => dirty);
    return () => registerDirtyGuard(null);
  }, [dirty, registerDirtyGuard]);

  function update(patch: Partial<EntityFormValues>) {
    setForms((current) => ({
      ...current,
      [kind]: { ...current[kind], ...patch },
    }));
    setErrors({});
    setMessage(null);
  }

  function idempotencyKey(signature: string): string {
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, key: crypto.randomUUID() };
    }
    return attempt.current.key;
  }

  async function requestGenerationForCreated(
    signature: string,
    entityRef: { type: "observation" | "connection"; id: string },
    version: number,
  ): Promise<void> {
    if (
      generationAttempt.current?.signature !== signature ||
      generationAttempt.current.entityId !== entityRef.id
    ) {
      generationAttempt.current = {
        signature,
        entityId: entityRef.id,
        key: crypto.randomUUID(),
      };
    }
    await runtime.knowledge.requestGeneration(
      {
        operation: entityRef.type === "observation" ? "observation" : "connection",
        target: entityRef,
        expectedEntityVersion: version,
      },
      { idempotencyKey: generationAttempt.current.key },
    );
  }

  async function submitInternal(
    event: React.FormEvent | null,
    generate: boolean,
  ): Promise<void> {
    event?.preventDefault();
    setErrors({});
    setMessage(null);

    if (kind === "observation" || kind === "self-observation") {
      const result =
        kind === "observation"
          ? validateObservationCreate(values)
          : validateSelfObservationCreate(values);

      if (!result.ok) {
        setErrors(result.fieldErrors);
        setMessage(result.message);
        return;
      }

      const observationKind: ObservationKind = result.input.kind;
      const signature = JSON.stringify(result.input);
      try {
        const created = await mutations.createObservation.mutateAsync({
          input: result.input,
          idempotencyKey: idempotencyKey(signature),
        });
        setSelection({
          type: "node",
          entityId: created.id,
          entityKind: observationKind,
        });
        requestFocus(created.id);
        if (generate && kind === "observation") {
          setGenerating(true);
          try {
            await requestGenerationForCreated(
              signature,
              { type: "observation", id: created.id },
              created.version,
            );
          } catch (error) {
            // Entity creation and generation are separate idempotent
            // mutations. A simulated quota rejection leaves the newly created
            // entity as a safe draft and opens its workspace instead of
            // duplicating the entity or discarding it.
            if (isSimulatedQuotaExhaustedError(error)) {
              setGenerating(false);
              onClose();
              router.push(`/observations/${created.id}`);
              return;
            }
            throw error;
          } finally {
            setGenerating(false);
          }
          onClose();
          router.push(`/observations/${created.id}`);
          return;
        }
        onClose();
      } catch (error) {
        const failure = failureDetails(error);
        setErrors(failure.fieldErrors);
        setMessage(failure.message);
      }
      return;
    }

    const result =
      kind === "connection"
        ? validateConnectionCreate(values)
        : validateSelfStringCreate(values);

    if (!result.ok) {
      setErrors(result.fieldErrors);
      setMessage(result.message);
      return;
    }

    const relationshipKind: RelationshipKind = result.input.kind;
    const signature = JSON.stringify(result.input);
    try {
      const created = await mutations.createConnection.mutateAsync({
        input: result.input,
        idempotencyKey: idempotencyKey(signature),
      });
      setSelection({
        type: "edge",
        relationshipId: created.id,
        relationshipKind,
      });
      if (generate && kind === "connection") {
        setGenerating(true);
        try {
          await requestGenerationForCreated(
            signature,
            { type: "connection", id: created.id },
            created.version,
          );
        } catch (error) {
          if (isSimulatedQuotaExhaustedError(error)) {
            setGenerating(false);
            onClose();
            router.push(`/connections/${created.id}`);
            return;
          }
          throw error;
        } finally {
          setGenerating(false);
        }
        onClose();
        router.push(`/connections/${created.id}`);
        return;
      }
      onClose();
    } catch (error) {
      const failure = failureDetails(error);
      setErrors(failure.fieldErrors);
      setMessage(failure.message);
    }
  }

  function submit(event: React.FormEvent) {
    void submitInternal(event, false);
  }

  const isRelationship = kind === "connection" || kind === "self-string";
  const titleRequired = kind === "observation" || kind === "connection";
  const parallelRelationship = isRelationship
    ? findParallelRelationship(
        graph.data?.snapshot.relationships ?? [],
        values.memberIds,
      )
    : undefined;

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col">
      <div className="scrollbar-subtle flex-1 overflow-y-auto px-5 pb-4">
        <div
          role="group"
          aria-label="Entity kind"
          className="grid grid-cols-2 gap-2"
        >
          {KINDS.map((item) => (
            <Button
              key={item}
              type="button"
              variant={item === kind ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={item === kind}
              onClick={() => {
                setKind(item);
                setErrors({});
                setMessage(null);
              }}
            >
              {kindLabel(item)}
            </Button>
          ))}
        </div>

        <p className="mt-3 text-ui-sm leading-relaxed text-muted-foreground">
          {KIND_COPY[kind]}
        </p>

        {kind === "observation" || kind === "connection" ? (
          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="label-mono text-subtle-foreground">
              Manual draft or simulated generation
            </span>
            <Badge tone="neutral">Simulated · local fixtures</Badge>
          </div>
        ) : null}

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

        {isRelationship ? (
          <div className="mt-3">
            <Field
              label={kind === "connection" ? "Members" : "Endpoints"}
              htmlFor={`create-${kind}-members`}
              required
            >
              <MemberPicker
                id={`create-${kind}-members`}
                candidates={candidates}
                value={values.memberIds}
                onChange={(memberIds) => update({ memberIds })}
                exact={kind === "self-string" ? 2 : undefined}
                disabled={pending}
                error={errors.memberIds}
              />
            </Field>
          </div>
        ) : null}

        {parallelRelationship ? (
          <p
            role="status"
            className="glass-inset mt-3 rounded-2xl px-3.5 py-3 text-ui-sm leading-relaxed text-muted-foreground"
          >
            A relationship between these same nodes already exists (
            {parallelRelationship.title ?? "untitled"}). Parallel relationships
            are allowed — make sure this one is meaningfully different.
          </p>
        ) : null}

        {kind === "self-observation" ? (
          <>
            <Field
              label="Raw thought (personal context)"
              htmlFor="create-raw-thought"
              hint="Private raw context. Line breaks and consecutive spaces are preserved. It is never shown on the graph or matched by search."
              error={errors.rawThought}
            >
              <Textarea
                id="create-raw-thought"
                value={values.rawThought}
                data-testid="create-raw-thought"
                onChange={(event) =>
                  update({
                    rawThought: event.target.value,
                    rawDirty: event.target.value.length > 0,
                  })
                }
                placeholder="Capture the thought exactly as it arrived…"
                disabled={pending}
                aria-invalid={Boolean(errors.rawThought)}
              />
            </Field>
            <Field
              label="Sensory or experiential context (optional)"
              htmlFor="create-sensory-context"
              hint="What you saw, heard, felt or sensed. Private and stored with the personal document, never on the safe graph preview."
            >
              <Textarea
                id="create-sensory-context"
                value={values.sensoryContext}
                data-testid="create-sensory-context"
                onChange={(event) =>
                  update({ sensoryContext: event.target.value })
                }
                placeholder="e.g. Late amber light through a train window, low hum of the engine…"
                disabled={pending}
              />
            </Field>
          </>
        ) : null}

        <Field
          label={titleRequired ? "Title" : "Title (optional)"}
          htmlFor={`create-${kind}-title`}
          required={titleRequired}
          error={errors.title}
          hint={
            kind === "self-observation"
              ? "If blank, a deterministic title is derived from the first line of the raw thought."
              : undefined
          }
        >
          <Input
            id={`create-${kind}-title`}
            data-testid={`create-${kind}-title`}
            value={values.title}
            onChange={(event) => update({ title: event.target.value })}
            placeholder={
              kind === "self-string"
                ? "Optional personal label"
                : "Short, specific title"
            }
            maxLength={160}
            disabled={pending}
            aria-invalid={Boolean(errors.title)}
            autoComplete="off"
          />
        </Field>

        <Field
          label="Safe summary (optional)"
          htmlFor={`create-${kind}-summary`}
          hint="The only description shown on the canvas, in the inspector and in search results."
          error={errors.safeSummary}
        >
          <Textarea
            id={`create-${kind}-summary`}
            data-testid={`create-${kind}-summary`}
            value={values.safeSummary}
            onChange={(event) => update({ safeSummary: event.target.value })}
            placeholder="A safe, shareable preview"
            disabled={pending}
            aria-invalid={Boolean(errors.safeSummary)}
          />
        </Field>

        {!isRelationship ? (
          <>
            <Field
              label="Dimension (optional)"
              htmlFor={`create-${kind}-dimension`}
              error={errors.dimension}
            >
              <DimensionField
                id={`create-${kind}-dimension`}
                value={values.dimension}
                onChange={(dimension) => update({ dimension })}
                error={errors.dimension}
              />
            </Field>
            <Field
              label="Tags"
              htmlFor={`create-${kind}-tags`}
              error={errors.tags}
            >
              <TagField
                id={`create-${kind}-tags`}
                value={values.tags}
                onChange={(tags) => update({ tags })}
                error={errors.tags}
              />
            </Field>
          </>
        ) : null}

        {kind === "self-string" ? (
          <>
            <Field
              label="Personal rationale"
              htmlFor="create-self-string-rationale"
              required
              hint="Your reason for linking these two nodes. Search and graph previews never expose it."
              error={errors.rationale}
            >
              <Textarea
                id="create-self-string-rationale"
                value={values.rationale}
                onChange={(event) => update({ rationale: event.target.value })}
                placeholder="Why does this connection matter to you?"
                disabled={pending}
                aria-invalid={Boolean(errors.rationale)}
              />
            </Field>
            <Field
              label="Personal styling"
              htmlFor="create-self-string-style"
              hint="Monochromatic only: tone, weight and dash. No raw CSS is stored."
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
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-4">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onClose}
          disabled={pending}
        >
          Cancel
        </Button>
        {kind === "observation" || kind === "connection" ? (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={pending}
            onClick={() => void submitInternal(null, true)}
          >
            {generating ? (
              <LoaderCircle
                className="size-4 animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Sparkles
                className="size-4"
                strokeWidth={1.75}
                aria-hidden="true"
              />
            )}
            {generating ? "Starting generation…" : "Create & generate"}
          </Button>
        ) : null}
        <Button type="submit" size="sm" disabled={pending} data-testid="create-entity-submit">
          {pending && !generating ? "Saving…" : `Create ${kindLabel(kind)}`}
        </Button>
      </div>
    </form>
  );
}

