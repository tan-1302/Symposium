import { afterEach, describe, expect, it } from "vitest";

import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

afterEach(() => {
  useGraphSelectionStore.getState().clearSelection();
});

describe("graph selection store", () => {
  it("starts with no selection", () => {
    expect(useGraphSelectionStore.getState().selection).toBeNull();
  });

  it("stores a node selection", () => {
    useGraphSelectionStore.getState().setSelection({
      type: "node",
      entityId: "obs-light",
      entityKind: "observation",
    });

    expect(useGraphSelectionStore.getState().selection).toEqual({
      type: "node",
      entityId: "obs-light",
      entityKind: "observation",
    });
  });

  it("stores a relationship selection and clears it", () => {
    const store = useGraphSelectionStore.getState();

    store.setSelection({
      type: "edge",
      relationshipId: "CN-01",
      relationshipKind: "connection",
    });
    expect(useGraphSelectionStore.getState().selection?.type).toBe("edge");

    store.clearSelection();
    expect(useGraphSelectionStore.getState().selection).toBeNull();
  });
});
