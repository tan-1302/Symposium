export interface ArrangeLayoutOptions {
  /** Horizontal pitch between nodes (node width 320 + breathing gap). */
  readonly columnWidth?: number;
  /** Vertical pitch between rows (node height ~150 + breathing gap). */
  readonly rowHeight?: number;
  /** Target aspect ratio (columns = ceil(sqrt(count * ratio))). */
  readonly ratio?: number;
}

export interface ArrangedPosition {
  readonly x: number;
  readonly y: number;
}

/**
 * Deterministic, centred grid arrangement used by the explicit "Arrange graph
 * layout" action. Pure helper so it can be tested without React Flow.
 */
export function computeArrangedPositions(
  nodeIds: readonly string[],
  options: ArrangeLayoutOptions = {},
): Record<string, ArrangedPosition> {
  const columnWidth = options.columnWidth ?? 480;
  const rowHeight = options.rowHeight ?? 320;
  const ratio = options.ratio ?? 1.35;

  if (nodeIds.length === 0) return {};

  const columns = Math.max(1, Math.ceil(Math.sqrt(nodeIds.length * ratio)));
  const rows = Math.max(1, Math.ceil(nodeIds.length / columns));
  const xOffset = ((columns - 1) * columnWidth) / 2;
  const yOffset = ((rows - 1) * rowHeight) / 2;

  const positions: Record<string, ArrangedPosition> = {};
  nodeIds.forEach((id, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    positions[id] = {
      x: Math.round(column * columnWidth - xOffset),
      y: Math.round(row * rowHeight - yOffset),
    };
  });
  return positions;
}
