/**
 * Graph views of the Playground (dossier §6 + Web constellation redesign).
 *
 * `canvas`, `focus`, `cluster` and `sphere` map directly to persisted layout
 * view keys in the accepted backend contract. `web` is a pure presentation
 * mode layered on the canonical Canvas snapshot: it never requests a new
 * backend view key, never persists layout rows and keeps its own deterministic
 * organic coordinates.
 */
export const graphViews = [
  { value: "canvas", label: "Canvas", description: "Full unified network" },
  { value: "web", label: "Web", description: "Circular constellation of knowledge" },
  { value: "focus", label: "Focus", description: "One-hop neighbourhood" },
  { value: "cluster", label: "Cluster", description: "Thematic groups" },
  { value: "sphere", label: "Sphere", description: "Personal thinking sphere" },
] as const;

export type GraphView = (typeof graphViews)[number]["value"];

/** Canonical persisted/query view keys accepted by the backend contract. */
export type PersistedGraphViewKey = "canvas" | "focus" | "cluster" | "sphere";

export const defaultGraphView: GraphView = "canvas";

export function isGraphView(value: unknown): value is GraphView {
  return graphViews.some((view) => view.value === value);
}

export function getGraphView(view: GraphView) {
  return graphViews.find((item) => item.value === view) ?? graphViews[0];
}

/**
 * Resolves a UI view to the canonical graph key used for repository queries
 * and layout persistence. The Web mode reads the Canvas snapshot and projects
 * its own coordinates, so it must never send `web` to backend endpoints.
 */
export function toPersistedViewKey(view: GraphView): PersistedGraphViewKey {
  return view === "web" ? "canvas" : view;
}
