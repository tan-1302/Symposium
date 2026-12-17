import { FLOW_NODE_SIZE } from "@/features/playground/adapters/flow-adapter";

/**
 * HTML relationship labels do not scale with the viewport. For horizontal
 * connections the midpoint sits inside the narrow column gap, so the label is
 * lifted into the vertical gap above the row instead of covering node text.
 */
export const HORIZONTAL_LABEL_OFFSET_Y = -(FLOW_NODE_SIZE.height / 2 + 46);

function isHorizontal(position: string): boolean {
  return position === "left" || position === "right";
}

export function relationshipLabelOffsetY(
  sourcePosition: string,
  targetPosition: string,
): number {
  return isHorizontal(sourcePosition) && isHorizontal(targetPosition)
    ? HORIZONTAL_LABEL_OFFSET_Y
    : 0;
}
