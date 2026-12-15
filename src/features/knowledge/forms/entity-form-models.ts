/**
 * Shared FE-03B form models.
 *
 * Creation and editing both validate with the canonical Zod schemas from
 * `@/domain/graph`; the form never invents a parallel rule set. These helpers
 * are presentation-adjacent but pure, so they are unit-testable without React.
 */
import { normalizeTags } from "@/domain/contracts";
import {
  exactPlainTextFromRichDoc,
  isPlainTextRichDoc,
  plainTextFromRichDoc,
  richDocFromPlainText,
  type RichDoc,
} from "@/domain/content";
import {
  createConnectionInputSchema,
  createObservationInputSchema,
  defaultLinkStyle,
  updateConnectionInputSchema,
  updateObservationInputSchema,
  type Connection,
  type CreateConnectionInput,
  type CreateObservationInput,
  type KnowledgeEntityKind,
  type LinkStyle,
  type Observation,
  type UpdateConnectionInput,
  type UpdateObservationInput,
} from "@/domain/graph";

export interface EntityFormValues {
  readonly title: string;
  readonly safeSummary: string;
  readonly dimension: string;
  readonly tags: readonly string[];
  readonly rawThought: string;
  /**
   * Canonical server document as loaded. Metadata-only edits must send this
   * unchanged through omission, never reconstruct it from `rawThought`.
   */
  readonly rawContext: RichDoc | null;
  /** True only when the textarea can reproduce the canonical doc losslessly. */
  readonly rawEditable: boolean;
  /** True only after the user actually changed the raw textarea or cleared it. */
  readonly rawDirty: boolean;
  readonly memberIds: readonly string[];
  readonly rationale: string;
  readonly style: LinkStyle;
}

export interface FormFieldErrors {
  readonly [field: string]: string;
}

export type FormValidation<T> =
  | { readonly ok: true; readonly input: T }
  | {
      readonly ok: false;
      readonly message: string;
      readonly fieldErrors: FormFieldErrors;
    };

export function defaultFormValues(
  kind: KnowledgeEntityKind,
  seedMemberIds: readonly string[] = [],
): EntityFormValues {
  void kind;
  return {
    title: "",
    safeSummary: "",
    dimension: "",
    tags: [],
    rawThought: "",
    rawContext: null,
    rawEditable: true,
    rawDirty: false,
    memberIds: [...seedMemberIds],
    rationale: "",
    style: defaultLinkStyle,
  };
}

export function valuesFromObservation(entity: Observation): EntityFormValues {
  const rawContext =
    entity.kind === "self-observation" ? entity.rawContext : null;
  const rawEditable = rawContext ? isPlainTextRichDoc(rawContext) : true;

  return {
    ...defaultFormValues(entity.kind),
    title: entity.title,
    safeSummary: entity.safeSummary,
    dimension: entity.dimension ?? "",
    tags: [...entity.tags],
    rawContext,
    rawEditable,
    rawDirty: false,
    rawThought: rawContext
      ? rawEditable
        ? exactPlainTextFromRichDoc(rawContext) ?? ""
        : plainTextFromRichDoc(rawContext)
      : "",
  };
}

export function valuesFromConnection(entity: Connection): EntityFormValues {
  return {
    ...defaultFormValues(entity.kind),
    title: entity.title ?? "",
    safeSummary: entity.safeSummary,
    memberIds: [...entity.memberIds],
    rationale: entity.kind === "self-string" ? entity.rationale : "",
    style: entity.kind === "self-string" ? entity.style : defaultLinkStyle,
  };
}

export function formSignature(values: EntityFormValues): string {
  return JSON.stringify({
    title: values.title,
    safeSummary: values.safeSummary,
    dimension: values.dimension,
    tags: values.tags,
    rawThought: values.rawThought,
    rawContext: values.rawContext,
    rawEditable: values.rawEditable,
    rawDirty: values.rawDirty,
    memberIds: values.memberIds,
    rationale: values.rationale,
    style: values.style,
  });
}

function fieldErrorsFrom(error: {
  issues: readonly { path: readonly PropertyKey[]; message: string }[];
}): FormFieldErrors {
  const fieldErrors: Record<string, string> = {};

  for (const issue of error.issues) {
    const path =
      issue.path.length > 0 ? issue.path.map(String).join(".") : "_root";
    if (!fieldErrors[path]) fieldErrors[path] = issue.message;
  }

  return fieldErrors;
}

function firstMessage(fieldErrors: FormFieldErrors, fallback: string): string {
  const [first] = Object.values(fieldErrors);
  return first ?? fallback;
}

