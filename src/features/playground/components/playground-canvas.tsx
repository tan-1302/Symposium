"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import {
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type OnSelectionChangeFunc,
} from "@xyflow/react";
import {
  AlertTriangle,
  Feather,
  Filter,
  Layers,
  LayoutGrid,
  Link2,
  List,
  LoaderCircle,
  Plus,
  RotateCcw,
  Sparkles,
} from "lucide-react";

import { toUserMessage } from "@/domain/contracts";
import type { Cluster } from "@/domain/clusters";
import {
  activeGraphFilterCount,
  type GraphEdge,
  type GraphNode,
  type GraphSelection,
  type GraphSnapshot,
} from "@/domain/graph";
import type { ProjectedGraphView } from "@/domain/graph-views";
import {
  toPersistedViewKey,
  type GraphView,
  type PersistedGraphViewKey,
} from "@/config/views";
import { cn } from "@/lib/utils";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApplicationSession } from "@/application/runtime/application-provider";
import { DemoDataControls } from "@/features/demo/components/demo-data-controls";
import { KnowledgeSphere } from "@/features/entry/components/knowledge-sphere";
import { ClustersSheet } from "@/features/playground/components/clusters-sheet";
import { GraphEntityListSheet } from "@/features/playground/components/graph-entity-list-sheet";
import { GraphFilterSheet } from "@/features/playground/components/graph-filter-sheet";
import { SelfStringDrawLayer } from "@/features/playground/components/self-string-draw-layer";
import { SuggestionsSheet } from "@/features/playground/components/suggestions-sheet";
import {
  WebGraphSurface,
  type WebGraphSurfaceHandle,
} from "@/features/playground/components/web-graph-surface";
import {
  toFlowElements,
  type KnowledgeFlowNode,
  type RelationshipFlowEdge,
} from "@/features/playground/adapters/flow-adapter";
import { flowElementsSignature } from "@/features/playground/adapters/flow-sync";
import { GraphControls } from "@/features/playground/components/graph-controls";
import { PlaygroundBackground } from "@/features/playground/components/playground-background";
import { PlaygroundBackgroundSelector } from "@/features/playground/components/playground-background-selector";
import { Sphere3DSurface } from "@/features/playground/components/sphere-3d-surface";
import { SphereExperienceSwitch } from "@/features/playground/components/sphere-experience-switch";
import { useSphereExperience } from "@/features/playground/state/sphere-3d-store";
import {
  edgeTypes,
  nodeTypes,
} from "@/features/playground/components/graph-component-registry";
import { computeArrangedPositions } from "@/features/playground/layout/auto-layout";
import { useLayoutPersistence } from "@/features/playground/queries/use-layout-persistence";
import { usePlaygroundProjection } from "@/features/playground/queries/use-playground-view";
import { useGraphDrawStore } from "@/features/playground/state/graph-draw-store";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import {
  graphPreferencesScope,
  useGraphViewStore,
} from "@/features/playground/state/graph-view-store";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useShell } from "@/features/shell/shell-provider";
import { useTheme } from "@/features/theme/theme-provider";

const FIT_OPTIONS = { padding: 0.16, duration: 300, maxZoom: 1 } as const;
const VIEWPORT_SAVE_DELAY = 400;
const EMPTY_FLOW_NODES: KnowledgeFlowNode[] = [];
const EMPTY_FLOW_EDGES: RelationshipFlowEdge[] = [];

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

function sameNodeData(left: GraphNode, right: GraphNode): boolean {
  return (
    left.entityKind === right.entityKind &&
    left.title === right.title &&
    left.summary === right.summary &&
    left.dimensionLabel === right.dimensionLabel &&
    left.origin === right.origin &&
    left.relationshipCount === right.relationshipCount &&
    left.status === right.status &&
    (left.primaryClusterLabel ?? null) === (right.primaryClusterLabel ?? null) &&
    (left.clusterCount ?? 0) === (right.clusterCount ?? 0)
  );
}

function sameEdgeData(left: GraphEdge | undefined, right: GraphEdge | undefined): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  return (
    left.relationshipId === right.relationshipId &&
    left.relationshipKind === right.relationshipKind &&
    left.source === right.source &&
    left.target === right.target &&
    left.label === right.label &&
    left.displayAlias === right.displayAlias &&
    left.curved === right.curved &&
    JSON.stringify(left.style ?? null) === JSON.stringify(right.style ?? null)
  );
}

/** Keeps React Flow local state in sync without clobbering drag selection. */
function mergeNodes(
  current: KnowledgeFlowNode[],
  incoming: KnowledgeFlowNode[],
): KnowledgeFlowNode[] {
  const byId = new Map(current.map((node) => [node.id, node]));
  let changed = current.length !== incoming.length;

  const next = incoming.map((node) => {
    const previous = byId.get(node.id);
    if (!previous) {
      changed = true;
      return node;
    }
    if (
      previous.position.x === node.position.x &&
      previous.position.y === node.position.y &&
      sameNodeData(previous.data.node, node.data.node)
    ) {
      return previous;
    }
    changed = true;
    return { ...node, selected: previous.selected };
  });

  return changed ? next : current;
}

