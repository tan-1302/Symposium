"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Minus, Plus, RotateCcw, Scan } from "lucide-react";

import { useApplicationSession } from "@/application/runtime/application-provider";
import { buttonVariants } from "@/components/ui/button";
import {
  getObservationKindLabel,
  type GraphEdge,
  type GraphNode,
  type GraphSelection,
} from "@/domain/graph";
import {
  computeSphere3DLayout,
  mergeSphere3DPositions,
  type Sphere3DPoint,
} from "@/domain/sphere-3d-layout";
import { PlaygroundBackground } from "@/features/playground/components/playground-background";
import { PlaygroundTooltip } from "@/features/playground/components/playground-tooltip";
import { useSphere3DPositions } from "@/features/playground/queries/use-sphere3d-positions";
import {
  graphPreferencesScope,
  useGraphViewStore,
} from "@/features/playground/state/graph-view-store";
import {
  createSphere3DEngine,
  type Sphere3DAnchors,
  type Sphere3DAnchor,
  type Sphere3DDebug,
  type Sphere3DEngine,
  type Sphere3DInputData,
} from "@/features/playground/three/sphere-3d-engine";
import { readSphere3DPalette } from "@/features/playground/three/sphere-3d-palette";
import { useTheme } from "@/features/theme/theme-provider";
import { cn } from "@/lib/utils";

export interface Sphere3DSceneProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  selection: GraphSelection | null;
  onSelectNode: (node: GraphNode | null) => void;
  onUnavailable: (reason: string) => void;
}

interface Sphere3DCallbacksRef {
  onHoverNode: (node: GraphNode | null) => void;
  onSelectNode: (node: GraphNode | null) => void;
  onOpenNode: (node: GraphNode) => void;
  onDragNode: (nodeId: string, point: Sphere3DPoint) => void;
  onAnchors: (anchors: Sphere3DAnchors) => void;
  onViewChange: (view: { zoomPercent: number }) => void;
  onFirstRender: () => void;
  onContextLost: (reason: string) => void;
}

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function applyAnchorElement(
  element: HTMLDivElement | null,
  anchor: Sphere3DAnchor | null,
): void {
  if (!element) return;
  if (!anchor) {
    element.setAttribute("data-visible", "false");
    return;
  }
  element.style.transform = `translate3d(${anchor.x.toFixed(1)}px, ${anchor.y.toFixed(1)}px, 0)`;
  element.setAttribute("data-flip", String(anchor.flip));
  element.setAttribute("data-visible", String(anchor.visible));
}

/**
 * Experimental genuine 3D Sphere (lazily loaded, Three.js).
 * Renders a perspective-projected knowledge globe over the shared Playground
 * background. Selection, keyboard focus and dragging are handled here; the
 * canonical graph data and selection store remain unchanged.
 */
