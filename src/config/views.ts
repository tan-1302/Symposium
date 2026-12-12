/**
 * Graph views of the Playground (dossier §6). Phase 01 renders the view
 * switcher and the empty canvas only; projections arrive in later phases.
 */
export const graphViews = [
  { value: "canvas", label: "Canvas", description: "Full unified network" },
  { value: "focus", label: "Focus", description: "One-hop neighbourhood" },
  { value: "cluster", label: "Cluster", description: "Thematic groups" },
  { value: "sphere", label: "Sphere", description: "Personal thinking sphere" },
] as const;

export type GraphView = (typeof graphViews)[number]["value"];

export const defaultGraphView: GraphView = "canvas";

export function isGraphView(value: unknown): value is GraphView {
  return graphViews.some((view) => view.value === value);
}

export function getGraphView(view: GraphView) {
  return graphViews.find((item) => item.value === view) ?? graphViews[0];
}
