"use client";

import * as React from "react";
import dynamic from "next/dynamic";

import type { GraphEdge, GraphNode, GraphSelection } from "@/domain/graph";
import { PlaygroundBackground } from "@/features/playground/components/playground-background";
import { fallbackToClassicSphere } from "@/features/playground/state/sphere-3d-store";

const Sphere3DScene = dynamic(
  () => import("@/features/playground/three/sphere-3d-scene"),
  {
    ssr: false,
    loading: () => (
      <div
        className="relative z-10 flex h-full w-full items-center justify-center overflow-hidden"
        data-testid="sphere3d-loading"
      >
        <PlaygroundBackground />
        <p className="glass-float relative z-10 rounded-[10px] px-4 py-2 text-caption text-muted-foreground">
          Loading the experimental 3D Sphere…
        </p>
      </div>
    ),
  },
);

let cachedWebGLSupport: boolean | null = null;

function supportsWebGL(): boolean {
  if (cachedWebGLSupport !== null) return cachedWebGLSupport;
  if (typeof window === "undefined" || typeof document === "undefined") return false;
  try {
    const probe = document.createElement("canvas");
    const context =
      probe.getContext("webgl2") ??
      probe.getContext("webgl") ??
      probe.getContext("experimental-webgl");
    cachedWebGLSupport = Boolean(context);
  } catch {
    cachedWebGLSupport = false;
  }
  return cachedWebGLSupport;
}

interface BoundaryProps {
  onError: (reason: string) => void;
  children: React.ReactNode;
}

class Sphere3DBoundary extends React.Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: unknown): void {
    this.props.onError(
      error instanceof Error && error.message
        ? `Experimental 3D renderer error: ${error.message}`
        : "The experimental 3D renderer failed to initialise",
    );
  }

  render(): React.ReactNode {
    if (this.state.failed) {
      return (
        <div
          className="relative z-10 flex h-full w-full items-center justify-center overflow-hidden"
          data-testid="sphere3d-fallback"
        >
          <PlaygroundBackground />
          <p className="glass-float relative z-10 max-w-[320px] rounded-[10px] px-4 py-2 text-center text-caption text-muted-foreground">
            The experimental 3D Sphere could not start. Returning to the
            existing Sphere…
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

export interface Sphere3DSurfaceProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  selection: GraphSelection | null;
  onSelectNode: (node: GraphNode | null) => void;
}

/**
 * Lazy boundary for the experimental genuine 3D Sphere. WebGL availability is
 * verified before the Three.js chunk is requested; any initialisation error,
 * render failure or context loss falls back to the existing Sphere and reports
 * the reason through the shared store.
 */
export function Sphere3DSurface({
  nodes,
  edges,
  selection,
  onSelectNode,
}: Sphere3DSurfaceProps) {
  const [webglMissing] = React.useState<boolean>(
    () => typeof window !== "undefined" && !supportsWebGL(),
  );

  const handleUnavailable = React.useCallback((reason: string) => {
    cachedWebGLSupport = null;
    fallbackToClassicSphere(
      `Experimental 3D Sphere is unavailable: ${reason}. The existing Sphere remains active.`,
    );
  }, []);

  React.useEffect(() => {
    if (!webglMissing) return;
    handleUnavailable("WebGL is not supported in this browser");
  }, [handleUnavailable, webglMissing]);

  if (webglMissing) {
    return (
      <div
        className="relative z-10 flex h-full w-full items-center justify-center overflow-hidden"
        data-testid="sphere3d-fallback"
      >
        <PlaygroundBackground />
        <p className="glass-float relative z-10 max-w-[320px] rounded-[10px] px-4 py-2 text-center text-caption text-muted-foreground">
          WebGL is not available on this device. Returning to the existing
          Sphere…
        </p>
      </div>
    );
  }

  return (
    <Sphere3DBoundary onError={handleUnavailable}>
      <Sphere3DScene
        nodes={nodes}
        edges={edges}
        selection={selection}
        onSelectNode={onSelectNode}
        onUnavailable={handleUnavailable}
      />
    </Sphere3DBoundary>
  );
}