function CanvasStatus({
  loading,
  message,
  onRetry,
}: {
  loading: boolean;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="canvas-grid relative flex h-full w-full items-center justify-center p-6">
      <div className="glass-inset relative isolate w-full max-w-md overflow-hidden rounded-[14px] px-6 py-8 text-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(70%_80%_at_50%_0%,var(--atmosphere-glow),transparent_72%)]"
        />
        {loading ? (
          <LoaderCircle
            aria-hidden="true"
            className="mx-auto size-6 animate-spin text-subtle-foreground motion-reduce:animate-none"
          />
        ) : (
          <AlertTriangle
            aria-hidden="true"
            className="mx-auto size-6 text-muted-foreground"
          />
        )}
        <p
          role={loading ? "status" : "alert"}
          className="mt-3.5 font-serif text-ui-lg text-foreground"
        >
          {message}
        </p>
        {onRetry ? (
          <Button variant="secondary" size="sm" className="mt-5" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/* ============================================================================
   Canvas surface (React Flow) — rectangular nodes, unchanged interaction
   ========================================================================== */

interface CanvasFlowHandle {
  fit: () => void;
  arrange: () => void;
}

const CanvasFlowSurface = React.forwardRef<
  CanvasFlowHandle,
  {
    view: PersistedGraphViewKey;
    nodes: KnowledgeFlowNode[];
    edges: RelationshipFlowEdge[];
    viewport: GraphSnapshot["layout"]["viewport"];
    drawingActive: boolean;
    chooseEndpoint: (id: string) => void;
    clearSelection: () => void;
  }
>(function CanvasFlowSurface(
  {
    view,
    nodes: initialNodes,
    edges: initialEdges,
    viewport,
    drawingActive,
    chooseEndpoint,
    clearSelection,
  },
  forwardedRef,
) {
  const [initialSelection] = React.useState(
    () => useGraphSelectionStore.getState().selection,
  );
  const [nodes, setNodes, onNodesChange] = useNodesState<KnowledgeFlowNode>(
    React.useMemo(
      () =>
        initialNodes.map((node) =>
          initialSelection?.type === "node" &&
          initialSelection.entityId === node.id
            ? { ...node, selected: true }
            : node,
        ),
      [initialNodes, initialSelection],
    ),
  );
  const [edges, setEdges, onEdgesChange] =
    useEdgesState<RelationshipFlowEdge>(
      React.useMemo(
        () =>
          initialEdges.map((edge) =>
            initialSelection?.type === "edge" &&
            initialSelection.relationshipId === edge.data?.edge.relationshipId
              ? { ...edge, selected: true }
              : edge,
          ),
        [initialEdges, initialSelection],
      ),
    );
  const { fitView } = useReactFlow();
  const { scheme } = useTheme();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const selection = useGraphSelectionStore((state) => state.selection);
  const focusRequest = useKnowledgeEditorStore((state) => state.focusRequest);
  const clearFocusRequest = useKnowledgeEditorStore(
    (state) => state.clearFocusRequest,
  );
  const { savePositions, saveViewport, failure, retry } =
    useLayoutPersistence(view);
  const lastSignature = React.useRef("");
  const userMoved = React.useRef(false);
  const viewportTimer = React.useRef<number | null>(null);

  const signature = React.useMemo(
    () => flowElementsSignature(initialNodes, initialEdges),
    [initialNodes, initialEdges],
  );

  React.useEffect(() => {
    if (lastSignature.current === signature) return;
    const first = lastSignature.current === "";
    lastSignature.current = signature;
    if (first) return;
    setNodes((current) => mergeNodes(current, initialNodes));
    setEdges((current) => {
      const byId = new Map(current.map((edge) => [edge.id, edge]));
      let changed = current.length !== initialEdges.length;
      const next = initialEdges.map((edge) => {
        const previous = byId.get(edge.id);
        if (
          previous &&
          previous.source === edge.source &&
          previous.target === edge.target &&
          sameEdgeData(previous.data?.edge, edge.data?.edge)
        ) {
          return previous;
        }
        changed = true;
        return { ...edge, selected: previous?.selected ?? false };
      });
      return changed ? next : current;
    });
  }, [signature, initialNodes, initialEdges, setEdges, setNodes]);

  // Keep React Flow's visual selection aligned with the canonical selection
  // store (workspace return, accessible list selection, preserved routes).
  React.useEffect(() => {
    setNodes((current) => {
      let changed = false;
      const next = current.map((node) => {
        const shouldSelect =
          selection?.type === "node" && selection.entityId === node.id;
        if (Boolean(node.selected) === shouldSelect) return node;
        changed = true;
        return { ...node, selected: shouldSelect };
      });
      return changed ? next : current;
    });
    setEdges((current) => {
      let changed = false;
      const next = current.map((edge) => {
        const shouldSelect =
          selection?.type === "edge" &&
          selection.relationshipId === edge.data?.edge.relationshipId;
        if (Boolean(edge.selected) === shouldSelect) return edge;
        changed = true;
        return { ...edge, selected: shouldSelect };
      });
      return changed ? next : current;
    });
  }, [selection, setNodes, setEdges]);

  const arrangeLayout = React.useCallback(() => {
    const positions = computeArrangedPositions(nodes.map((node) => node.id));
    userMoved.current = false;
    setNodes((current) =>
      current.map((node) => {
        const next = positions[node.id];
        return next ? { ...node, position: next } : node;
      }),
    );
    void savePositions(
      Object.entries(positions).map(([observationId, position]) => ({
        observationId,
        x: position.x,
        y: position.y,
      })),
    );
    window.requestAnimationFrame(() => fitView(FIT_OPTIONS));
  }, [fitView, nodes, savePositions, setNodes]);

  React.useImperativeHandle(
    forwardedRef,
    () => ({
      fit: () => fitView(FIT_OPTIONS),
      arrange: arrangeLayout,
    }),
    [arrangeLayout, fitView],
  );

  const handleSelectionChange =
    React.useCallback<
      OnSelectionChangeFunc<KnowledgeFlowNode, RelationshipFlowEdge>
    >(
      ({ nodes: selectedNodes, edges: selectedEdges }) => {
        // React Flow may emit an empty selection during initial hydration or
        // transiently while updating node props. Explicit pane clicks and
        // Escape clear the canonical selection through their own handlers, so
        // an empty emission must not erase workspace/navigation return state.
        if (selectedNodes.length === 0 && selectedEdges.length === 0) {
          return;
        }
        if (selectedNodes.length === 1 && selectedEdges.length === 0) {
          const node = selectedNodes[0].data.node;
          setSelection({
            type: "node",
            entityId: node.id,
            entityKind: node.entityKind,
          } satisfies GraphSelection);
          return;
        }
        if (selectedEdges.length === 1 && selectedNodes.length === 0) {
          const edge = selectedEdges[0].data?.edge;
          if (edge) {
            setSelection({
              type: "edge",
              relationshipId: edge.relationshipId,
              relationshipKind: edge.relationshipKind,
            });
            return;
          }
        }
        setSelection(null);
      },
      [setSelection],
    );

  // Search and post-create focus: pan/zoom to the requested entity once its
  // node exists in the projection.
  React.useEffect(() => {
    if (!focusRequest) return;
    if (!initialNodes.some((node) => node.id === focusRequest.entityId)) return;
    fitView({
      nodes: [{ id: focusRequest.entityId }],
      duration: 320,
      maxZoom: 1.2,
      padding: 1.4,
    });
    clearFocusRequest(focusRequest.token);
  }, [focusRequest, initialNodes, fitView, clearFocusRequest]);

  React.useEffect(
    () => () => {
      if (viewportTimer.current !== null) {
        window.clearTimeout(viewportTimer.current);
      }
    },
    [],
  );

  const hasSavedViewport =
    viewport.x !== 0 || viewport.y !== 0 || viewport.zoom !== 1;

  function markUserViewportChange(event: React.PointerEvent | React.WheelEvent) {
    const target = event.target as Element;
    // Programmatic fitView/focus must not overwrite the saved viewport.
    if (
      target.closest(".react-flow__pane") ||
      target.closest(".react-flow__minimap")
    ) {
      userMoved.current = true;
    }
  }

  return (
    <div
      className={cn(
        "relative h-full w-full",
        view === "sphere" && "bg-canvas",
      )}
      data-view={view}
      data-drawing={String(drawingActive)}
      onPointerDownCapture={markUserViewportChange}
      onWheelCapture={() => {
        userMoved.current = true;
      }}
    >
      <PlaygroundBackground />
      {view === "sphere" ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden opacity-[0.16]"
          data-testid="sphere-orbital-backdrop"
        >
          <KnowledgeSphere
            decorative
            className="h-[min(130vh,1180px)] w-[min(130vh,1180px)] max-w-none"
          />
        </div>
      ) : null}
      <ReactFlow<KnowledgeFlowNode, RelationshipFlowEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleSelectionChange}
        onNodeClick={(_event, node) => {
          if (useGraphDrawStore.getState().active) {
            chooseEndpoint(node.id);
          }
        }}
        onPaneClick={clearSelection}
        onNodeDragStop={(_event, node) => {
          void savePositions([
            {
              observationId: node.id,
              x: node.position.x,
              y: node.position.y,
            },
          ]);
        }}
        onMoveEnd={(_event, next) => {
          if (!userMoved.current) return;
          if (viewportTimer.current !== null) {
            window.clearTimeout(viewportTimer.current);
          }
          viewportTimer.current = window.setTimeout(() => {
            userMoved.current = false;
            void saveViewport({ x: next.x, y: next.y, zoom: next.zoom });
          }, VIEWPORT_SAVE_DELAY);
        }}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        defaultViewport={viewport}
        fitView={!hasSavedViewport}
        fitViewOptions={FIT_OPTIONS}
        colorMode={scheme}
        minZoom={0.15}
        maxZoom={2}
        nodesDraggable
        nodesConnectable={false}
        edgesReconnectable={false}
        elementsSelectable
        deleteKeyCode={null}
        panOnDrag
        zoomOnScroll
        zoomOnPinch
        zoomOnDoubleClick={false}
        selectionOnDrag={false}
        onlyRenderVisibleElements
        className="z-10 bg-transparent"
      >
        <MiniMap
          ariaLabel="Graph minimap"
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(node) =>
            node.selected
              ? "var(--minimap-node-selected)"
              : "var(--minimap-node)"
          }
          maskColor="var(--minimap-mask)"
          style={{ width: 230, height: 156, marginBottom: 26, marginRight: 20 }}
        />
      </ReactFlow>
      {failure ? (
        <div
          role="alert"
          className="glass-floating absolute right-4 bottom-52 z-20 flex w-fit max-w-[380px] items-center gap-3 rounded-[12px] px-4 py-3 text-ui-sm text-foreground"
        >
          <span className="min-w-0 truncate" title={failure.message}>
            Layout not saved: {failure.message}
          </span>
          {failure.retryable ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-10 shrink-0 px-3.5 text-ui-sm"
              onClick={() => void retry()}
            >
              Retry save
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
});

/* ============================================================================
   Playground surface controller — shared HUD for Canvas and Web
   ========================================================================== */

function PlaygroundSurface({
  view,
  nodes: initialNodes,
  edges: initialEdges,
  webNodes,
  webEdges,
  nodeCount,
  relationshipCount,
  pageInfo,
  loadedCounts,
  totalCounts,
  hasNextPage,
  isFetchingNextPage,
  isFetchNextPageError,
  onLoadMore,
  viewport,
  onOpenClusters,
  onOpenSuggestions,
  onOpenList,
}: {
  view: GraphView;
  nodes: KnowledgeFlowNode[];
  edges: RelationshipFlowEdge[];
  webNodes: readonly GraphNode[];
  webEdges: readonly GraphEdge[];
  nodeCount: number;
  relationshipCount: number;
  pageInfo?: GraphSnapshot["page"];
  loadedCounts: { readonly nodes: number; readonly relationships: number };
  totalCounts: { readonly nodes: number; readonly relationships: number };
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  onLoadMore: () => void;
  viewport: GraphSnapshot["layout"]["viewport"];
  onOpenClusters: () => void;
  onOpenSuggestions: () => void;
  onOpenList: () => void;
}) {
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const selection = useGraphSelectionStore((state) => state.selection);
  const focusRequest = useKnowledgeEditorStore((state) => state.focusRequest);
  const clearFocusRequest = useKnowledgeEditorStore(
    (state) => state.clearFocusRequest,
  );
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);
  const startDrawing = useGraphDrawStore((state) => state.startDrawing);
  const chooseEndpoint = useGraphDrawStore((state) => state.chooseEndpoint);
  const drawingActive = useGraphDrawStore((state) => state.active);
  const activeFilters = useGraphViewStore((state) => state.filters);
  const filterCount = activeGraphFilterCount(activeFilters);
  const setFilterSheetOpen = useGraphViewStore(
    (state) => state.setFilterSheetOpen,
  );
  const [arrangeOpen, setArrangeOpen] = React.useState(false);
  const canvasRef = React.useRef<CanvasFlowHandle>(null);
  const webRef = React.useRef<WebGraphSurfaceHandle>(null);

  const isWeb = view === "web";
  const isSphere = view === "sphere";
  const [sphereExperience] = useSphereExperience();
  const sphere3D = isSphere && sphereExperience === "three-d";
  const persistedView = toPersistedViewKey(view);

  React.useEffect(() => {
    return useGraphViewStore.subscribe((state, previous) => {
      if (state.arrangeRequest === previous.arrangeRequest) return;
      if (isWeb) webRef.current?.resetLayout();
      else if (!sphere3D) setArrangeOpen(true);
    });
  }, [isWeb, sphere3D]);

  // Web focus request: centre and zoom the requested node once it exists.
  React.useEffect(() => {
    if (!isWeb || !focusRequest) return;
    if (!webNodes.some((node) => node.id === focusRequest.entityId)) return;
    webRef.current?.focusNode(focusRequest.entityId);
    clearFocusRequest(focusRequest.token);
  }, [clearFocusRequest, focusRequest, isWeb, webNodes]);

  // Escape clears canonical selection; F fits the active visualisation.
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
      if (event.key === "Escape") {
        if (useGraphDrawStore.getState().active) return;
        clearSelection();
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        if (isWeb) webRef.current?.fit();
        else if (!sphere3D) canvasRef.current?.fit();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearSelection, isWeb, sphere3D]);

  const selectSphere3DNode = React.useCallback(
    (node: GraphNode | null) => {
      if (!node) {
        clearSelection();
        return;
      }
      setSelection({
        type: "node",
        entityId: node.id,
        entityKind: node.entityKind,
      });
    },
    [clearSelection, setSelection],
  );

  const selectWebNode = React.useCallback(
    (node: GraphNode) => {
      if (useGraphDrawStore.getState().active) {
        chooseEndpoint(node.id);
        return;
      }
      setSelection({
        type: "node",
        entityId: node.id,
        entityKind: node.entityKind,
      });
    },
    [chooseEndpoint, setSelection],
  );

  const selectWebEdge = React.useCallback(
    (edge: GraphEdge) => {
      setSelection({
        type: "edge",
        relationshipId: edge.relationshipId,
        relationshipKind: edge.relationshipKind,
      });
    },
    [setSelection],
  );

  return (
    <div
      className="relative h-full w-full"
      data-testid="playground-surface"
      data-view={view}
      data-drawing={String(drawingActive)}
    >
      {isWeb ? (
        <WebGraphSurface
          ref={webRef}
          nodes={webNodes}
          edges={webEdges}
          selection={selection}
          drawingActive={drawingActive}
          onSelectNode={selectWebNode}
          onSelectEdge={selectWebEdge}
          onClearSelection={clearSelection}
        />
      ) : sphere3D ? (
        <Sphere3DSurface
          nodes={webNodes}
          edges={webEdges}
          selection={selection}
          onSelectNode={selectSphere3DNode}
        />
      ) : (
        <CanvasFlowSurface
          ref={canvasRef}
          view={persistedView}
          nodes={initialNodes}
          edges={initialEdges}
          viewport={viewport}
          drawingActive={drawingActive}
          chooseEndpoint={chooseEndpoint}
          clearSelection={clearSelection}
        />
      )}

      <div
        className={cn(
          "pointer-events-none absolute right-3 z-30 flex max-w-[calc(100%-1.5rem)] flex-wrap items-center justify-end gap-2 sm:right-4",
          isSphere
            ? "top-[12.25rem] min-[1400px]:top-[9rem]"
            : "top-3 sm:top-4",
        )}
        data-testid="playground-top-controls"
      >
        {isWeb ? (
          <div className="glass-float pointer-events-auto flex items-center gap-1 rounded-[11px] p-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-9 gap-1.5 px-3"
              data-testid="web-reset-layout"
              aria-label="Reset layout"
              title="Reset layout to automatic arrangement"
              onClick={() => webRef.current?.resetLayout()}
            >
              <RotateCcw
                className="size-4"
                strokeWidth={1.8}
                aria-hidden="true"
              />
              Reset layout
            </Button>
          </div>
        ) : null}
        {isSphere ? <SphereExperienceSwitch /> : null}
        <PlaygroundBackgroundSelector className="pointer-events-auto" />
      </div>

      <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-30 flex flex-col items-start gap-2 sm:bottom-4 sm:left-4 sm:right-auto sm:max-w-[calc(100%-280px)]">
        <div className="flex max-w-full flex-wrap items-center gap-2">
          <p
            aria-live="polite"
            aria-label="Graph counts"
            className="glass-float numeric w-fit shrink-0 rounded-[9px] px-3.5 py-1.5 text-caption text-muted-foreground"
          >
            {nodeCount} nodes · {relationshipCount} relationships
          </p>
          <div
            className="glass-float pointer-events-auto flex max-w-full flex-wrap items-center gap-2 rounded-[11px] px-3.5 py-1.5 text-caption text-muted-foreground"
            data-testid="graph-page-status"
            data-loaded-nodes={loadedCounts.nodes}
            data-total-nodes={totalCounts.nodes}
            data-loaded-relationships={loadedCounts.relationships}
            data-total-relationships={totalCounts.relationships}
            data-partial={String(Boolean(pageInfo?.partial || hasNextPage))}
            data-has-next-page={String(hasNextPage)}
            data-scope={pageInfo?.scope ?? "workspace"}
            aria-live="polite"
          >
            {pageInfo?.partial || hasNextPage ? (
              <>
                <Badge tone="outline" className="shrink-0">
                  Partial
                </Badge>
                <span className="min-w-0">
                  Loaded {loadedCounts.nodes} of {totalCounts.nodes} nodes
                  {pageInfo?.scope === "sphere" ? " in this sphere" : ""}
                </span>
              </>
            ) : (
              <span className="min-w-0">All nodes loaded</span>
            )}
            {hasNextPage ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                className="h-9 shrink-0 gap-1.5 px-3"
                data-testid="graph-load-more"
                disabled={isFetchingNextPage}
                aria-busy={isFetchingNextPage}
                onClick={onLoadMore}
              >
                {isFetchingNextPage ? (
                  <LoaderCircle
                    className="size-4 animate-spin motion-reduce:animate-none"
                    strokeWidth={1.75}
                    aria-hidden="true"
                  />
                ) : (
                  <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                )}
                {isFetchingNextPage
                  ? "Loading more graph data"
                  : `Load more (${loadedCounts.nodes}/${totalCounts.nodes})`}
              </Button>
            ) : (
              <span
                className="sr-only"
                data-testid="graph-end-of-results"
              >
                {pageInfo?.partial
                  ? "No more pages for this view"
                  : "End of results"}
              </span>
            )}
          </div>
        </div>
        {isFetchNextPageError ? (
          <div
            role="alert"
            className="glass-floating pointer-events-auto flex w-fit max-w-[380px] items-center gap-3 rounded-[12px] px-4 py-3 text-ui-sm text-foreground"
            data-testid="graph-load-more-error"
          >
            <span className="min-w-0 flex-1">
              Could not load the next graph page. Existing loaded nodes are
              unchanged.
            </span>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-10 shrink-0 px-3.5 text-ui-sm"
              data-testid="graph-load-more-retry"
              onClick={onLoadMore}
            >
              Retry page
            </Button>
          </div>
        ) : null}
        <div
          className="graph-hud-actions pointer-events-auto flex w-full flex-wrap items-center gap-1.5 sm:w-auto"
          data-testid="graph-hud-actions"
        >
          {isWeb || sphere3D ? null : <GraphControls className="w-fit" />}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 gap-1.5 px-3.5"
            data-testid="quick-capture-button"
            onClick={() => openCreate("self-observation")}
            aria-label="Quick capture a personal thought"
            title="Quick capture a personal thought"
          >
            <Feather className="size-4" strokeWidth={1.7} aria-hidden="true" />
            Capture
          </Button>
          {sphere3D ? null : (
            <Button
              type="button"
              variant={drawingActive ? "default" : "secondary"}
              size="sm"
              className="h-10 shrink-0 gap-1.5 px-3.5"
              data-testid="draw-self-string-button"
              aria-pressed={drawingActive}
              onClick={() => {
                const current = useGraphSelectionStore.getState().selection;
                startDrawing(current?.type === "node" ? current.entityId : null);
              }}
              aria-label="Draw a Self-String between two nodes"
              title="Draw a Self-String between two nodes"
            >
              <Link2 className="size-4" strokeWidth={1.7} aria-hidden="true" />
              Self-String
            </Button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 gap-1.5 px-3.5"
            data-testid="filters-button"
            onClick={() => setFilterSheetOpen(true)}
            aria-label={`Filter graph${filterCount > 0 ? ` (${filterCount} active)` : ""}`}
            title="Filter graph"
          >
            <Filter className="size-4" strokeWidth={1.7} aria-hidden="true" />
            Filters
            {filterCount > 0 ? (
              <Badge tone="solid" className="ml-0.5 px-1.5 py-0">
                {filterCount}
              </Badge>
            ) : null}
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 gap-1.5 px-3.5"
            data-testid="clusters-button"
            onClick={onOpenClusters}
            aria-label="Manage clusters"
            title="Manage clusters"
          >
            <Layers className="size-4" strokeWidth={1.7} aria-hidden="true" />
            Clusters
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 gap-1.5 px-3.5"
            data-testid="suggestions-button"
            onClick={onOpenSuggestions}
            aria-label="Open simulated suggestions"
            title="Open simulated suggestions"
          >
            <Sparkles className="size-4" strokeWidth={1.7} aria-hidden="true" />
            Suggestions
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-10 shrink-0 gap-1.5 px-3.5"
            data-testid="list-button"
            onClick={onOpenList}
            aria-label="Open accessible graph list"
            title="Open accessible graph list"
          >
            <List className="size-4" strokeWidth={1.7} aria-hidden="true" />
            List
          </Button>
          {isWeb || sphere3D ? null : (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-10 shrink-0 gap-1.5 px-3.5"
              onClick={() => setArrangeOpen(true)}
              aria-label="Arrange graph layout"
              title="Arrange graph layout"
            >
              <LayoutGrid className="size-4" strokeWidth={1.7} aria-hidden="true" />
              Arrange
            </Button>
          )}
        </div>
      </div>

      <Dialog open={arrangeOpen} onOpenChange={setArrangeOpen}>
        <DialogContent>
          <DialogTitle>Arrange graph layout</DialogTitle>
          <DialogDescription>
            This spaces every entity in the current view onto a clean grid. It
            replaces the saved positions for this view once you confirm; cancel
            leaves your current layout untouched.
          </DialogDescription>
          <div className="mt-7 flex flex-wrap justify-end gap-2.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setArrangeOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => {
                setArrangeOpen(false);
                canvasRef.current?.arrange();
              }}
            >
              Arrange layout
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ============================================================================
   View-specific contextual bars (Focus, Cluster, Sphere)
   ========================================================================== */

function PlaygroundViewBar({
  view,
  projected,
  clusters,
  onOpenClusters,
  onOpenFilters,
}: {
  view: GraphView;
  projected: ProjectedGraphView;
  clusters: readonly Cluster[];
  onOpenClusters: () => void;
  onOpenFilters: () => void;
}) {
  const focusDepth = useGraphViewStore((state) => state.focusDepth);
  const expandFocus = useGraphViewStore((state) => state.expandFocus);
  const setFocusDepth = useGraphViewStore((state) => state.setFocusDepth);
  const sphereExpandFormal = useGraphViewStore(
    (state) => state.sphereExpandFormal,
  );
  const setSphereExpandFormal = useGraphViewStore(
    (state) => state.setSphereExpandFormal,
  );
  const collapsedClusterIds = useGraphViewStore(
    (state) => state.collapsedClusterIds,
  );
  const filters = useGraphViewStore((state) => state.filters);
  const clearFilters = useGraphViewStore((state) => state.clearFilters);

  if (view === "canvas" || view === "web") return null;

  if (view === "sphere") {
    const selfCount = projected.snapshot.nodes.filter(
      (node) => node.kind === "self-observation",
    ).length;
    const formalCount = projected.snapshot.nodes.length - selfCount;
    return (
      <div
        className="glass-float pointer-events-none flex w-fit max-w-full flex-wrap items-center justify-center gap-2 justify-self-center self-center rounded-[12px] px-3.5 py-2.5 [&_button]:pointer-events-auto"
        role="region"
        aria-label="Personal Thinking Sphere view controls"
        data-testid="sphere-view-bar"
      >
        <div className="min-w-0">
          <p className="chapter-overline">Personal Thinking Sphere</p>
          <p className="text-ui-sm text-foreground">
            {selfCount} {selfCount === 1 ? "thought" : "thoughts"} · {formalCount}{" "}
            directly bridged {formalCount === 1 ? "observation" : "observations"}
          </p>
        </div>
        <Button
          type="button"
          variant={sphereExpandFormal ? "secondary" : "ghost"}
          size="sm"
          aria-pressed={sphereExpandFormal}
          data-testid="sphere-expand-toggle"
          onClick={() => setSphereExpandFormal(!sphereExpandFormal)}
        >
          {sphereExpandFormal
            ? "Hide one-hop formal context"
            : "Include one-hop formal context"}
        </Button>
      </div>
    );
  }

  if (view === "focus") {
    const root = projected.focusRootId
      ? projected.snapshot.nodes.find((node) => node.id === projected.focusRootId)
      : undefined;
    return (
      <div
        className="glass-float pointer-events-none absolute top-16 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-[12px] px-3.5 py-2.5 [&_button]:pointer-events-auto min-[1400px]:top-4"
        role="region"
        aria-label="Focus view controls"
        data-testid="focus-view-bar"
      >
        <div className="min-w-0">
          <p className="chapter-overline">
            Focus · {focusDepth}-hop neighbourhood
          </p>
          <p className="max-w-[320px] truncate text-ui-sm text-foreground">
            {root
              ? `Focused on ${root.title}`
              : "Choose an observation to focus on"}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          data-testid="focus-expand-button"
          disabled={!root || focusDepth >= 3}
          onClick={expandFocus}
        >
          Expand one hop
        </Button>
        {focusDepth > 1 ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFocusDepth(1)}
          >
            Reset to 1 hop
          </Button>
        ) : null}
      </div>
    );
  }

  const activeCollapsed = collapsedClusterIds.filter((id) =>
    clusters.some((cluster) => cluster.id === id),
  ).length;
  return (
    <div
      className="glass-float pointer-events-none absolute top-16 left-1/2 z-20 flex max-w-[calc(100%-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-[12px] px-3.5 py-2.5 [&_button]:pointer-events-auto min-[1400px]:top-4"
      role="region"
      aria-label="Cluster view controls"
      data-testid="cluster-view-bar"
    >
      <div className="min-w-0">
        <p className="chapter-overline">Cluster view</p>
        <p className="text-ui-sm text-foreground">
          {clusters.length} {clusters.length === 1 ? "cluster" : "clusters"}
          {activeCollapsed > 0
            ? ` · ${activeCollapsed} collapsed`
            : " · collapse hides members only"}
        </p>
      </div>
      {filters.clusterIds && filters.clusterIds.length > 0 ? (
        <Button type="button" variant="ghost" size="sm" onClick={clearFilters}>
          Clear filters
        </Button>
      ) : null}
      <Button
        type="button"
        variant="secondary"
        size="sm"
        data-testid="cluster-manage-button"
        onClick={onOpenClusters}
      >
        Manage clusters
      </Button>
      <Button type="button" variant="ghost" size="sm" onClick={onOpenFilters}>
        Filter by cluster
      </Button>
    </div>
  );
}

function PlaygroundQueryView() {
  const session = useApplicationSession();
  const shell = useShell();
  const view: GraphView = shell.view;
  const setView = shell.setView;
  const [sphereExperience] = useSphereExperience();
  const sphere3D = view === "sphere" && sphereExperience === "three-d";
  const { query, data, raw, clusters, view: projectedView } =
    usePlaygroundProjection(view);
  const {
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  } = query;
  const selection = useGraphSelectionStore((state) => state.selection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);
  const focusRequest = useKnowledgeEditorStore((state) => state.focusRequest);
  const clearFocusRequest = useKnowledgeEditorStore(
    (state) => state.clearFocusRequest,
  );
  const ensureScope = useGraphViewStore((state) => state.ensureScope);
  const filterSheetOpen = useGraphViewStore((state) => state.filterSheetOpen);
  const setFilterSheetOpen = useGraphViewStore(
    (state) => state.setFilterSheetOpen,
  );
  const collapsedClusterIds = useGraphViewStore(
    (state) => state.collapsedClusterIds,
  );
  const setCollapsedClusterIds = useGraphViewStore(
    (state) => state.setCollapsedClusterIds,
  );
  const filters = useGraphViewStore((state) => state.filters);
  const setFilters = useGraphViewStore((state) => state.setFilters);
  const clearFilters = useGraphViewStore((state) => state.clearFilters);
  const drawingActive = useGraphDrawStore((state) => state.active);
  const drawSourceId = useGraphDrawStore((state) => state.sourceId);
  const drawTargetId = useGraphDrawStore((state) => state.targetId);
  const cancelDrawing = useGraphDrawStore((state) => state.cancelDrawing);
  const [panel, setPanel] = React.useState<
    "clusters" | "suggestions" | "list" | null
  >(null);

  const scopeKey = graphPreferencesScope(session.workspaceId, session.userId);

  React.useEffect(() => {
    ensureScope(scopeKey);
  }, [ensureScope, scopeKey]);

  // Drop references to deleted clusters from persisted collapse/filter state.
  React.useEffect(() => {
    if (!clusters.data) return;
    const known = new Set(clusters.data.map((cluster) => cluster.id));
    const nextCollapsed = collapsedClusterIds.filter((id) => known.has(id));
    if (nextCollapsed.length !== collapsedClusterIds.length) {
      setCollapsedClusterIds(nextCollapsed);
    }
    const clusterFilterIds = filters.clusterIds ?? [];
    const nextFilterIds = clusterFilterIds.filter((id) => known.has(id));
    if (nextFilterIds.length !== clusterFilterIds.length) {
      setFilters({ ...filters, clusterIds: nextFilterIds });
    }
  }, [
    clusters.data,
    collapsedClusterIds,
    filters,
    setCollapsedClusterIds,
    setFilters,
  ]);

  // Selection invalidation uses the actual projected destination view: hidden
  // or filtered entities never remain as invisible interaction state. Canvas
  // and Web both read the canonical Canvas snapshot, so bounded pages load
  // until the target appears in either view.
  React.useEffect(() => {
    if (!data || !selection) return;
    const selectedId =
      selection.type === "node"
        ? selection.entityId
        : selection.relationshipId;
    const loadedInRaw =
      selection.type === "node"
        ? Boolean(raw?.snapshot.nodes.some((node) => node.id === selectedId))
        : Boolean(
            raw?.snapshot.relationships.some((link) => link.id === selectedId),
          );
    if (!loadedInRaw) {
      if (focusRequest?.entityId === selectedId) {
        if (
          (view === "canvas" || view === "web") &&
          hasNextPage &&
          !isFetchingNextPage &&
          !isFetchNextPageError
        ) {
          fetchNextPage();
        }
        return;
      }
      clearSelection();
      return;
    }
    const exists =
      selection.type === "node"
        ? data.snapshot.nodes.some((node) => node.id === selection.entityId)
        : data.snapshot.relationships.some(
            (link) => link.id === selection.relationshipId,
          );
    if (!exists) clearSelection();
  }, [
    data,
    raw,
    selection,
    clearSelection,
    focusRequest,
    view,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ]);

  // A draw draft must not silently keep hidden endpoints after view/filter change.
  React.useEffect(() => {
    if (!drawingActive || !data) return;
    const visible = new Set(data.snapshot.nodes.map((node) => node.id));
    if (
      (drawSourceId && !visible.has(drawSourceId)) ||
      (drawTargetId && !visible.has(drawTargetId))
    ) {
      cancelDrawing();
    }
  }, [drawingActive, drawSourceId, drawTargetId, data, cancelDrawing]);

  // Command palette selection/focus: if the requested entity belongs to the
  // graph but is excluded by the current lens, switch to Canvas. For authorized
  // search results outside the loaded bounded page, incrementally load pages
  // until the canonical entity is located (or pagination ends). Web reads the
  // same snapshot, so it also loads bounded pages instead of leaving the view.
  React.useEffect(() => {
    if (!focusRequest || !raw) return;
    const requestedId = focusRequest.entityId;
    const inRawNode = raw.snapshot.nodes.some(
      (node) => node.id === requestedId,
    );
    const inRawRelationship = raw.snapshot.relationships.some(
      (link) => link.id === requestedId,
    );
    const inRaw = inRawNode || inRawRelationship;
    const canPage = view === "canvas" || view === "web";
    if (!inRaw) {
      if (!canPage) {
        setView("canvas");
        return;
      }
      if (hasNextPage) {
        if (!isFetchingNextPage && !isFetchNextPageError) {
          fetchNextPage();
        }
        return;
      }
      clearFocusRequest(focusRequest.token);
      return;
    }
    if (!canPage) {
      const visible = inRawRelationship
        ? data?.snapshot.relationships.some((link) => link.id === requestedId)
        : data?.snapshot.nodes.some((node) => node.id === requestedId);
      if (!visible) setView("canvas");
      return;
    }
    if (inRawRelationship) {
      clearFocusRequest(focusRequest.token);
      return;
    }
    if (
      data &&
      !data.snapshot.nodes.some((node) => node.id === requestedId)
    ) {
      // Loaded but excluded by the active filter/lens.
      clearFocusRequest(focusRequest.token);
    }
  }, [
    focusRequest,
    raw,
    data,
    view,
    setView,
    clearFocusRequest,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
  ]);

  const elements = React.useMemo(
    () =>
      data && view !== "web" ? toFlowElements(data.snapshot, data.projection) : null,
    [data, view],
  );

  let content: React.ReactNode;
  if (query.isPending) {
    content = <CanvasStatus loading message="Loading the demo graph…" />;
  } else if (query.isError && !data) {
    content = (
      <CanvasStatus
        loading={false}
        message={toUserMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (data && (view === "web" || elements)) {
    const { snapshot, projection } = data;
    const loadedNodes = raw?.snapshot.nodes.length ?? 0;
    const loadedRelationships = raw?.snapshot.relationships.length ?? 0;
    const totalNodes = raw?.snapshot.counts.nodes ?? 0;
    const totalRelationships =
      raw?.snapshot.counts.relationships ?? 0;
    const filtersActive = activeGraphFilterCount(filters) > 0;
    content = (
      <div className="relative h-full w-full">
        <PlaygroundSurface
          key={`${session.workspaceId}:${snapshot.layout.id}`}
          view={view}
          nodes={elements?.nodes ?? EMPTY_FLOW_NODES}
          edges={elements?.edges ?? EMPTY_FLOW_EDGES}
          webNodes={projection.nodes}
          webEdges={projection.edges}
          nodeCount={projection.nodes.length}
          relationshipCount={snapshot.counts.relationships}
          pageInfo={raw?.snapshot.page}
          loadedCounts={{
            nodes: loadedNodes,
            relationships: loadedRelationships,
          }}
          totalCounts={{
            nodes: totalNodes,
            relationships: totalRelationships,
          }}
          hasNextPage={query.hasNextPage}
          isFetchingNextPage={query.isFetchingNextPage}
          isFetchNextPageError={query.isFetchNextPageError}
          onLoadMore={query.fetchNextPage}
          viewport={snapshot.layout.viewport}
          onOpenClusters={() => setPanel("clusters")}
          onOpenSuggestions={() => setPanel("suggestions")}
          onOpenList={() => setPanel("list")}
        />
        {projection.nodes.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex flex-col items-center justify-center gap-4">
            <p className="glass-float max-w-[calc(100%-2rem)] rounded-[10px] px-4 py-2 text-center text-ui-sm text-muted-foreground">
              {totalNodes === 0
                ? "This workspace is empty. Nothing is re-seeded automatically."
                : view === "sphere"
                  ? "Capture a thought to begin your Personal Thinking Sphere."
                  : filtersActive
                    ? "No observations match these filters."
                    : view === "web"
                      ? "Nothing is visible in this web."
                      : "Nothing is visible in this view."}
            </p>
            <div className="pointer-events-auto flex flex-wrap justify-center gap-2">
              {totalNodes === 0 ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => openCreate()}
                >
                  <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                  Create the first observation
                </Button>
              ) : null}
              {view === "sphere" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  data-testid="empty-sphere-capture"
                  onClick={() => openCreate("self-observation")}
                >
                  <Feather className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  Capture a thought
                </Button>
              ) : null}
              {filtersActive ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  Clear filters
                </Button>
              ) : null}
              {view === "focus" ? (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setPanel("list")}
                >
                  <List className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  Choose a focus node
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div
      className="relative h-full w-full"
      data-testid="playground-canvas"
      data-view={view}
    >
      {content}
      {!["sphere", "web"].includes(view) &&
      projectedView &&
      !query.isPending &&
      !query.isError ? (
        <PlaygroundViewBar
          view={view}
          projected={projectedView}
          clusters={clusters.data ?? []}
          onOpenClusters={() => setPanel("clusters")}
          onOpenFilters={() => setFilterSheetOpen(true)}
        />
      ) : null}
      <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 flex flex-col items-start gap-3 sm:top-4 sm:right-4 sm:left-4 min-[1400px]:grid min-[1400px]:grid-cols-[300px_minmax(0,1fr)] min-[1400px]:items-start">
        <div className="w-full max-w-[300px]">
          <DemoDataControls />
        </div>
        {view === "sphere" && projectedView && !query.isPending && !query.isError ? (
          <PlaygroundViewBar
            view={view}
            projected={projectedView}
            clusters={clusters.data ?? []}
            onOpenClusters={() => setPanel("clusters")}
            onOpenFilters={() => setFilterSheetOpen(true)}
          />
        ) : null}
      </div>

      {data && view !== "web" && !sphere3D ? (
        <SelfStringDrawLayer nodes={data.projection.nodes} />
      ) : null}

      <GraphFilterSheet
        open={filterSheetOpen}
        onOpenChange={setFilterSheetOpen}
        nodes={raw?.snapshot.nodes ?? []}
        clusters={clusters.data ?? []}
        projectedNodeCount={data?.projection.nodes.length ?? 0}
        totalNodeCount={projectedView?.totalCounts.nodes ?? raw?.snapshot.nodes.length ?? 0}
        projectedRelationshipCount={data?.snapshot.counts.relationships ?? 0}
        totalRelationshipCount={
          projectedView?.totalCounts.relationships ??
          raw?.snapshot.counts.relationships ??
          0
        }
      />
      <ClustersSheet
        open={panel === "clusters"}
        onOpenChange={(open) => setPanel(open ? "clusters" : null)}
        nodes={raw?.snapshot.nodes ?? []}
      />
      <SuggestionsSheet
        open={panel === "suggestions"}
        onOpenChange={(open) => setPanel(open ? "suggestions" : null)}
        nodes={raw?.snapshot.nodes ?? []}
      />
      <GraphEntityListSheet
        open={panel === "list"}
        onOpenChange={(open) => setPanel(open ? "list" : null)}
        projection={data?.projection ?? null}
        selection={selection}
      />
    </div>
  );
}

export function PlaygroundCanvas() {
  return (
    <ReactFlowProvider>
      <PlaygroundQueryView />
    </ReactFlowProvider>
  );
}