function cleanedDimension(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function cleanedTags(tags: readonly string[]): string[] {
  return normalizeTags(tags);
}

export function validateObservationCreate(
  values: EntityFormValues,
): FormValidation<CreateObservationInput> {
  const input = {
    kind: "observation" as const,
    title: values.title.trim(),
    safeSummary: values.safeSummary,
    dimension: cleanedDimension(values.dimension),
    tags: cleanedTags(values.tags),
  };
  const parsed = createObservationInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(fieldErrors, "Check the observation fields."),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

export function validateSelfObservationCreate(
  values: EntityFormValues,
): FormValidation<CreateObservationInput> {
  if (!values.title.trim() && !values.rawThought.trim()) {
    return {
      ok: false,
      message: "Enter a title or a raw thought.",
      fieldErrors: {
        title: "Enter a title or a raw thought.",
        rawThought: "Enter a title or a raw thought.",
      },
    };
  }

  const input = {
    kind: "self-observation" as const,
    title: values.title.trim() || undefined,
    safeSummary: values.safeSummary,
    dimension: cleanedDimension(values.dimension),
    tags: cleanedTags(values.tags),
    rawContext: values.rawThought.trim()
      ? richDocFromPlainText(values.rawThought)
      : undefined,
  };
  const parsed = createObservationInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(fieldErrors, "Check the personal capture fields."),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

export function validateConnectionCreate(
  values: EntityFormValues,
): FormValidation<CreateConnectionInput> {
  const input = {
    kind: "connection" as const,
    title: values.title.trim(),
    safeSummary: values.safeSummary,
    memberIds: [...values.memberIds],
  };
  const parsed = createConnectionInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(
        fieldErrors,
        "Choose at least two distinct observations and a title.",
      ),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

export function validateSelfStringCreate(
  values: EntityFormValues,
): FormValidation<CreateConnectionInput> {
  const input = {
    kind: "self-string" as const,
    title: values.title.trim() || undefined,
    safeSummary: values.safeSummary,
    rationale: values.rationale,
    style: values.style,
    memberIds: [...values.memberIds],
  };
  const parsed = createConnectionInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(
        fieldErrors,
        "A Self-String needs exactly two distinct nodes and a rationale.",
      ),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

export function validateObservationUpdate(
  entity: Observation,
  expectedVersion: number,
  values: EntityFormValues,
): FormValidation<UpdateObservationInput> {
  if (!values.title.trim()) {
    return {
      ok: false,
      message: "A title is required.",
      fieldErrors: { title: "A title is required." },
    };
  }

  const base = {
    expectedVersion,
    title: values.title.trim(),
    safeSummary: values.safeSummary,
    dimension: cleanedDimension(values.dimension),
    tags: cleanedTags(values.tags),
  };

  if (entity.kind === "self-observation" && values.rawDirty) {
    if (!values.rawEditable) {
      return {
        ok: false,
        message:
          "This personal document uses rich content that the quick-capture editor cannot edit without losing structure. Your content is preserved; metadata edits are safe.",
        fieldErrors: {
          rawThought:
            "Rich personal content is preserved and cannot be replaced here.",
        },
      };
    }

    // Explicit user edit: the textarea is lossless for this document, so the
    // exact text (including line breaks and consecutive spaces) is canonical.
    const parsed = updateObservationInputSchema.safeParse({
      ...base,
      rawContext:
        values.rawThought.length > 0
          ? richDocFromPlainText(values.rawThought)
          : null,
    });
    if (!parsed.success) {
      const fieldErrors = fieldErrorsFrom(parsed.error);
      return {
        ok: false,
        message: firstMessage(fieldErrors, "Check the observation fields."),
        fieldErrors,
      };
    }
    return { ok: true, input: parsed.data };
  }

  // Metadata-only edit: omit rawContext entirely so the repository preserves
  // the original canonical document byte-for-byte.
  const parsed = updateObservationInputSchema.safeParse(base);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(fieldErrors, "Check the observation fields."),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

export function validateConnectionUpdate(
  entity: Connection,
  expectedVersion: number,
  values: EntityFormValues,
): FormValidation<UpdateConnectionInput> {
  if (entity.kind === "connection" && !values.title.trim()) {
    return {
      ok: false,
      message: "A formal Connection requires a title.",
      fieldErrors: { title: "A formal Connection requires a title." },
    };
  }

  const input =
    entity.kind === "self-string"
      ? {
          expectedVersion,
          title: values.title.trim() || null,
          safeSummary: values.safeSummary,
          rationale: values.rationale,
          style: values.style,
          memberIds: [...values.memberIds],
        }
      : {
          expectedVersion,
          title: values.title.trim(),
          safeSummary: values.safeSummary,
          memberIds: [...values.memberIds],
        };

  const parsed = updateConnectionInputSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors = fieldErrorsFrom(parsed.error);
    return {
      ok: false,
      message: firstMessage(
        fieldErrors,
        "Check the relationship fields and members.",
      ),
      fieldErrors,
    };
  }
  return { ok: true, input: parsed.data };
}

