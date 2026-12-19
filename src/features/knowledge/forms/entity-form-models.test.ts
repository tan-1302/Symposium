import { describe, expect, it } from "vitest";

import {
  exactPlainTextFromRichDoc,
  parseRichDoc,
  richDocFromPlainText,
} from "@/domain/content";
import {
  defaultFormValues,
  formSignature,
  validateConnectionCreate,
  validateConnectionUpdate,
  validateObservationCreate,
  validateObservationUpdate,
  validateSelfObservationCreate,
  validateSelfStringCreate,
  valuesFromConnection,
  valuesFromObservation,
} from "@/features/knowledge/forms/entity-form-models";
import type { Connection, Observation } from "@/domain/graph";

const formal: Observation = {
  id: "10000000-0000-4000-8000-000000000001",
  version: 3,
  kind: "observation",
  origin: "manual",
  title: "Formal",
  safeSummary: "Summary",
  dimension: "physics",
  tags: ["optics"],
  status: "draft",
  activeRevisionId: null,
  createdAt: "2026-12-12T09:00:00.000Z",
  updatedAt: "2026-12-12T09:00:00.000Z",
};

const self: Observation = {
  ...formal,
  id: "10000000-0000-4000-8000-000000000002",
  kind: "self-observation",
  origin: "self_observation",
  title: "Self",
  rawContext: richDocFromPlainText("Raw thought"),
};

const connection: Connection = {
  id: "20000000-0000-4000-8000-000000000001",
  version: 2,
  kind: "connection",
  title: "Connection",
  safeSummary: "",
  memberIds: [formal.id, self.id],
  status: "ready",
  activeRevisionId: null,
  createdAt: "2026-12-12T09:00:00.000Z",
  updatedAt: "2026-12-12T09:00:00.000Z",
};

const selfString: Connection = {
  ...connection,
  id: "20000000-0000-4000-8000-000000000002",
  kind: "self-string",
  title: null,
  rationale: "Personal reason",
  style: { tone: "strong", weight: 2, dash: "dashed" },
};

