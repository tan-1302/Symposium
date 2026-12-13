"use client";

import type { EdgeTypes, NodeTypes } from "@xyflow/react";

import { ConnectionEdge } from "@/features/playground/components/connection-edge";
import { ObservationNode } from "@/features/playground/components/observation-node";
import { SelfObservationNode } from "@/features/playground/components/self-observation-node";
import { SelfStringEdge } from "@/features/playground/components/self-string-edge";

/**
 * Stable renderer registries. They are module constants so React Flow does not
 * remount every node and edge on each canvas render.
 */
export const nodeTypes = {
  observation: ObservationNode,
  "self-observation": SelfObservationNode,
} satisfies NodeTypes;

export const edgeTypes = {
  connection: ConnectionEdge,
  "self-string": SelfStringEdge,
} satisfies EdgeTypes;