export default function Sphere3DScene({
  nodes,
  edges,
  selection,
  onSelectNode,
  onUnavailable,
}: Sphere3DSceneProps) {
  const router = useRouter();
  const { theme } = useTheme();
  const session = useApplicationSession();
  const scopeKey = graphPreferencesScope(session.workspaceId, session.userId);

  const {
    positions: manualPositions,
    persist,
    reset: resetPositions,
  } = useSphere3DPositions(scopeKey);

  const computedLayout = React.useMemo(
    () => computeSphere3DLayout(nodes, edges),
    [nodes, edges],
  );
  const eligibleIds = React.useMemo(
    () => new Set(Object.keys(computedLayout.positions)),
    [computedLayout.positions],
  );
  const mergedPositions = React.useMemo(
    () =>
      mergeSphere3DPositions(
        computedLayout.positions,
        manualPositions,
        eligibleIds,
      ),
    [computedLayout.positions, eligibleIds, manualPositions],
  );
  const orderedIds = React.useMemo(
    () => computedLayout.order.filter((id) => Boolean(mergedPositions[id])),
    [computedLayout.order, mergedPositions],
  );

  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const hoverAnchorRef = React.useRef<HTMLDivElement>(null);
  const selectedAnchorRef = React.useRef<HTMLDivElement>(null);
  const focusAnchorRef = React.useRef<HTMLDivElement>(null);
  const engineRef = React.useRef<Sphere3DEngine | null>(null);
  const lastDataRef = React.useRef<Sphere3DInputData | null>(null);

  const [hoveredNodeId, setHoveredNodeId] = React.useState<string | null>(null);
  const [focusedNodeId, setFocusedNodeId] = React.useState<string | null>(null);
  const [announcement, setAnnouncement] = React.useState("");
  const [zoomPercent, setZoomPercent] = React.useState(100);
  const [ready, setReady] = React.useState(false);

  const hoveredNode = React.useMemo(
    () => (hoveredNodeId ? nodes.find((node) => node.id === hoveredNodeId) ?? null : null),
    [hoveredNodeId, nodes],
  );
  const selectedNode = React.useMemo(
    () =>
      selection?.type === "node"
        ? nodes.find((node) => node.id === selection.entityId) ?? null
        : null,
    [nodes, selection],
  );
  const focusedNode = React.useMemo(
    () => (focusedNodeId ? nodes.find((node) => node.id === focusedNodeId) ?? null : null),
    [focusedNodeId, nodes],
  );

  const currentData = React.useMemo<Sphere3DInputData>(
    () => ({
      nodes,
      edges,
      positions: mergedPositions,
      order: computedLayout.order,
    }),
    [nodes, edges, mergedPositions, computedLayout.order],
  );
  const dataRef = React.useRef<Sphere3DInputData>(currentData);
  const selectionRef = React.useRef(selection);
  const persistRef = React.useRef(persist);
  const routerRef = React.useRef(router);
  const callbacksRef = React.useRef<Sphere3DCallbacksRef>({
    onHoverNode: () => undefined,
    onSelectNode: () => undefined,
    onOpenNode: () => undefined,
    onDragNode: () => undefined,
    onAnchors: () => undefined,
    onViewChange: () => undefined,
    onFirstRender: () => undefined,
    onContextLost: () => undefined,
  });

  // Keep imperative engine callbacks in sync after every commit, before the
  // engine's passive effects run.
  React.useLayoutEffect(() => {
    dataRef.current = currentData;
    selectionRef.current = selection;
    persistRef.current = persist;
    routerRef.current = router;
    callbacksRef.current = {
      onHoverNode: (node) => setHoveredNodeId(node?.id ?? null),
      onSelectNode: (node) => onSelectNode(node),
      onOpenNode: (node) => routerRef.current.push(`/observations/${node.id}`),
      onDragNode: (nodeId, point) => persistRef.current(nodeId, point),
      onAnchors: (anchors) => {
        applyAnchorElement(hoverAnchorRef.current, anchors.hover);
        applyAnchorElement(selectedAnchorRef.current, anchors.selected);
        applyAnchorElement(focusAnchorRef.current, anchors.focused);
      },
      onViewChange: ({ zoomPercent: next }) => setZoomPercent(next),
      onFirstRender: () => setReady(true),
      onContextLost: (reason) => onUnavailable(reason),
    };
  });

  React.useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    let engine: Sphere3DEngine;
    try {
      engine = createSphere3DEngine({
        canvas,
        container,
        data: dataRef.current,
        palette: readSphere3DPalette(),
        selection: selectionRef.current,
        reducedMotion: prefersReducedMotion(),
        callbacks: {
          onHoverNode: (node) => callbacksRef.current.onHoverNode(node),
          onSelectNode: (node) => callbacksRef.current.onSelectNode(node),
          onOpenNode: (node) => callbacksRef.current.onOpenNode(node),
          onDragNode: (nodeId, point) =>
            callbacksRef.current.onDragNode(nodeId, point),
          onAnchors: (anchors) => callbacksRef.current.onAnchors(anchors),
          onViewChange: (view) => callbacksRef.current.onViewChange(view),
          onFirstRender: () => callbacksRef.current.onFirstRender(),
          onContextLost: (reason) => callbacksRef.current.onContextLost(reason),
        },
      });
    } catch (error) {
      const detail = error instanceof Error && error.message ? error.message : "";
      callbacksRef.current.onContextLost(
        detail ? `WebGL initialization failed (${detail})` : "WebGL is not available in this browser",
      );
      return;
    }
    engineRef.current = engine;
    lastDataRef.current = dataRef.current;
    const debugWindow = window as unknown as {
      __symposiumSphere3D?: Sphere3DDebug;
    };
    debugWindow.__symposiumSphere3D = engine.getDebug();
    return () => {
      delete debugWindow.__symposiumSphere3D;
      engineRef.current = null;
      engine.dispose();
    };
  }, []);

  // Data updates (projection changes, drag drops, resets) rebuild the scene
  // without recreating the camera or WebGL context.
  React.useEffect(() => {
    const engine = engineRef.current;
    const previous = lastDataRef.current;
    if (
      previous &&
      previous.nodes === currentData.nodes &&
      previous.edges === currentData.edges &&
      previous.positions === currentData.positions &&
      previous.order === currentData.order
    ) {
      return;
    }
    lastDataRef.current = currentData;
    engine?.updateData(currentData);
  }, [currentData]);

  React.useEffect(() => {
    engineRef.current?.setSelection(selection);
  }, [selection]);

  React.useEffect(() => {
    engineRef.current?.setKeyboardFocus(focusedNodeId);
  }, [focusedNodeId]);

  React.useEffect(() => {
    engineRef.current?.setPalette(readSphere3DPalette());
  }, [theme]);

  // F fits the 3D sphere to the viewport (mirrors the Playground shortcut).
  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
        return;
      if (isTypingTarget(event.target)) return;
      if (
        document.querySelector(
          '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
        )
      ) {
        return;
      }
      if (event.key === "f" || event.key === "F") {
        engineRef.current?.fit();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
        return;
      const key = event.key;
      const total = orderedIds.length;
      if (
        key === "ArrowRight" ||
        key === "ArrowDown" ||
        key === "ArrowLeft" ||
        key === "ArrowUp"
      ) {
        if (total === 0) return;
        event.preventDefault();
        const step = key === "ArrowRight" || key === "ArrowDown" ? 1 : -1;
        const currentIndex = focusedNodeId
          ? orderedIds.indexOf(focusedNodeId)
          : selectedNode
            ? orderedIds.indexOf(selectedNode.id)
            : -1;
        let nextIndex: number;
        if (currentIndex < 0) nextIndex = step > 0 ? 0 : total - 1;
        else nextIndex = (currentIndex + step + total) % total;
        const nextId = orderedIds[nextIndex];
        if (!nextId) return;
        setFocusedNodeId(nextId);
        const node = nodes.find((item) => item.id === nextId);
        if (node) {
          setAnnouncement(
            `Focused node ${nextIndex + 1} of ${total}: ${node.title}, ${getObservationKindLabel(node.entityKind)}. Press Enter to select, O to open research.`,
          );
        }
        return;
      }
      if (key === "Enter" || key === " ") {
        const targetId = focusedNodeId ?? selectedNode?.id ?? null;
        if (!targetId) return;
        const node = nodes.find((item) => item.id === targetId);
        if (!node) return;
        event.preventDefault();
        onSelectNode(node);
        setAnnouncement(
          `Selected ${node.title}, ${getObservationKindLabel(node.entityKind)}.`,
        );
        return;
      }
      if (key === "o" || key === "O") {
        const targetId = focusedNodeId ?? selectedNode?.id ?? null;
        if (!targetId) return;
        event.preventDefault();
        router.push(`/observations/${targetId}`);
        return;
      }
      if (key === "Escape") {
        if (focusedNodeId) {
          event.preventDefault();
          setFocusedNodeId(null);
        }
      }
    },
    [focusedNodeId, nodes, onSelectNode, orderedIds, router, selectedNode],
  );

  const handleResetLayout = React.useCallback(() => {
    resetPositions();
    engineRef.current?.resetOrientation();
    setFocusedNodeId(null);
    setAnnouncement("3D sphere layout reset to automatic positions.");
  }, [resetPositions]);

  // Layout operations requested from the centred dock's Layout popover.
  const arrangeRequest = useGraphViewStore((state) => state.arrangeRequest);
  const previousArrangeRequestRef = React.useRef(arrangeRequest);
  React.useEffect(() => {
    if (previousArrangeRequestRef.current === arrangeRequest) return;
    previousArrangeRequestRef.current = arrangeRequest;
    handleResetLayout();
  }, [arrangeRequest, handleResetLayout]);

  const sphereLabel = selectedNode
    ? `Experimental 3D Sphere: ${nodes.length} entities and ${edges.length} relationship segments. Selected: ${selectedNode.title}.`
    : `Experimental 3D Sphere: ${nodes.length} entities and ${edges.length} relationship segments.`;

  return (
    <div
      ref={containerRef}
      className="sphere3d-root relative z-10 h-full w-full overflow-hidden outline-none"
      data-testid="sphere3d-surface"
      data-ready={String(ready)}
      data-hovered-node={hoveredNodeId ?? ""}
      data-hovered-title={hoveredNode?.title ?? ""}
      data-selected-node={selectedNode?.id ?? ""}
      data-focused-node={focusedNodeId ?? ""}
      tabIndex={0}
      role="application"
      aria-label={`${sphereLabel} Drag to orbit, scroll or pinch to zoom, drag a sphere along the surface to reposition it. Arrow keys browse nodes, Enter selects, O opens research, Escape clears focus.`}
      onKeyDown={handleKeyDown}
    >
      <PlaygroundBackground />
      <canvas
        ref={canvasRef}
        className="sphere3d-canvas absolute inset-0 z-10 h-full w-full"
        data-testid="sphere3d-canvas"
        aria-hidden="true"
        onPointerDown={() => {
          containerRef.current?.focus({ preventScroll: true });
        }}
      />

      <div
        ref={hoverAnchorRef}
        className="sphere3d-anchor"
        data-testid="sphere3d-hover-anchor"
        data-visible="false"
        data-flip="false"
        aria-hidden="true"
      >
        {hoveredNode ? (
          <div className="sphere3d-label-chip glass-float max-w-[280px] rounded-[10px] px-3 py-2">
            <span className="label-mono block text-[9.5px] text-subtle-foreground">
              {getObservationKindLabel(hoveredNode.entityKind)}
            </span>
            <span className="mt-0.5 block text-ui-sm leading-snug font-medium text-foreground">
              {hoveredNode.title}
            </span>
          </div>
        ) : null}
      </div>

      <div
        ref={selectedAnchorRef}
        className="sphere3d-anchor"
        data-testid="sphere3d-selected-anchor"
        data-visible="false"
        data-flip="false"
        aria-hidden="true"
      >
        {selectedNode ? (
          <div className="sphere3d-label-chip glass-float max-w-[280px] rounded-[10px] border-[var(--accent-border)] px-3 py-2">
            <span className="label-mono block text-[9.5px] text-[var(--accent-ink)]">
              Selected · {getObservationKindLabel(selectedNode.entityKind)}
            </span>
            <span className="mt-0.5 block text-ui-sm leading-snug font-medium text-foreground">
              {selectedNode.title}
            </span>
          </div>
        ) : null}
      </div>

      <div
        ref={focusAnchorRef}
        className="sphere3d-anchor"
        data-testid="sphere3d-focus-anchor"
        data-visible="false"
        data-flip="false"
        aria-hidden="true"
      >
        {focusedNode ? (
          <div className="sphere3d-label-chip glass-float max-w-[280px] rounded-[10px] border-[var(--focus-ring)] px-3 py-2">
            <span className="label-mono block text-[9.5px] text-subtle-foreground">
              Keyboard focus · {getObservationKindLabel(focusedNode.entityKind)}
            </span>
            <span className="mt-0.5 block text-ui-sm leading-snug font-medium text-foreground">
              {focusedNode.title}
            </span>
          </div>
        ) : null}
      </div>

      {!ready ? (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <p className="glass-float rounded-[10px] px-4 py-2 text-caption text-muted-foreground">
            Preparing the 3D knowledge universe…
          </p>
        </div>
      ) : null}

      <div className="pointer-events-none absolute right-3 bottom-3 z-30 flex flex-col items-end gap-2 sm:right-4 sm:bottom-4">
        {selectedNode ? (
          <Link
            href={`/observations/${selectedNode.id}`}
            data-testid="sphere3d-open-research"
            className={cn(
              buttonVariants({ variant: "secondary", size: "sm" }),
              "pointer-events-auto h-9 gap-1.5 px-3",
            )}
          >
            Open research
          </Link>
        ) : null}
        <div
          role="group"
          aria-label="3D sphere controls"
          className="playground-zoom-group pointer-events-auto"
        >
          <PlaygroundTooltip label="Zoom out 3D sphere">
            <button
              type="button"
              className="playground-zoom-button"
              data-glass=""
              data-pointer=""
              aria-label="Zoom out 3D sphere"
              data-testid="sphere3d-zoom-out"
              onClick={() => engineRef.current?.zoomBy(1 / 1.2)}
            >
              <Minus strokeWidth={1.75} aria-hidden="true" />
            </button>
          </PlaygroundTooltip>
          <output
            aria-label="3D sphere zoom"
            className="numeric playground-zoom-value"
            data-testid="sphere3d-zoom"
          >
            {zoomPercent}%
          </output>
          <PlaygroundTooltip label="Zoom in 3D sphere">
            <button
              type="button"
              className="playground-zoom-button"
              data-glass=""
              data-pointer=""
              aria-label="Zoom in 3D sphere"
              data-testid="sphere3d-zoom-in"
              onClick={() => engineRef.current?.zoomBy(1.2)}
            >
              <Plus strokeWidth={1.75} aria-hidden="true" />
            </button>
          </PlaygroundTooltip>
          <span aria-hidden="true" className="playground-zoom-divider" />
          <PlaygroundTooltip label="Fit 3D sphere to view" shortcut="F">
            <button
              type="button"
              className="playground-zoom-button"
              data-glass=""
              data-pointer=""
              aria-label="Fit 3D sphere to view"
              data-testid="sphere3d-fit"
              onClick={() => engineRef.current?.fit()}
            >
              <Scan strokeWidth={1.75} aria-hidden="true" />
            </button>
          </PlaygroundTooltip>
          <PlaygroundTooltip label="Reset 3D sphere orientation">
            <button
              type="button"
              className="playground-zoom-button"
              data-glass=""
              data-pointer=""
              aria-label="Reset 3D sphere orientation"
              data-testid="sphere3d-reset-orientation"
              onClick={() => engineRef.current?.resetOrientation()}
            >
              <RotateCcw strokeWidth={1.8} aria-hidden="true" />
            </button>
          </PlaygroundTooltip>
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        className="sr-only"
        data-testid="sphere3d-live"
      >
        {announcement}
      </p>
    </div>
  );
}
