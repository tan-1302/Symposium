"use client";

import * as React from "react";
import { Minus, Plus, Scan } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  getObservationKindLabel,
  type GraphEdge,
  type GraphNode,
  type GraphSelection,
} from "@/domain/graph";
import {
  computeWebLayout,
  placeWebLabels,
  webLabelBounds,
  webNodeRadius,
  webSelectedRadius,
  type WebLabelAnchor,
  type WebLabelPlacement,
  type WebLayout,
  type WebPoint,
} from "@/domain/web-graph-layout";

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 3;
const INITIAL_FIT_PADDING = 88;
const HOVER_LABEL_SIZE = 12.5;
const SELECTED_LABEL_SIZE = 13.5;
const MAX_EDGE_HIT_LINES = 900;
/** Above this many canonical segments, base edges aggregate into two paths. */
const AGGREGATE_EDGE_THRESHOLD = 450;
const PRIORITY_LABEL_LIMIT = 140;
const CONTEXT_LABEL_LIMIT = 56;
const SVG_NS = "http://www.w3.org/2000/svg";

export interface WebGraphSurfaceHandle {
  fit: () => void;
  focusNode: (nodeId: string) => void;
  zoomIn: () => void;
  zoomOut: () => void;
}

interface WebGraphSurfaceProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  selection: GraphSelection | null;
  drawingActive: boolean;
  onSelectNode: (node: GraphNode) => void;
  onSelectEdge: (edge: GraphEdge) => void;
  onClearSelection: () => void;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

interface ViewportState {
  tx: number;
  ty: number;
  zoom: number;
}

interface RelatedSet {
  nodes: string[];
  edges: string[];
}

function titleForNode(node: GraphNode, maxLength = 22): string {
  return node.title.length > maxLength
    ? `${node.title.slice(0, maxLength - 1)}…`
    : node.title;
}

function nodeAriaLabel(node: GraphNode): string {
  const parts = [node.title, getObservationKindLabel(node.entityKind)];
  if (node.dimensionLabel) parts.push(node.dimensionLabel);
  parts.push(
    `${node.relationshipCount} ${node.relationshipCount === 1 ? "relationship" : "relationships"}`,
  );
  return parts.join(", ");
}

const EdgeLayer = React.memo(function EdgeLayer({
  edges,
  positions,
  selectedRelationshipId,
  showHitLines,
  aggregate,
  onSelectEdge,
  registerEdge,
}: {
  edges: readonly GraphEdge[];
  positions: Readonly<Record<string, WebPoint>>;
  selectedRelationshipId: string | null;
  showHitLines: boolean;
  aggregate: boolean;
  onSelectEdge: (edge: GraphEdge) => void;
  registerEdge: (id: string, element: SVGLineElement | null) => void;
}) {
  const aggregatePaths = React.useMemo(() => {
    if (!aggregate) return null;
    const solid: string[] = [];
    const dashed: string[] = [];
    for (const edge of edges) {
      const source = positions[edge.source];
      const target = positions[edge.target];
      if (!source || !target) continue;
      const segment = `M${source.x} ${source.y}L${target.x} ${target.y}`;
      if (edge.relationshipKind === "self-string") dashed.push(segment);
      else solid.push(segment);
    }
    return { solid: solid.join(""), dashed: dashed.join("") };
  }, [aggregate, edges, positions]);

  if (aggregate && aggregatePaths) {
    // Large constellations: every canonical segment is still drawn, batched
    // into two paths (solid / dashed). Focused segments are drawn by the
    // imperative highlight overlay, so the base layer stays O(1) DOM.
    return (
      <g aria-hidden="true">
        <path
          className="web-graph-edge-layer"
          data-kind="connection"
          d={aggregatePaths.solid}
        />
        {aggregatePaths.dashed ? (
          <path
            className="web-graph-edge-layer"
            data-kind="self-string"
            d={aggregatePaths.dashed}
          />
        ) : null}
      </g>
    );
  }

  return (
    <g aria-hidden="true">
      {edges.map((edge) => {
        const source = positions[edge.source];
        const target = positions[edge.target];
        if (!source || !target) return null;
        const selected = edge.relationshipId === selectedRelationshipId;
        return (
          <g key={edge.id}>
            <line
              ref={(element) => registerEdge(edge.id, element)}
              className={`web-graph-edge${selected ? " is-related" : ""}`}
              data-web-edge-id={edge.id}
              data-relationship-id={edge.relationshipId}
              data-web-source={edge.source}
              data-web-target={edge.target}
              data-relationship-kind={edge.relationshipKind}
              x1={source.x}
              y1={source.y}
              x2={target.x}
              y2={target.y}
              strokeWidth={edge.relationshipKind === "self-string" ? 1.15 : 1}
              vectorEffect="non-scaling-stroke"
            />
            {showHitLines ? (
              <line
                className="web-graph-edge-hit"
                x1={source.x}
                y1={source.y}
                x2={target.x}
                y2={target.y}
                vectorEffect="non-scaling-stroke"
                onClick={(event) => {
                  event.stopPropagation();
                  onSelectEdge(edge);
                }}
              />
            ) : null}
          </g>
        );
      })}
    </g>
  );
});

