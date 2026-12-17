"use client";

import "@xyflow/react/dist/style.css";

import * as React from "react";
import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type OnSelectionChangeFunc,
} from "@xyflow/react";
import { AlertTriangle, LayoutGrid, LoaderCircle, Plus } from "lucide-react";

import { toUserMessage } from "@/domain/contracts";
import type {
  GraphNode,
  GraphSelection,
  GraphSnapshot,
  GraphViewKey,
} from "@/domain/graph";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { useApplicationSession } from "@/application/runtime/application-provider";
import { DemoDataControls } from "@/features/demo/components/demo-data-controls";
import {
  toFlowElements,
  type KnowledgeFlowNode,
  type RelationshipFlowEdge,
} from "@/features/playground/adapters/flow-adapter";
import { flowElementsSignature } from "@/features/playground/adapters/flow-sync";
import { GraphControls } from "@/features/playground/components/graph-controls";
import {
  edgeTypes,
  nodeTypes,
} from "@/features/playground/components/graph-component-registry";
import { computeArrangedPositions } from "@/features/playground/layout/auto-layout";
import { useLayoutPersistence } from "@/features/playground/queries/use-layout-persistence";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { useShell } from "@/features/shell/shell-provider";
import { useTheme } from "@/features/theme/theme-provider";

const FIT_OPTIONS = { padding: 0.16, duration: 300, maxZoom: 1 } as const;
const VIEWPORT_SAVE_DELAY = 400;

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
    left.status === right.status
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
      <div className="glass-inset w-full max-w-md rounded-2xl px-6 py-8 text-center">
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
          className="mt-3.5 text-ui text-foreground"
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