describe("FE-03B entity form models", () => {
  it("normalizes tags, blank dimensions and trims titles", () => {
    const result = validateObservationCreate({
      ...defaultFormValues("observation"),
      title: "  A title  ",
      dimension: "   ",
      tags: ["  optics ", "optics", "waves"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input).toMatchObject({
      kind: "observation",
      title: "A title",
      dimension: null,
      tags: ["optics", "waves"],
    });
  });

  it("requires a title for a formal observation", () => {
    const invalid = validateObservationCreate(defaultFormValues("observation"));
    expect(invalid.ok).toBe(false);
    if (invalid.ok) return;
    expect(invalid.fieldErrors.title).toBeTruthy();
  });

  it("accepts a raw-only Self-Observation and rejects an empty capture", () => {
    const empty = validateSelfObservationCreate(
      defaultFormValues("self-observation"),
    );
    expect(empty.ok).toBe(false);

    const result = validateSelfObservationCreate({
      ...defaultFormValues("self-observation"),
      rawThought: "A private thought",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.kind).toBe("self-observation");
    expect(result.input.title).toBeUndefined();
    expect("rawContext" in result.input && result.input.rawContext).toBeTruthy();
  });

  it("rejects duplicate members, self-loops and three-endpoint Self-Strings", () => {
    const base = {
      ...defaultFormValues("connection"),
      title: "Relationship",
    };
    const duplicate = validateConnectionCreate({
      ...base,
      memberIds: [formal.id, formal.id],
    });
    expect(duplicate.ok).toBe(false);
    if (!duplicate.ok) expect(duplicate.fieldErrors.memberIds).toBeTruthy();

    expect(
      validateConnectionCreate({ ...base, memberIds: [formal.id] }).ok,
    ).toBe(false);

    expect(
      validateSelfStringCreate({
        ...defaultFormValues("self-string"),
        rationale: "Reason",
        memberIds: [formal.id, self.id, connection.id],
      }).ok,
    ).toBe(false);

    expect(
      validateSelfStringCreate({
        ...defaultFormValues("self-string"),
        rationale: "Reason",
        memberIds: [formal.id, formal.id],
      }).ok,
    ).toBe(false);
  });

  it("builds versioned update inputs for observations and relationships", () => {
    const update = validateObservationUpdate(formal, formal.version, {
      ...valuesFromObservation(formal),
      title: "Edited",
    });
    expect(update.ok).toBe(true);
    if (update.ok) {
      expect(update.input.expectedVersion).toBe(formal.version);
      expect(update.input.title).toBe("Edited");
    }

    const selfUpdate = validateObservationUpdate(self, self.version, {
      ...valuesFromObservation(self),
      rawThought: "",
      rawDirty: true,
    });
    expect(selfUpdate.ok).toBe(true);
    if (selfUpdate.ok) {
      expect("rawContext" in selfUpdate.input).toBe(true);
      expect(selfUpdate.input.rawContext).toBeNull();
    }

    const connectionUpdate = validateConnectionUpdate(
      connection,
      connection.version,
      valuesFromConnection(connection),
    );
    expect(connectionUpdate.ok).toBe(true);
    if (connectionUpdate.ok) {
      expect(connectionUpdate.input.expectedVersion).toBe(connection.version);
    }

    expect(
      validateConnectionUpdate(connection, connection.version, {
        ...valuesFromConnection(connection),
        title: "",
      }).ok,
    ).toBe(false);

    const stringUpdate = validateConnectionUpdate(
      selfString,
      selfString.version,
      { ...valuesFromConnection(selfString), title: "" },
    );
    expect(stringUpdate.ok).toBe(true);
    if (stringUpdate.ok) expect(stringUpdate.input.title).toBeNull();
  });

  it("keeps a draft's signature stable across a failed validation", () => {
    const draft = {
      ...defaultFormValues("observation"),
      title: "",
      safeSummary: "Draft that must survive",
    };
    const before = formSignature(draft);
    expect(validateObservationCreate(draft).ok).toBe(false);
    expect(formSignature(draft)).toBe(before);
  });

  it("detects field changes through the dirty signature", () => {
    const values = defaultFormValues("observation");
    expect(formSignature(values)).not.toBe(
      formSignature({ ...values, title: "Changed" }),
    );
  });

  it("preserves structured Self-Observation content on metadata-only edits", () => {
    const structured = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Line one" }] },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Line   two" }],
          },
          { type: "blockMath", attrs: { latex: "\\frac{d}{dx}x^2=2x" } },
        ],
      },
    });
    const entity: Observation = { ...self, rawContext: structured };
    const values = valuesFromObservation(entity);

    expect(values.rawContext).toEqual(structured);
    expect(values.rawEditable).toBe(false);
    expect(values.rawDirty).toBe(false);

    const result = validateObservationUpdate(entity, self.version, {
      ...values,
      title: "Metadata-only title",
      safeSummary: "Metadata-only summary",
      tags: ["metadata"],
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect("rawContext" in result.input).toBe(false);
    expect(valuesFromObservation(entity).rawContext).toEqual(structured);
  });

  it("omits rawContext for plain metadata-only edits and keeps exact text", () => {
    const text = "Line one\n\nLine   two\n  indented   tail";
    const entity: Observation = {
      ...self,
      rawContext: richDocFromPlainText(text),
    };
    const values = valuesFromObservation(entity);

    expect(values.rawEditable).toBe(true);
    expect(values.rawThought).toBe(text);

    const titleOnly = validateObservationUpdate(entity, self.version, {
      ...values,
      title: "Title only",
    });
    expect(titleOnly.ok).toBe(true);
    if (titleOnly.ok) {
      expect("rawContext" in titleOnly.input).toBe(false);
    }

    const summaryOnly = validateObservationUpdate(entity, self.version, {
      ...values,
      safeSummary: "Summary only",
    });
    expect(summaryOnly.ok).toBe(true);
    if (summaryOnly.ok) {
      expect("rawContext" in summaryOnly.input).toBe(false);
    }

    const tagsOnly = validateObservationUpdate(entity, self.version, {
      ...values,
      tags: ["tag-only"],
      dimension: "physics",
    });
    expect(tagsOnly.ok).toBe(true);
    if (tagsOnly.ok) {
      expect("rawContext" in tagsOnly.input).toBe(false);
    }
  });

  it("sends the exact explicitly edited plain thought", () => {
    const entity: Observation = {
      ...self,
      rawContext: richDocFromPlainText("Original   thought\n\nsecond line"),
    };
    const values = valuesFromObservation(entity);
    const edited = "Edited   thought\n\nsecond   line\n  indented  ";

    const result = validateObservationUpdate(entity, self.version, {
      ...values,
      rawThought: edited,
      rawDirty: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.input.rawContext).toBeTruthy();
    if (result.input.rawContext) {
      expect(exactPlainTextFromRichDoc(result.input.rawContext)).toBe(edited);
    }
  });

  it("refuses a destructive raw edit of an unsupported rich document", () => {
    const structured = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Rich" }] },
          { type: "blockMath", attrs: { latex: "E=mc^2" } },
        ],
      },
    });
    const entity: Observation = { ...self, rawContext: structured };
    const values = valuesFromObservation(entity);

    const result = validateObservationUpdate(entity, self.version, {
      ...values,
      rawThought: "Would lose the equation",
      rawDirty: true,
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.fieldErrors.rawThought).toBeTruthy();
  });

  it("keeps canonical raw content when adopting a newer conflict baseline", () => {
    const structured = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Line one" }] },
          {
            type: "paragraph",
            content: [{ type: "text", text: "Line   two" }],
          },
          { type: "blockMath", attrs: { latex: "\\int_0^1 x\\,dx" } },
        ],
      },
    });
    const draftEntity: Observation = { ...self, rawContext: structured };
    const draftValues = valuesFromObservation(draftEntity);
    const latestEntity: Observation = {
      ...draftEntity,
      version: draftEntity.version + 1,
      safeSummary: "Saved by another tab",
    };
    const latestValues = valuesFromObservation(latestEntity);

    const result = validateObservationUpdate(
      latestEntity,
      latestEntity.version,
      { ...draftValues, safeSummary: "My preserved draft" },
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect("rawContext" in result.input).toBe(false);
    expect(draftValues.rawContext).toEqual(structured);
    expect(latestValues.rawContext).toEqual(structured);
  });
  it("enables structured raw editing while preserving untouched nested paragraphs", () => {
    const structured = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          {
            type: "blockquote",
            content: [
              { type: "paragraph", content: [{ type: "text", text: "Quote one" }] },
              { type: "paragraph", content: [{ type: "text", text: "Quote two" }] },
            ],
          },
          {
            type: "table",
            content: [
              {
                type: "tableRow",
                content: [
                  {
                    type: "tableCell",
                    content: [
                      { type: "paragraph", content: [{ type: "text", text: "Cell one" }] },
                      { type: "paragraph", content: [{ type: "text", text: "Cell two" }] },
                    ],
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    const entity: Observation = { ...self, rawContext: structured };
    const values = valuesFromObservation(entity);
    expect(values.rawStructured).toBe(true);
    expect(values.rawEditable).toBe(false);

    const editedQuote = values.rawBlocks[0]!;
    const editedBlocks = [
      {
        ...editedQuote,
        content: [
          editedQuote.content![0]!,
          {
            type: "paragraph" as const,
            content: [{ type: "text" as const, text: "Quote two edited" }],
          },
        ],
      },
      values.rawBlocks[1]!,
    ];

    const result = validateObservationUpdate(entity, entity.version, {
      ...values,
      rawBlocks: editedBlocks,
      rawStructuredDirty: true,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const serialized = JSON.stringify(result.input.rawContext);
    expect(serialized).toContain("Quote one");
    expect(serialized).toContain("Quote two edited");
    expect(serialized).toContain("Cell one");
    expect(serialized).toContain("Cell two");
    expect(result.input.expectedVersion).toBe(entity.version);
  });

  it("keeps raw content untouched for metadata-only structured edits", () => {
    const structured = parseRichDoc({
      schemaVersion: 1,
      doc: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Keep exactly" }] },
          { type: "blockMath", attrs: { latex: "\\frac{1}{2}" } },
        ],
      },
    });
    const entity: Observation = { ...self, rawContext: structured };
    const values = valuesFromObservation(entity);
    const result = validateObservationUpdate(entity, entity.version, {
      ...values,
      title: "Metadata only",
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect("rawContext" in result.input).toBe(false);
  });
});