/**
 * Web view: a scientific constellation of knowledge. Small circular nodes are
 * connected by fine lines from the canonical projection segments and arranged
 * by a deterministic radial-web layout that never reads or writes Canvas
 * coordinates. All high-frequency interactions (pan, zoom, hover emphasis)
 * update SVG/DOM attributes directly — no React re-render occurs while moving
 * the pointer or the viewport.
 */
export const WebGraphSurface = React.forwardRef<
  WebGraphSurfaceHandle,
  WebGraphSurfaceProps
>(function WebGraphSurface(
  {
    nodes,
    edges,
    selection,
    drawingActive,
    onSelectNode,
    onSelectEdge,
    onClearSelection,
  },
  forwardedRef,
) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const svgRef = React.useRef<SVGSVGElement>(null);
  const groupRef = React.useRef<SVGGElement>(null);
  const highlightRef = React.useRef<SVGGElement>(null);
  const hoverLabelRef = React.useRef<SVGTextElement>(null);
  const selectedLabelRef = React.useRef<SVGTextElement>(null);
  const zoomLabelRef = React.useRef<HTMLSpanElement>(null);
  const lastZoomRef = React.useRef<{ zoom: number; band: string }>({
    zoom: -1,
    band: "",
  });

  const nodeElementsRef = React.useRef(new Map<string, SVGGElement>());
  const edgeElementsRef = React.useRef(new Map<string, SVGLineElement>());
  const positionsRef = React.useRef<Readonly<Record<string, WebPoint>>>({});
  const labelIdsRef = React.useRef<ReadonlySet<string>>(new Set());
  const adjacencyRef = React.useRef(new Map<string, string[]>());
  const incidentEdgesRef = React.useRef(new Map<string, string[]>());
  const relationshipEdgesRef = React.useRef(
    new Map<string, readonly GraphEdge[]>(),
  );
  const edgesByIdRef = React.useRef(new Map<string, GraphEdge>());
  const nodesByIdRef = React.useRef(new Map<string, GraphNode>());

  const viewportRef = React.useRef<ViewportState>({ tx: 0, ty: 0, zoom: 1 });
  const sizeRef = React.useRef({ width: 0, height: 0 });
  const fittedRef = React.useRef(false);
  const animationRef = React.useRef(0);
  const pointersRef = React.useRef(new Map<number, { x: number; y: number }>());
  const panRef = React.useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originTx: number;
    originTy: number;
    moved: boolean;
  } | null>(null);
  const pinchRef = React.useRef<{
    startDistance: number;
    startZoom: number;
    startTx: number;
    startTy: number;
    anchorX: number;
    anchorY: number;
  } | null>(null);

  const selectionNodeId =
    selection?.type === "node" ? selection.entityId : null;
  const selectedRelationshipId =
    selection?.type === "edge" ? selection.relationshipId : null;

  const layout: WebLayout = React.useMemo(
    () => computeWebLayout(nodes, edges),
    [nodes, edges],
  );
  positionsRef.current = layout.positions;

  const nodeMaps = React.useMemo(() => {
    const byId = new Map<string, GraphNode>();
    const adjacency = new Map<string, string[]>();
    const incidentEdges = new Map<string, string[]>();
    const relationshipEdges = new Map<string, GraphEdge[]>();
    const edgeMap = new Map<string, GraphEdge>();
    for (const node of nodes) {
      byId.set(node.id, node);
      adjacency.set(node.id, []);
      incidentEdges.set(node.id, []);
    }
    for (const edge of edges) {
      edgeMap.set(edge.id, edge);
      if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
      if (edge.source !== edge.target) {
        adjacency.get(edge.source)?.push(edge.target);
        adjacency.get(edge.target)?.push(edge.source);
      }
      incidentEdges.get(edge.source)?.push(edge.id);
      incidentEdges.get(edge.target)?.push(edge.id);
      const related = relationshipEdges.get(edge.relationshipId);
      if (related) related.push(edge);
      else relationshipEdges.set(edge.relationshipId, [edge]);
    }
    return { byId, adjacency, incidentEdges, relationshipEdges, edgeMap };
  }, [nodes, edges]);
  nodesByIdRef.current = nodeMaps.byId;
  adjacencyRef.current = nodeMaps.adjacency;
  incidentEdgesRef.current = nodeMaps.incidentEdges;
  relationshipEdgesRef.current = nodeMaps.relationshipEdges;
  edgesByIdRef.current = nodeMaps.edgeMap;

  // Labels: show every label for small/medium graphs. For large graphs render
  // a bounded set of priority hubs plus the selected neighbourhood; other
  // labels appear contextually on hover or selection in screen space.
  const labelIds = React.useMemo(() => {
    const ids = new Set<string>();
    const count = nodes.length;
    const alwaysAddSelection = () => {
      if (!selectionNodeId) return;
      ids.add(selectionNodeId);
      let added = 0;
      for (const neighbour of nodeMaps.adjacency.get(selectionNodeId) ?? []) {
        if (added >= 14) break;
        ids.add(neighbour);
        added += 1;
      }
    };
    if (count <= 6) {
      for (const node of nodes) ids.add(node.id);
      alwaysAddSelection();
      return ids;
    }
    const ranked = [...nodes].sort((left, right) => {
      const delta = right.relationshipCount - left.relationshipCount;
      return delta !== 0 ? delta : left.id.localeCompare(right.id);
    });
    const priorityLimit =
      count <= 30
        ? Math.min(count, 6)
        : count <= PRIORITY_LABEL_LIMIT
          ? Math.min(count, 14)
          : CONTEXT_LABEL_LIMIT;
    for (const node of ranked.slice(0, priorityLimit)) ids.add(node.id);
    alwaysAddSelection();
    return ids;
  }, [nodes, nodeMaps.adjacency, selectionNodeId]);
  labelIdsRef.current = labelIds;

  const labelRequests = React.useMemo(() => {
    const requests = [];
    for (const node of nodes) {
      if (!labelIds.has(node.id)) continue;
      const point = layout.positions[node.id];
      if (!point) continue;
      const degree = nodeMaps.adjacency.get(node.id)?.length ?? 0;
      const selected = node.id === selectionNodeId;
      requests.push({
        id: node.id,
        x: point.x,
        y: point.y,
        radius: selected ? webSelectedRadius(degree) : webNodeRadius(degree),
        text: titleForNode(node, selected ? 34 : 22),
        priority: 100 + node.relationshipCount,
        selected,
      });
    }
    return requests;
  }, [labelIds, layout.positions, nodeMaps.adjacency, nodes, selectionNodeId]);
  const labelNodes = React.useMemo(
    () =>
      nodes.map((node) => {
        const point = layout.positions[node.id] ?? { x: 0, y: 0 };
        return { id: node.id, x: point.x, y: point.y };
      }),
    [layout.positions, nodes],
  );
  const labelPlacements = React.useMemo(
    () =>
      placeWebLabels(labelRequests, labelNodes, {
        minX: layout.bounds.minX - 28,
        minY: layout.bounds.minY - 28,
        maxX: layout.bounds.maxX + 28,
        maxY: layout.bounds.maxY + 28,
      }),
    [labelNodes, labelRequests, layout.bounds],
  );
  const labelPlacementsRef = React.useRef<
    Readonly<Record<string, WebLabelPlacement>>
  >(labelPlacements);
  labelPlacementsRef.current = labelPlacements;
  const labelRequestsRef = React.useRef(labelRequests);
  labelRequestsRef.current = labelRequests;

  const aggregateEdges = edges.length > AGGREGATE_EDGE_THRESHOLD;
  const aggregateRef = React.useRef(aggregateEdges);
  aggregateRef.current = aggregateEdges;

  // -- Viewport application (direct DOM writes, no React state) -------------

  const applyLabelScale = React.useCallback(() => {
    const inverse = 1 / viewportRef.current.zoom;
    if (hoverLabelRef.current) {
      hoverLabelRef.current.setAttribute(
        "font-size",
        String(HOVER_LABEL_SIZE * inverse),
      );
      hoverLabelRef.current.setAttribute(
        "stroke-width",
        String(3.5 * inverse),
      );
    }
    if (selectedLabelRef.current) {
      selectedLabelRef.current.setAttribute(
        "font-size",
        String(SELECTED_LABEL_SIZE * inverse),
      );
      selectedLabelRef.current.setAttribute(
        "stroke-width",
        String(3.5 * inverse),
      );
    }
  }, []);

  const applyViewport = React.useCallback(() => {
    const viewport = viewportRef.current;
    // CSS transform keeps panning on the compositor for large constellations
    // (an SVG transform attribute repaints every descendant each frame).
    if (groupRef.current) {
      groupRef.current.style.transform = `translate(${viewport.tx}px, ${viewport.ty}px) scale(${viewport.zoom})`;
    }
    // Everything else depends only on zoom: during panning these writes are
    // skipped so no attribute/style invalidation touches the node subtree.
    if (lastZoomRef.current.zoom !== viewport.zoom) {
      lastZoomRef.current.zoom = viewport.zoom;
      const band = viewport.zoom < 0.58 ? "far" : "near";
      const svg = svgRef.current;
      if (svg && lastZoomRef.current.band !== band) {
        lastZoomRef.current.band = band;
        svg.dataset.zoom = band;
      }
      if (zoomLabelRef.current) {
        zoomLabelRef.current.textContent = `${Math.round(viewport.zoom * 100)}%`;
      }
      applyLabelScale();
    }
  }, [applyLabelScale]);

  const stopAnimation = React.useCallback(() => {
    if (animationRef.current) {
      window.cancelAnimationFrame(animationRef.current);
      animationRef.current = 0;
    }
  }, []);

  const animateTo = React.useCallback(
    (target: ViewportState) => {
      stopAnimation();
      const reduced =
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduced) {
        viewportRef.current = target;
        applyViewport();
        return;
      }
      const start = { ...viewportRef.current };
      const startedAt = performance.now();
      const duration = 200;
      const tick = (now: number) => {
        const progress = clamp((now - startedAt) / duration, 0, 1);
        const eased = 1 - (1 - progress) ** 3;
        viewportRef.current = {
          tx: start.tx + (target.tx - start.tx) * eased,
          ty: start.ty + (target.ty - start.ty) * eased,
          zoom: start.zoom + (target.zoom - start.zoom) * eased,
        };
        applyViewport();
        if (progress < 1) {
          animationRef.current = window.requestAnimationFrame(tick);
        } else {
          animationRef.current = 0;
        }
      };
      animationRef.current = window.requestAnimationFrame(tick);
    },
    [applyViewport, stopAnimation],
  );

  const fit = React.useCallback(() => {
    const { width, height } = sizeRef.current;
    if (width <= 0 || height <= 0) return;
    const bounds = layout.bounds;
    const paddedWidth = bounds.width + INITIAL_FIT_PADDING * 2;
    const paddedHeight = bounds.height + INITIAL_FIT_PADDING * 2;
    const zoom = clamp(
      Math.min(width / Math.max(1, paddedWidth), height / Math.max(1, paddedHeight)),
      MIN_ZOOM,
      1.6,
    );
    const centerX = (bounds.minX + bounds.maxX) / 2;
    const centerY = (bounds.minY + bounds.maxY) / 2;
    const target: ViewportState = {
      tx: width / 2 - centerX * zoom,
      ty: height / 2 - centerY * zoom,
      zoom,
    };
    fittedRef.current = true;
    animateTo(target);
  }, [animateTo, layout.bounds]);

  const zoomAround = React.useCallback(
    (factor: number, anchorX?: number, anchorY?: number) => {
      const { width, height } = sizeRef.current;
      const cx = anchorX ?? width / 2;
      const cy = anchorY ?? height / 2;
      const current = viewportRef.current;
      const nextZoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / current.zoom;
      const target: ViewportState = {
        zoom: nextZoom,
        tx: cx - (cx - current.tx) * ratio,
        ty: cy - (cy - current.ty) * ratio,
      };
      animateTo(target);
    },
    [animateTo],
  );

  const focusNode = React.useCallback(
    (nodeId: string) => {
      const point = positionsRef.current[nodeId];
      const { width, height } = sizeRef.current;
      if (!point || width <= 0 || height <= 0) return;
      const current = viewportRef.current;
      const zoom = clamp(Math.max(current.zoom, 1.15), MIN_ZOOM, 1.8);
      animateTo({
        zoom,
        tx: width / 2 - point.x * zoom,
        ty: height / 2 - point.y * zoom,
      });
    },
    [animateTo],
  );

  React.useImperativeHandle(
    forwardedRef,
    () => ({
      fit,
      focusNode,
      zoomIn: () => zoomAround(1.22),
      zoomOut: () => zoomAround(1 / 1.22),
    }),
    [fit, focusNode, zoomAround],
  );

  // Initial fit once the container has a measured size.
  React.useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const measure = () => {
      const rect = container.getBoundingClientRect();
      sizeRef.current = { width: rect.width, height: rect.height };
      if (!fittedRef.current && rect.width > 0 && rect.height > 0) {
        fit();
      }
    };
    measure();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", measure);
      return () => window.removeEventListener("resize", measure);
    }
    const observer = new ResizeObserver(() => {
      const rect = container.getBoundingClientRect();
      sizeRef.current = { width: rect.width, height: rect.height };
      if (!fittedRef.current && rect.width > 0 && rect.height > 0) fit();
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [fit]);

  // Reset coordinates when a completely new graph identity is mounted (for
  // example after switching workspace/session within the same component).
  const firstNodeKeyRef = React.useRef(
    nodes.length > 0 ? `${nodes[0].id}:${nodes.length}` : "",
  );
  React.useEffect(() => {
    const key = nodes.length > 0 ? `${nodes[0].id}:${nodes.length}` : "";
    if (!firstNodeKeyRef.current) firstNodeKeyRef.current = key;
  }, [nodes]);

  // Keep selected-label sizing crisp whenever selection changes.
  React.useEffect(() => {
    applyLabelScale();
  }, [applyLabelScale, selectionNodeId]);

  React.useEffect(() => () => stopAnimation(), [stopAnimation]);

  // -- Wheel zoom (native listener so preventDefault works) -----------------

  React.useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    function onWheel(event: WheelEvent) {
      event.preventDefault();
      stopAnimation();
      const rect = svg!.getBoundingClientRect();
      const anchorX = event.clientX - rect.left;
      const anchorY = event.clientY - rect.top;
      const current = viewportRef.current;
      const factor = Math.exp(-event.deltaY * 0.0016);
      const nextZoom = clamp(current.zoom * factor, MIN_ZOOM, MAX_ZOOM);
      const ratio = nextZoom / current.zoom;
      viewportRef.current = {
        zoom: nextZoom,
        tx: anchorX - (anchorX - current.tx) * ratio,
        ty: anchorY - (anchorY - current.ty) * ratio,
      };
      applyViewport();
    }
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [applyViewport, stopAnimation]);

  // -- Connected-path emphasis ---------------------------------------------

  const relatedRef = React.useRef<RelatedSet>({ nodes: [], edges: [] });
  const hoverNodeRef = React.useRef<string | null>(null);
  const selectionRef = React.useRef<GraphSelection | null>(selection);
  selectionRef.current = selection;

  const applyEmphasis = React.useCallback((focusNodeId: string | null) => {
    const svg = svgRef.current;
    if (!svg) return;
    const previous = relatedRef.current;
    for (const id of previous.nodes) {
      nodeElementsRef.current.get(id)?.classList.remove("is-related");
    }
    for (const id of previous.edges) {
      edgeElementsRef.current.get(id)?.classList.remove("is-related");
    }

    let nextNodes: string[] = [];
    let nextEdges: string[] = [];

    const currentSelection = selectionRef.current;
    if (focusNodeId) {
      nextNodes = [focusNodeId, ...(adjacencyRef.current.get(focusNodeId) ?? [])];
      nextEdges = [...(incidentEdgesRef.current.get(focusNodeId) ?? [])];
    } else if (currentSelection?.type === "node") {
      nextNodes = [
        currentSelection.entityId,
        ...(adjacencyRef.current.get(currentSelection.entityId) ?? []),
      ];
      nextEdges = [
        ...(incidentEdgesRef.current.get(currentSelection.entityId) ?? []),
      ];
    } else if (currentSelection?.type === "edge") {
      const segments =
        relationshipEdgesRef.current.get(currentSelection.relationshipId) ?? [];
      const nodeSet = new Set<string>();
      nextEdges = segments.map((segment) => segment.id);
      for (const edge of segments) {
        nodeSet.add(edge.source);
        nodeSet.add(edge.target);
      }
      nextNodes = [...nodeSet];
    }

    const hasFocus = nextNodes.length > 0 || nextEdges.length > 0;
    svg.classList.toggle("web-graph--focusing", hasFocus);
    const highlightGroup = highlightRef.current;
    if (highlightGroup) highlightGroup.replaceChildren();
    if (!hasFocus) {
      relatedRef.current = { nodes: [], edges: [] };
      return;
    }

    for (const id of nextNodes) {
      nodeElementsRef.current.get(id)?.classList.add("is-related");
    }
    const aggregated = aggregateRef.current;
    for (const id of nextEdges) {
      if (!aggregated) {
        edgeElementsRef.current.get(id)?.classList.add("is-related");
      }
    }
    // Aggregated large graphs (and their bounded hover/selection emphasis)
    // draw only the related canonical segments into an O(degree) overlay.
    if (aggregated && highlightGroup) {
      for (const id of nextEdges) {
        const edge = edgesByIdRef.current.get(id);
        if (!edge) continue;
        const source = positionsRef.current[edge.source];
        const target = positionsRef.current[edge.target];
        if (!source || !target) continue;
        const line = document.createElementNS(SVG_NS, "line");
        line.setAttribute("x1", String(source.x));
        line.setAttribute("y1", String(source.y));
        line.setAttribute("x2", String(target.x));
        line.setAttribute("y2", String(target.y));
        line.setAttribute(
          "stroke-width",
          edge.relationshipKind === "self-string" ? "1.15" : "1",
        );
        line.setAttribute("vector-effect", "non-scaling-stroke");
        line.setAttribute("class", "web-graph-edge web-graph-edge-highlight is-related");
        line.setAttribute("data-web-edge-id", edge.id);
        line.setAttribute("data-relationship-id", edge.relationshipId);
        line.setAttribute("data-web-source", edge.source);
        line.setAttribute("data-web-target", edge.target);
        line.setAttribute("data-relationship-kind", edge.relationshipKind);
        highlightGroup.appendChild(line);
      }
    }
    relatedRef.current = { nodes: nextNodes, edges: nextEdges };
  }, []);

  const hideHoverLabel = React.useCallback(() => {
    hoverLabelRef.current?.setAttribute("opacity", "0");
  }, []);

  // Selection changes re-apply emphasis (hover takes precedence when active).
  React.useEffect(() => {
    applyEmphasis(hoverNodeRef.current);
    if (
      hoverNodeRef.current &&
      selectionNodeId === hoverNodeRef.current
    ) {
      hideHoverLabel();
    }
  }, [applyEmphasis, edges, hideHoverLabel, nodes, selection, selectionNodeId]);

  const showHoverLabel = React.useCallback(
    (node: GraphNode) => {
      const label = hoverLabelRef.current;
      const point = positionsRef.current[node.id];
      const current = selectionRef.current;
      const labelAlreadyShown =
        (current?.type === "node" && current.entityId === node.id) ||
        labelIdsRef.current.has(node.id);
      if (!label || !point || labelAlreadyShown) {
        hideHoverLabel();
        return;
      }
      const radius = webSelectedRadius(
        adjacencyRef.current.get(node.id)?.length ?? 0,
      );
      const text = titleForNode(node, 44);
      const gap = radius + 9;
      const preferredRight = point.x * viewportRef.current.zoom + viewportRef.current.tx <=
        sizeRef.current.width - 180;
      const outward: WebLabelAnchor = preferredRight ? "start" : "end";
      const inward: WebLabelAnchor = outward === "start" ? "end" : "start";
      const candidates: {
        dx: number;
        dy: number;
        anchor: WebLabelAnchor;
      }[] = [
        { dx: outward === "start" ? gap : -gap, dy: 4.5, anchor: outward },
        { dx: inward === "start" ? gap : -gap, dy: 4.5, anchor: inward },
        { dx: 0, dy: -radius - 15, anchor: "middle" },
        { dx: 0, dy: radius + 25, anchor: "middle" },
        {
          dx: outward === "start" ? gap * 0.86 : -gap * 0.86,
          dy: -radius * 0.72 - 8,
          anchor: outward,
        },
        {
          dx: inward === "start" ? gap * 0.86 : -gap * 0.86,
          dy: radius * 0.8 + 14,
          anchor: inward,
        },
      ];
      const viewport = viewportRef.current;
      const { width, height } = sizeRef.current;
      const staticPlacements = Object.values(labelPlacementsRef.current).filter(
        (placement) => placement.id !== node.id,
      );
      const fitsViewport = (
        bounds: { left: number; right: number; top: number; bottom: number },
      ) => {
        const left = bounds.left * viewport.zoom + viewport.tx;
        const right = bounds.right * viewport.zoom + viewport.tx;
        const top = bounds.top * viewport.zoom + viewport.ty;
        const bottom = bounds.bottom * viewport.zoom + viewport.ty;
        return left >= 10 && right <= width - 10 && top >= 10 && bottom <= height - 10;
      };
      const overlapsStatic = (bounds: {
        left: number;
        right: number;
        top: number;
        bottom: number;
      }) => {
        for (const placement of staticPlacements) {
          const request = labelRequestsRef.current.find(
            (item) => item.id === placement.id,
          );
          if (!request) continue;
          const other = webLabelBounds(
            placement.x,
            placement.y,
            placement.textAnchor,
            request.text,
          );
          if (
            bounds.left < other.right + 6 &&
            bounds.right > other.left - 6 &&
            bounds.top < other.bottom + 5 &&
            bounds.bottom > other.top - 5
          ) {
            return true;
          }
        }
        return false;
      };
      let chosen = candidates[0];
      for (const candidate of candidates) {
        const x = point.x + candidate.dx;
        const y = point.y + candidate.dy;
        const bounds = webLabelBounds(x, y, candidate.anchor, text);
        if (fitsViewport(bounds) && !overlapsStatic(bounds)) {
          chosen = candidate;
          break;
        }
      }
      label.textContent = text;
      label.setAttribute("x", String(point.x + chosen.dx));
      label.setAttribute("y", String(point.y + chosen.dy));
      label.setAttribute("text-anchor", chosen.anchor);
      label.setAttribute("opacity", "1");
      applyLabelScale();
    },
    [applyLabelScale, hideHoverLabel],
  );

  const handleNodeEnter = React.useCallback(
    (node: GraphNode) => {
      hoverNodeRef.current = node.id;
      applyEmphasis(node.id);
      showHoverLabel(node);
    },
    [applyEmphasis, showHoverLabel],
  );

  const handleNodeLeave = React.useCallback(
    (nodeId: string) => {
      if (hoverNodeRef.current === nodeId) {
        hoverNodeRef.current = null;
        hideHoverLabel();
        applyEmphasis(null);
      }
    },
    [applyEmphasis, hideHoverLabel],
  );

  // Clear hover state when the node no longer exists (filter changes).
  React.useEffect(() => {
    if (hoverNodeRef.current && !nodeMaps.byId.has(hoverNodeRef.current)) {
      hoverNodeRef.current = null;
      hideHoverLabel();
      applyEmphasis(null);
    }
  }, [applyEmphasis, hideHoverLabel, nodeMaps.byId]);

  // -- Pan / pinch ----------------------------------------------------------

  const onPointerDown = React.useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0 && event.pointerType === "mouse") return;
      const target = event.target as Element | null;
      if (target?.closest("[data-web-node-id], .web-graph-edge-hit")) return;
      stopAnimation();
      const svg = event.currentTarget;
      try {
        svg.setPointerCapture(event.pointerId);
      } catch {
        // Pointer capture can fail for synthetic events in tests.
      }
      const rect = svg.getBoundingClientRect();
      const local = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      pointersRef.current.set(event.pointerId, local);
      if (pointersRef.current.size === 2) {
        const [first, second] = [...pointersRef.current.values()];
        const current = viewportRef.current;
        pinchRef.current = {
          startDistance: Math.max(
            1,
            Math.hypot(second.x - first.x, second.y - first.y),
          ),
          startZoom: current.zoom,
          startTx: current.tx,
          startTy: current.ty,
          anchorX: (first.x + second.x) / 2,
          anchorY: (first.y + second.y) / 2,
        };
        panRef.current = null;
        return;
      }
      const current = viewportRef.current;
      panRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originTx: current.tx,
        originTy: current.ty,
        moved: false,
      };
    },
    [stopAnimation],
  );

  const onPointerMove = React.useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const stored = pointersRef.current.get(event.pointerId);
      if (!stored) return;
      const rect = event.currentTarget.getBoundingClientRect();
      pointersRef.current.set(event.pointerId, {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });

      if (pointersRef.current.size === 2 && pinchRef.current) {
        const [first, second] = [...pointersRef.current.values()];
        const pinch = pinchRef.current;
        const distance = Math.max(
          1,
          Math.hypot(second.x - first.x, second.y - first.y),
        );
        const nextZoom = clamp(
          pinch.startZoom * (distance / pinch.startDistance),
          MIN_ZOOM,
          MAX_ZOOM,
        );
        const ratio = nextZoom / pinch.startZoom;
        viewportRef.current = {
          zoom: nextZoom,
          tx: pinch.anchorX - (pinch.anchorX - pinch.startTx) * ratio,
          ty: pinch.anchorY - (pinch.anchorY - pinch.startTy) * ratio,
        };
        applyViewport();
        return;
      }

      const pan = panRef.current;
      if (!pan || pan.pointerId !== event.pointerId) return;
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.moved && Math.hypot(dx, dy) > 3) pan.moved = true;
      if (!pan.moved) return;
      viewportRef.current = {
        ...viewportRef.current,
        tx: pan.originTx + dx,
        ty: pan.originTy + dy,
      };
      applyViewport();
    },
    [applyViewport],
  );

  const finishPointer = React.useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      const pan = panRef.current;
      const wasClick = pan && pan.pointerId === event.pointerId && !pan.moved;
      pointersRef.current.delete(event.pointerId);
      if (pointersRef.current.size < 2) pinchRef.current = null;
      if (pan && pan.pointerId === event.pointerId) panRef.current = null;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        // Ignore when capture was never acquired.
      }
      const target = event.target as Element | null;
      if (
        wasClick &&
        !target?.closest("[data-web-node-id], .web-graph-edge-hit")
      ) {
        onClearSelection();
      }
    },
    [onClearSelection],
  );

  const registerNodeElement = React.useCallback(
    (id: string, element: SVGGElement | null) => {
      if (element) nodeElementsRef.current.set(id, element);
      else nodeElementsRef.current.delete(id);
    },
    [],
  );

  const registerEdgeElement = React.useCallback(
    (id: string, element: SVGLineElement | null) => {
      if (element) edgeElementsRef.current.set(id, element);
      else edgeElementsRef.current.delete(id);
    },
    [],
  );

  const activateNode = React.useCallback(
    (node: GraphNode) => {
      onSelectNode(node);
    },
    [onSelectNode],
  );

  const showHitLines = edges.length <= MAX_EDGE_HIT_LINES;
  const zoomOut = () => zoomAround(1 / 1.22);
  const zoomIn = () => zoomAround(1.22);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0 h-full w-full overflow-hidden bg-canvas"
      data-testid="web-graph-surface"
      data-node-count={nodes.length}
      data-edge-count={edges.length}
      data-edge-segments={edges.length}
      data-edge-mode={aggregateEdges ? "aggregated" : "segments"}
    >
      <div
        aria-hidden="true"
        className="web-atmosphere pointer-events-none absolute inset-0"
      >
        <div className="web-atmosphere-nebula" />
        <div className="web-atmosphere-orbits" />
        <div className="web-atmosphere-grid" />
        <div className="web-atmosphere-vignette" />
      </div>

      <svg
        ref={svgRef}
        className="web-graph relative z-10 h-full w-full"
        data-testid="web-graph-svg"
        data-drawing={String(drawingActive)}
        data-zoom="near"
        role="application"
        aria-label={`Knowledge web: ${nodes.length} nodes and ${edges.length} relationship segments. Drag to pan, scroll to zoom, Tab to move between nodes, Enter to select.`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={(event) => {
          pointersRef.current.delete(event.pointerId);
        }}
      >
        <defs>
          <radialGradient id="web-node-fill" cx="35%" cy="30%" r="78%">
            <stop offset="0%" className="web-node-stop-light" />
            <stop offset="100%" className="web-node-stop-deep" />
          </radialGradient>
          <radialGradient
            id="web-node-fill-selected"
            cx="35%"
            cy="30%"
            r="80%"
          >
            <stop offset="0%" className="web-node-selected-stop-light" />
            <stop offset="100%" className="web-node-selected-stop-deep" />
          </radialGradient>
        </defs>
        <rect
          x="-100000"
          y="-100000"
          width="200000"
          height="200000"
          fill="transparent"
          data-web-pan-surface=""
        />
        <g
          ref={groupRef}
          className="web-graph-viewport"
          style={{
            transformOrigin: "0 0",
            transform: "translate(0px, 0px) scale(1)",
          }}
        >
          <EdgeLayer
            edges={edges}
            positions={layout.positions}
            selectedRelationshipId={selectedRelationshipId}
            showHitLines={showHitLines}
            aggregate={aggregateEdges}
            onSelectEdge={onSelectEdge}
            registerEdge={registerEdgeElement}
          />
          <g ref={highlightRef} className="web-graph-highlight-layer" aria-hidden="true" />

          <g>
            {nodes.map((node) => {
              const point = layout.positions[node.id];
              if (!point) return null;
              const degree = nodeMaps.adjacency.get(node.id)?.length ?? 0;
              const selected = node.id === selectionNodeId;
              const ordinaryRadius = webNodeRadius(degree);
              const selectedRadius = webSelectedRadius(degree);
              const radius = selected ? selectedRadius : ordinaryRadius;
              const showLabel = labelIds.has(node.id);
              const placement = showLabel ? labelPlacements[node.id] : undefined;
              const isSelf = node.entityKind === "self-observation";
              return (
                <g
                  key={node.id}
                  ref={(element) => registerNodeElement(node.id, element)}
                  className={`web-graph-node-group${selected ? " is-selected" : ""}${isSelf ? " is-self" : ""}`}
                  data-web-node-id={node.id}
                  data-node-id={node.id}
                  data-entity-kind={node.entityKind}
                  data-origin={node.origin}
                  transform={`translate(${point.x} ${point.y})`}
                  tabIndex={0}
                  role="button"
                  aria-pressed={selected}
                  aria-label={nodeAriaLabel(node)}
                  onPointerEnter={() => handleNodeEnter(node)}
                  onPointerLeave={() => handleNodeLeave(node.id)}
                  onFocus={() => handleNodeEnter(node)}
                  onBlur={() => handleNodeLeave(node.id)}
                  onClick={(event) => {
                    event.stopPropagation();
                    activateNode(node);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      activateNode(node);
                    }
                  }}
                >
                  <circle className="web-graph-node-hit" r={22} />
                  {selected ? (
                    <circle
                      className="web-graph-node-ring"
                      r={selectedRadius + 6}
                      strokeWidth={1.3}
                      vectorEffect="non-scaling-stroke"
                    />
                  ) : null}
                  <circle
                    className="web-graph-node-visible"
                    r={radius}
                    strokeWidth={selected ? 2.4 : 1.7}
                  />
                  {showLabel && placement ? (
                    <text
                      ref={selected ? selectedLabelRef : undefined}
                      className={`web-graph-label${selected ? " is-selected-label" : ""}${degree > 1 ? " is-priority-label" : ""}`}
                      x={placement.x - point.x}
                      y={placement.y - point.y}
                      textAnchor={placement.textAnchor}
                      fontSize={selected ? SELECTED_LABEL_SIZE : 12.5}
                    >
                      {titleForNode(node, selected ? 34 : 22)}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>

          <text
            ref={hoverLabelRef}
            className="web-graph-label web-graph-hover-label"
            opacity="0"
            x="0"
            y="0"
            fontSize={HOVER_LABEL_SIZE}
          />
        </g>
      </svg>

      <div
        className="glass-float absolute right-3 bottom-[8.75rem] z-20 flex items-center gap-1 rounded-[11px] p-1 sm:right-4 sm:bottom-4"
        role="group"
        aria-label="Web controls"
      >
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="size-9"
          aria-label="Zoom out"
          title="Zoom out"
          onClick={zoomOut}
        >
          <Minus className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </Button>
        <span
          ref={zoomLabelRef}
          aria-label="Current zoom"
          className="numeric min-w-[3.25rem] px-1 text-center text-caption text-muted-foreground"
        >
          100%
        </span>
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="size-9"
          aria-label="Zoom in"
          title="Zoom in"
          onClick={zoomIn}
        >
          <Plus className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </Button>
        <span aria-hidden="true" className="mx-0.5 h-5 w-px bg-hairline" />
        <Button
          type="button"
          variant="secondary"
          size="icon-sm"
          className="size-9"
          aria-label="Fit graph to screen"
          title="Fit graph to screen (F)"
          onClick={fit}
        >
          <Scan className="size-4" strokeWidth={1.8} aria-hidden="true" />
        </Button>
      </div>

      <div
        className="glass-float pointer-events-none absolute right-3 bottom-[12.5rem] z-10 hidden items-center gap-3 rounded-[9px] px-3 py-1.5 font-mono text-[9.5px] tracking-[0.1em] text-subtle-foreground uppercase lg:flex sm:right-4 sm:bottom-[4.75rem]"
        aria-hidden="true"
      >
        <span className="flex items-center gap-1.5">
          <span className="block size-2 rounded-full border border-[var(--web-node)] bg-[var(--node-surface)]" />
          Observation
        </span>
        <span className="flex items-center gap-1.5">
          <span className="block size-2 rounded-full border border-dashed border-[var(--web-node)] bg-[var(--node-surface)]" />
          Self
        </span>
        <span className="flex items-center gap-1.5">
          <span className="block h-px w-4 bg-[var(--web-edge)]" />
          Relationship
        </span>
      </div>

      {drawingActive ? (
        <div
          role="status"
          className="glass-float pointer-events-none absolute top-16 left-1/2 z-20 -translate-x-1/2 rounded-[10px] px-3.5 py-2 text-caption text-foreground"
        >
          Select two circular nodes to draw a personal Self-String.
        </div>
      ) : null}
    </div>
  );
});