function PlaygroundSurface({
  view,
  nodes: initialNodes,
  edges: initialEdges,
  nodeCount,
  relationshipCount,
  viewport,
}: {
  view: GraphViewKey;
  nodes: KnowledgeFlowNode[];
  edges: RelationshipFlowEdge[];
  nodeCount: number;
  relationshipCount: number;
  viewport: GraphSnapshot["layout"]["viewport"];
}) {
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
            initialSelection.relationshipId === edge.id
              ? { ...edge, selected: true }
              : edge,
          ),
        [initialEdges, initialSelection],
      ),
    );
  const { fitView } = useReactFlow();
  const { scheme } = useTheme();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const focusRequest = useKnowledgeEditorStore((state) => state.focusRequest);
  const clearFocusRequest = useKnowledgeEditorStore(
    (state) => state.clearFocusRequest,
  );
  const { savePositions, saveViewport, failure, retry } =
    useLayoutPersistence(view);
  const [arrangeOpen, setArrangeOpen] = React.useState(false);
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
      const selected = new Map(
        current.map((edge) => [edge.id, Boolean(edge.selected)]),
      );
      return initialEdges.map((edge) => ({
        ...edge,
        selected: selected.get(edge.id) ?? false,
      }));
    });
  }, [signature, initialNodes, initialEdges, setEdges, setNodes]);

  const arrangeLayout = React.useCallback(() => {
    const positions = computeArrangedPositions(nodes.map((node) => node.id));
    userMoved.current = false;
    setNodes((current) =>
      current.map((node) => {
        const next = positions[node.id];
        return next ? { ...node, position: next } : node;
      }),
    );
    setArrangeOpen(false);
    void savePositions(
      Object.entries(positions).map(([observationId, position]) => ({
        observationId,
        x: position.x,
        y: position.y,
      })),
    );
    window.requestAnimationFrame(() => fitView(FIT_OPTIONS));
  }, [fitView, nodes, savePositions, setNodes]);

  const clearGraphSelection = React.useCallback(() => {
    setNodes((current) =>
      current.map((node) =>
        node.selected ? { ...node, selected: false } : node,
      ),
    );
    setEdges((current) =>
      current.map((edge) =>
        edge.selected ? { ...edge, selected: false } : edge,
      ),
    );
    clearSelection();
  }, [clearSelection, setEdges, setNodes]);

  const handleSelectionChange =
    React.useCallback<OnSelectionChangeFunc<KnowledgeFlowNode, RelationshipFlowEdge>>(
      ({ nodes: selectedNodes, edges: selectedEdges }) => {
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

  React.useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey)
        return;
      if (isTypingTarget(event.target)) return;
      if (event.key === "Escape") {
        clearGraphSelection();
        return;
      }
      if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        fitView(FIT_OPTIONS);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [clearGraphSelection, fitView]);

  React.useEffect(() => () => clearSelection(), [clearSelection]);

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
      className="relative h-full w-full"
      onPointerDownCapture={markUserViewportChange}
      onWheelCapture={() => {
        userMoved.current = true;
      }}
    >
      <ReactFlow<KnowledgeFlowNode, RelationshipFlowEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleSelectionChange}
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
        className="bg-canvas"
      >
        <Background variant={BackgroundVariant.Dots} gap={28} size={1.6} />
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

      <div className="pointer-events-none absolute bottom-4 left-4 z-10 flex w-[380px] flex-col items-start gap-2.5">
        <p
          aria-live="polite"
          aria-label="Graph counts"
          className="glass-float numeric w-fit rounded-full px-4 py-2 text-ui-sm text-muted-foreground"
        >
          {nodeCount} nodes · {relationshipCount} relationships
        </p>
        {failure ? (
          <div
            role="alert"
            className="glass-floating pointer-events-auto flex w-fit max-w-[380px] items-center gap-3 rounded-2xl px-4 py-3 text-ui-sm text-foreground"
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
        <div className="pointer-events-auto flex flex-wrap items-center gap-2">
          <GraphControls className="w-fit" />
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-12 gap-2 px-4"
            onClick={() => setArrangeOpen(true)}
            aria-label="Arrange graph layout"
            title="Arrange graph layout"
          >
            <LayoutGrid className="size-5" strokeWidth={1.7} aria-hidden="true" />
            Arrange
          </Button>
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
              variant="secondary"
              size="sm"
              onClick={arrangeLayout}
            >
              Arrange layout
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function PlaygroundQueryView() {
  const session = useApplicationSession();
  const view = useShell().view as GraphViewKey;
  const query = usePlaygroundGraph(view);
  const selection = useGraphSelectionStore((state) => state.selection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);

  React.useEffect(() => {
    if (!query.data || !selection) return;
    const exists =
      selection.type === "node"
        ? query.data.snapshot.nodes.some(
            (node) => node.id === selection.entityId,
          )
        : query.data.snapshot.relationships.some(
            (link) => link.id === selection.relationshipId,
          );
    if (!exists) clearSelection();
  }, [query.data, selection, clearSelection]);

  const elements = React.useMemo(
    () =>
      query.data
        ? toFlowElements(query.data.snapshot, query.data.projection)
        : null,
    [query.data],
  );

  let content: React.ReactNode;
  if (query.isPending) {
    content = <CanvasStatus loading message="Loading the demo graph…" />;
  } else if (query.isError) {
    content = (
      <CanvasStatus
        loading={false}
        message={toUserMessage(query.error)}
        onRetry={() => void query.refetch()}
      />
    );
  } else if (elements) {
    const { snapshot, projection } = query.data;
    content = (
      <div className="relative h-full w-full">
        <PlaygroundSurface
          key={`${session.workspaceId}:${snapshot.layout.id}`}
          view={view}
          nodes={elements.nodes}
          edges={elements.edges}
          nodeCount={projection.nodes.length}
          relationshipCount={snapshot.counts.relationships}
          viewport={snapshot.layout.viewport}
        />
        {projection.nodes.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-4">
            <p className="glass-float rounded-full px-4 py-2 text-ui-sm text-muted-foreground">
              This workspace is empty. Nothing is re-seeded automatically.
            </p>
            <div className="pointer-events-auto">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => openCreate()}
              >
                <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                Create the first observation
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {content}
      <div className="pointer-events-none absolute top-4 left-4 z-20 w-[320px]">
        <DemoDataControls />
      </div>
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


