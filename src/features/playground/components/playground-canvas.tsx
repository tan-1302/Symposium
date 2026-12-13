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

import type { GraphSelection } from "@/domain/graph";
import { buildGraphProjection, getGraphCounts } from "@/domain/graph-projection";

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
import { syntheticGraphRepository } from "@/features/playground/data/graph-repository";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";

const dataset = syntheticGraphRepository.loadDataset();
const projection = buildGraphProjection(dataset);
const flowElements = toFlowElements(dataset, projection);
const counts = getGraphCounts(projection);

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

function CanvasLegend() {
  return (
    <div
      role="note"
      aria-label="Graph legend"
      className="glass pointer-events-none absolute top-3 left-3 z-10 hidden rounded-xl px-2.5 py-2 md:block"
    >
      <p className="label-mono text-subtle-foreground">Legend</p>
      <ul className="mt-1.5 space-y-1 text-[11px] leading-tight text-muted-foreground">
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2.5 w-5 shrink-0 rounded-[2px] border border-hairline-strong bg-surface"
          />
          Observation
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2.5 w-5 shrink-0 rounded-full border border-dashed border-hairline-strong bg-surface"
          />
          Self-observation
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-px w-5 shrink-0 bg-hairline-strong"
          />
          Connection
        </li>
        <li className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className="h-px w-5 shrink-0 border-t border-dashed border-hairline-strong"
          />
          Self-string
        </li>
      </ul>
    </div>
  );
}

function PlaygroundSurface() {
  const [nodes, setNodes, onNodesChange] = useNodesState<KnowledgeFlowNode>([
    ...flowElements.nodes,
  ]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<RelationshipFlowEdge>([
    ...flowElements.edges,
  ]);

  const { fitView } = useReactFlow();
  const setSelection = useGraphSelectionStore((state) => state.setSelection);
  const clearSelection = useGraphSelectionStore(
    (state) => state.clearSelection,
  );

  /**
   * Clears both React Flow's internal selection flags and the inspector store,
   * so Escape never leaves a highlighted node on the canvas.
   */
  const clearGraphSelection = React.useCallback(() => {
    setNodes((current) =>
      current.some((node) => node.selected)
        ? current.map((node) =>
            node.selected ? { ...node, selected: false } : node,
          )
        : current,
    );
    setEdges((current) =>
      current.some((edge) => edge.selected)
        ? current.map((edge) =>
            edge.selected ? { ...edge, selected: false } : edge,
          )
        : current,
    );
    clearSelection();
  }, [clearSelection, setEdges, setNodes]);


  const handleSelectionChange =
    React.useCallback<OnSelectionChangeFunc<KnowledgeFlowNode, RelationshipFlowEdge>>(
      ({ nodes: selectedNodes, edges: selectedEdges }) => {
        if (selectedNodes.length === 1 && selectedEdges.length === 0) {
          const entity = selectedNodes[0].data.entity;
          setSelection({
            type: "node",
            entityId: entity.id,
            entityKind: entity.kind,
          } satisfies GraphSelection);
          return;
        }

        if (selectedEdges.length === 1 && selectedNodes.length === 0) {
          const relationship = selectedEdges[0].data?.relationship;
          if (relationship) {
            setSelection({
              type: "edge",
              relationshipId: relationship.id,
              relationshipKind: relationship.kind,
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
      if (event.defaultPrevented) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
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

  // Selection belongs to the Playground; leaving the route must not leave a
  // stale entity in the inspector.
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
        <Background
          variant={BackgroundVariant.Dots}
          gap={24}
          size={1}
          color="oklch(0.3 0 0 / 45%)"
        />

        <MiniMap
          ariaLabel="Graph minimap"
          position="bottom-right"
          pannable
          zoomable
          nodeColor={(node) =>
            node.selected ? "oklch(0.88 0 0)" : "oklch(0.44 0 0)"
          }
          maskColor="oklch(0 0 0 / 45%)"
          style={{
            width: 160,
            height: 104,
            marginBottom: 22,
            marginRight: 6,
          }}
        />
      </ReactFlow>

      <CanvasLegend />

      <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex flex-col items-start gap-2">
        <p
          aria-live="polite"
          aria-label="Graph counts"
          className="glass numeric rounded-full px-2.5 py-1 text-[11px] text-muted-foreground"
        >
          {counts.nodeCount} nodes · {counts.edgeCount} edges
        </p>
        <GraphControls />
      </div>
    </div>
  );
}

/**
 * Interactive Playground canvas: React Flow owns pan, zoom, drag and selection;
 * Zustand mirrors the single inspected entity for the shell inspector.
 */
export function PlaygroundCanvas() {
  return (
    <div className="h-full w-full">
      <ReactFlowProvider>
        <PlaygroundSurface />
      </ReactFlowProvider>
    </div>
  );
}


