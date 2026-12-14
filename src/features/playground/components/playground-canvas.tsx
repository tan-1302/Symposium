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
import { AlertTriangle, LoaderCircle } from "lucide-react";

import { toUserMessage } from "@/domain/contracts";
import type { GraphSelection } from "@/domain/graph";

import { Button } from "@/components/ui/button";
import { useApplicationSession } from "@/application/runtime/application-provider";
import { DemoDataControls } from "@/features/demo/components/demo-data-controls";
import {
  toFlowElements,
  type KnowledgeFlowNode,
  type RelationshipFlowEdge,
} from "@/features/playground/adapters/flow-adapter";
import { GraphControls } from "@/features/playground/components/graph-controls";
import {
  edgeTypes,
  nodeTypes,
} from "@/features/playground/components/graph-component-registry";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

const FIT_OPTIONS = { padding: 0.18, duration: 260, maxZoom: 1.1 } as const;

function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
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
      <div className="glass-inset w-full max-w-sm rounded-xl px-5 py-6 text-center">
        {loading ? (
          <LoaderCircle
            aria-hidden="true"
            className="mx-auto size-5 animate-spin text-subtle-foreground motion-reduce:animate-none"
          />
        ) : (
          <AlertTriangle
            aria-hidden="true"
            className="mx-auto size-5 text-muted-foreground"
          />
        )}
        <p
          role={loading ? "status" : "alert"}
          className="mt-3 text-[13px] text-foreground"
        >
          {message}
        </p>
        {onRetry ? (
          <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
            Retry
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function PlaygroundSurface({
  nodes: initialNodes,
  edges: initialEdges,
  nodeCount,
  edgeCount,
}: {
  nodes: KnowledgeFlowNode[];
  edges: RelationshipFlowEdge[];
  nodeCount: number;
  edgeCount: number;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<KnowledgeFlowNode>(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RelationshipFlowEdge>(initialEdges);
  const { fitView } = useReactFlow();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const clearSelection = useGraphSelectionStore((state) => state.clearSelection);

  const clearGraphSelection = React.useCallback(() => {
    setNodes((current) => current.map((node) => (node.selected ? { ...node, selected: false } : node)));
    setEdges((current) => current.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)));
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
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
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

  return (
    <div className="relative h-full w-full">
      <ReactFlow<KnowledgeFlowNode, RelationshipFlowEdge>
        nodes={nodes}
        edges={edges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleSelectionChange}
        onPaneClick={clearSelection}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        fitView
        fitViewOptions={FIT_OPTIONS}
        colorMode="dark"
        minZoom={0.2}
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
        <Background variant={BackgroundVariant.Dots} gap={24} size={1} color="oklch(0.3 0 0 / 45%)" />
        <MiniMap
          ariaLabel="Graph minimap"
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(node) => (node.selected ? "oklch(0.88 0 0)" : "oklch(0.44 0 0)")}
          maskColor="oklch(0 0 0 / 45%)"
          style={{ width: 160, height: 104, marginBottom: 22, marginRight: 6 }}
        />
      </ReactFlow>

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex w-[260px] flex-col items-stretch gap-2">
        <p
          aria-live="polite"
          aria-label="Graph counts"
          className="glass numeric w-fit rounded-full px-2.5 py-1 text-[11px] text-muted-foreground"
        >
          {nodeCount} nodes · {edgeCount} edges
        </p>
        <GraphControls className="w-fit" />
      </div>
    </div>
  );
}

function PlaygroundQueryView() {
  const query = usePlaygroundGraph();
  const session = useApplicationSession();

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
  } else {
    const { snapshot, projection } = query.data;
    const elements = toFlowElements(snapshot, projection);
    content = (
      <div className="relative h-full w-full">
        <PlaygroundSurface
          key={`${session.workspaceId}:${snapshot.layout.id}:${snapshot.layout.version}`}
          nodes={elements.nodes}
          edges={elements.edges}
          nodeCount={projection.nodes.length}
          edgeCount={projection.edges.length}
        />
        {projection.nodes.length === 0 ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <p className="glass rounded-full px-3 py-1.5 text-[12px] text-muted-foreground">
              This demo workspace is empty.
            </p>
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      {content}
      <div className="pointer-events-none absolute top-3 left-3 z-20 w-[260px]">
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
