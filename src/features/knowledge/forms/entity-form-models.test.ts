import { describe, expect, it } from "vitest";

import { richDocFromPlainText } from "@/domain/content";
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
    });
    expect(selfUpdate.ok).toBe(true);
    if (selfUpdate.ok) {
      expect("rawContext" in selfUpdate.input).toBe(true);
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
});
