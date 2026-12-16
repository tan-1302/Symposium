"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * Fixed decimal precision for every computed SVG coordinate.
 * `Math.cos`/`Math.sin` can differ in the last binary digit between the Node.js
 * renderer and the browser engine, which produced different SSR and hydration
 * markup. Rounding computed geometry to a fixed precision keeps the initial SVG
 * identical on both sides; 0.001 user units is far below a visible pixel.
 */
export const SPHERE_COORDINATE_PRECISION = 3;

/** Rounds a computed SVG coordinate to the fixed rendering precision. */
export function normalizeSphereCoordinate(value: number): number {
  const rounded = Number(value.toFixed(SPHERE_COORDINATE_PRECISION));
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface OrbitNode {
  readonly x: number;
  readonly y: number;
  readonly radius: number;
  readonly muted?: boolean;
  readonly pulse?: boolean;
}

interface OrbitDefinition {
  readonly key: string;
  readonly tilt: number;
  readonly rx: number;
  readonly ry: number;
  readonly angles: readonly number[];
  readonly muted?: readonly number[];
  readonly pulse?: number;
}

const ORBITS: readonly OrbitDefinition[] = [
  {
    key: "a",
    tilt: 16,
    rx: 252,
    ry: 92,
    angles: [8, 66, 128, 196, 252, 318],
    pulse: 1,
  },
  {
    key: "b",
    tilt: -58,
    rx: 206,
    ry: 138,
    angles: [24, 94, 168, 242, 312],
    muted: [2],
    pulse: 3,
  },
  {
    key: "c",
    tilt: -30,
    rx: 160,
    ry: 154,
    angles: [0, 72, 144, 216, 288],
    muted: [1, 3],
  },
];

const CENTER = 300;

function orbitPoint(rx: number, ry: number, angle: number): OrbitNode {
  const radians = (angle * Math.PI) / 180;
  return {
    x: normalizeSphereCoordinate(CENTER + Math.cos(radians) * rx),
    y: normalizeSphereCoordinate(CENTER + Math.sin(radians) * ry),
    radius: 4.5,
  };
}

const ORBIT_NODES = ORBITS.map((orbit) => {
  const normalized: OrbitDefinition = {
    ...orbit,
    tilt: normalizeSphereCoordinate(orbit.tilt),
    rx: normalizeSphereCoordinate(orbit.rx),
    ry: normalizeSphereCoordinate(orbit.ry),
  };
  const nodes = normalized.angles.map((angle, index) => ({
    ...orbitPoint(normalized.rx, normalized.ry, angle),
    radius: index % 3 === 0 ? 5.5 : 4,
    muted: normalized.muted?.includes(index) ?? false,
    pulse: normalized.pulse === index,
  }));
  return { orbit: normalized, nodes };
});

const CORE_LINKS = [
  [CENTER, CENTER, 398, 238],
  [CENTER, CENTER, 187, 328],
  [CENTER, CENTER, 352, 436],
  [CENTER, CENTER, 150, 214],
] as const;

interface KnowledgeSphereProps {
  className?: string;
  /** Decorative instances are hidden from assistive technology. */
  decorative?: boolean;
}

/**
 * Original procedural knowledge sphere: three tilted orbital constellations
 * rotating slowly around a bright core. Pure SVG + CSS transforms, no canvas
 * loop, no fake loading state. Animation pauses offscreen or when the tab is
 * hidden and is disabled under prefers-reduced-motion.
 */
export function KnowledgeSphere({
  className,
  decorative = false,
}: KnowledgeSphereProps) {
  const ref = React.useRef<SVGSVGElement>(null);
  const [paused, setPaused] = React.useState(false);

  React.useEffect(() => {
    const element = ref.current;
    if (!element) return;

    // Pause/visibility updates begin only after hydration inside this effect;
    // the initial `data-paused="false"` attribute is identical on server and
    // client, so the first render never differs.
    let intersecting = true;

    const sync = () => setPaused(document.hidden || !intersecting);

    const observer =
      typeof IntersectionObserver === "undefined"
        ? null
        : new IntersectionObserver(
            (entries) => {
              intersecting = entries.some((entry) => entry.isIntersecting);
              sync();
            },
            { threshold: 0.02 },
          );
    observer?.observe(element);

    document.addEventListener("visibilitychange", sync);
    sync();

    return () => {
      observer?.disconnect();
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  return (
    <div
      className={cn("relative", className)}
      style={{
        transform: "translate3d(0, var(--parallax-y, 0px), 0)",
      }}
    >
      <svg
        ref={ref}
        viewBox="0 0 600 600"
        className="knowledge-sphere h-full w-full overflow-visible"
        data-paused={paused}
        role={decorative ? "presentation" : "img"}
        aria-hidden={decorative || undefined}
        aria-label={
          decorative ? undefined : "Interconnected orbital knowledge sphere"
        }
      >
        <g className="sphere-static">
          <circle className="sphere-ring" cx={CENTER} cy={CENTER} r={54} />
          <circle className="sphere-ring" cx={CENTER} cy={CENTER} r={122} />
          <circle className="sphere-ring" cx={CENTER} cy={CENTER} r={214} />
          {CORE_LINKS.map(([x1, y1, x2, y2], index) => (
            <line
              key={index}
              className="sphere-link"
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              opacity={0.14}
            />
          ))}
        </g>

        {ORBIT_NODES.map(({ orbit, nodes }) => (
          <g key={orbit.key} transform={`rotate(${orbit.tilt} 300 300)`}>
            <g className={`sphere-orbit sphere-orbit--${orbit.key}`}>
              <ellipse
                className="sphere-ring"
                cx={CENTER}
                cy={CENTER}
                rx={orbit.rx}
                ry={orbit.ry}
              />
              {nodes.map((node, index) => {
                const next = nodes[(index + 1) % nodes.length];
                if (index === nodes.length - 1 && orbit.key === "b") return null;
                return (
                  <line
                    key={`link-${index}`}
                    className="sphere-link"
                    x1={node.x}
                    y1={node.y}
                    x2={next.x}
                    y2={next.y}
                  />
                );
              })}
              {nodes.map((node, index) => (
                <circle
                  key={`node-${index}`}
                  className={cn(
                    node.muted ? "sphere-node--muted" : "sphere-node",
                    node.pulse && "sphere-node--pulse",
                  )}
                  cx={node.x}
                  cy={node.y}
                  r={node.radius}
                />
              ))}
            </g>
          </g>
        ))}

        <circle className="sphere-core-ring" cx={CENTER} cy={CENTER} r={28} />
        <circle className="sphere-core-ring" cx={CENTER} cy={CENTER} r={16} />
        <circle className="sphere-core" cx={CENTER} cy={CENTER} r={7} />
      </svg>
    </div>
  );
}
