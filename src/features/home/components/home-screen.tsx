"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Feather,
  FileText,
  GitBranch,
  Link2,
  ListChecks,
  NotebookPen,
  RotateCcw,
  Settings2,
  UserRound,
} from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { useParallax } from "@/components/motion/use-parallax";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { toUserMessage } from "@/domain/contracts";
import {
  getObservationKindLabel,
  type GraphEdge,
  type GraphNode,
  type KnowledgeEntityKind,
} from "@/domain/graph";
import { KnowledgeSphere } from "@/features/entry/components/knowledge-sphere";
import { buildHomeMetrics } from "@/features/home/home-metrics";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { ThemeSwitcher } from "@/features/theme/theme-switcher";
import { cn } from "@/lib/utils";

const QUICK_CAPTURE: readonly {
  kind: KnowledgeEntityKind;
  label: string;
  description: string;
  icon: typeof Feather;
}[] = [
  {
    kind: "observation",
    label: "Observation",
    description: "A formal idea, concept or finding.",
    icon: FileText,
  },
  {
    kind: "self-observation",
    label: "Self-Observation",
    description: "A private thought captured exactly as it arrived.",
    icon: Feather,
  },
  {
    kind: "connection",
    label: "Connection",
    description: "An analytical link between observations.",
    icon: Link2,
  },
  {
    kind: "self-string",
    label: "Self-String",
    description: "A personal thread between two nodes.",
    icon: GitBranch,
  },
];

const WORKSPACE_LINKS = [
  {
    href: "/notes",
    title: "Notes",
    status: "Research notebook · FE-08",
    description: "Long-form writing with equations, references and source notes.",
    icon: NotebookPen,
  },
  {
    href: "/checklist",
    title: "Checklist",
    status: "Research tracking · FE-09",
    description: "Tasks, priorities and due dates linked to your knowledge.",
    icon: ListChecks,
  },
  {
    href: "/profile",
    title: "Profile",
    status: "Researcher identity · FE-10",
    description: "Identity, activity and collections for this private workspace.",
    icon: UserRound,
  },
  {
    href: "/settings",
    title: "Settings",
    status: "Appearance active · more in FE-10",
    description: "Theme, account, generation preferences and privacy controls.",
    icon: Settings2,
  },
] as const;

function MiniGraphPreview({
  nodes,
  edges,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
}) {
  if (nodes.length === 0) {
    return (
      <div className="glass-inset flex h-full min-h-[200px] items-center justify-center rounded-2xl px-5 text-center text-ui-sm text-muted-foreground">
        Your graph is empty. Create an observation to see it take shape.
      </div>
    );
  }

  const xs = nodes.map((node) => node.position.x);
  const ys = nodes.map((node) => node.position.y);
  const minX = Math.min(...xs) - 90;
  const maxX = Math.max(...xs) + 90;
  const minY = Math.min(...ys) - 80;
  const maxY = Math.max(...ys) + 80;
  const byId = new Map(nodes.map((node) => [node.id, node]));

  return (
    <svg
      viewBox={`${minX} ${minY} ${Math.max(1, maxX - minX)} ${Math.max(1, maxY - minY)}`}
      className="h-full min-h-[200px] w-full"
      role="img"
      aria-label={`Graph overview: ${nodes.length} entities and ${edges.length} relationship segments`}
      preserveAspectRatio="xMidYMid meet"
    >
      {edges.map((edge) => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        if (!source || !target) return null;
        return (
          <line
            key={edge.id}
            x1={source.position.x + 160}
            y1={source.position.y + 66}
            x2={target.position.x + 160}
            y2={target.position.y + 66}
            style={{
              stroke:
                edge.relationshipKind === "self-string"
                  ? "var(--edge-muted)"
                  : "var(--edge-stroke)",
              strokeWidth: 3,
              strokeDasharray:
                edge.relationshipKind === "self-string" ? "10 8" : undefined,
              opacity: 0.75,
            }}
          />
        );
      })}
      {nodes.map((node) => {
        const cx = node.position.x + 160;
        const cy = node.position.y + 66;
        if (node.entityKind === "self-observation") {
          return (
            <circle
              key={node.id}
              cx={cx}
              cy={cy}
              r={30}
              style={{
                fill: "var(--node-surface)",
                stroke: "var(--node-border)",
                strokeWidth: 4,
                strokeDasharray: "9 7",
              }}
            />
          );
        }
        return (
          <rect
            key={node.id}
            x={cx - 42}
            y={cy - 26}
            width={84}
            height={52}
            rx={8}
            style={{
              fill: "var(--node-surface)",
              stroke: "var(--node-border)",
              strokeWidth: 4,
            }}
          />
        );
      })}
    </svg>
  );
}

/**
 * Dedicated Home experience before the Playground. All figures and titles come
 * from the same safe graph snapshot the Playground uses; planned destinations
 * are clearly labelled with their delivery milestone rather than faked.
 */
export function HomeScreen() {
  const router = useRouter();
  const runtime = useApplicationRuntime();
  const session = runtime.session;
  const graph = usePlaygroundGraph("canvas");
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const heroVisualRef = useParallax<HTMLDivElement>({
    scrollRef,
    strength: 0.06,
    max: 42,
  });
  const [scrolled, setScrolled] = React.useState(false);
  const openCreate = useKnowledgeEditorStore((state) => state.openCreate);
  const requestFocus = useKnowledgeEditorStore((state) => state.requestFocus);
  const setSelection = useGraphSelectionStore((state) => state.setSelection);

  const data = graph.data;
  const metrics = React.useMemo(
    () => (data ? buildHomeMetrics(data.snapshot) : null),
    [data],
  );
  const firstName = session.displayName.split(" ")[0] ?? session.displayName;

  const openEntity = React.useCallback(
    (entity: { id: string; kind: "observation" | "self-observation" }) => {
      setSelection({
        type: "node",
        entityId: entity.id,
        entityKind: entity.kind,
      });
      requestFocus(entity.id);
      router.push("/playground");
    },
    [requestFocus, router, setSelection],
  );

  return (
    <div
      ref={scrollRef}
      onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 20)}
      className="scrollbar-subtle h-full overflow-y-auto bg-canvas"
      data-testid="home-scroll"
    >
      <div className="mx-auto w-full max-w-[1360px] px-6 pb-24 sm:px-10">
        <div
          className={cn(
            "sticky top-0 z-20 -mx-6 mb-8 flex items-center justify-between gap-3 border-b px-6 py-4 transition-[background-color,border-color,box-shadow] duration-300 sm:-mx-10 sm:px-10",
            scrolled
              ? "glass-chrome border-hairline"
              : "border-transparent bg-transparent",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="label-mono text-subtle-foreground">Home</span>
            <span className="hidden truncate text-ui-sm text-muted-foreground sm:inline">
              · {session.workspaceName}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {scrolled ? (
              <Button asChild variant="secondary" size="sm" className="h-11 gap-1.5">
                <Link href="/playground">
                  Open Playground
                  <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                </Link>
              </Button>
            ) : null}
          </div>
        </div>

        <section
          aria-labelledby="home-welcome"
          className="grid gap-10 pt-4 pb-14 lg:grid-cols-[1.12fr_0.88fr] lg:items-center lg:pt-10"
        >
          <div className="relative z-10">
            <p className="label-mono text-subtle-foreground">
              Private workspace · {session.displayName}
            </p>
            <h1
              id="home-welcome"
              className="mt-4 text-[clamp(2.5rem,5.4vw,3.6rem)] leading-[1.04] font-semibold tracking-[-0.04em] text-foreground"
            >
              Welcome back, {firstName}.
            </h1>
            <p className="mt-5 max-w-2xl font-serif text-[clamp(1.05rem,1.6vw,1.2rem)] leading-relaxed text-muted-foreground">
              Your ideas are connected here. Continue exploring the graph, or
              capture a new thought before it slips away.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Button asChild size="lg" className="h-14 gap-2.5 px-7 text-ui-lg">
                <Link href="/playground">
                  Continue to Playground
                  <ArrowRight className="size-5" strokeWidth={1.9} aria-hidden="true" />
                </Link>
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="h-14 px-6 text-ui"
                onClick={() => openCreate("observation")}
              >
                Quick capture
              </Button>
              <Button asChild variant="ghost" size="sm" className="h-11 gap-1.5 px-3">
                <Link href="/intro">
                  <RotateCcw className="size-4" strokeWidth={1.7} aria-hidden="true" />
                  Replay intro
                </Link>
              </Button>
            </div>
          </div>

          <div
            ref={heroVisualRef}
            className="relative mx-auto flex w-full max-w-[480px] items-center justify-center lg:justify-end"
          >
            <KnowledgeSphere
              decorative
              className="h-[min(72vw,320px)] w-[min(72vw,320px)] opacity-85 sm:h-[400px] sm:w-[400px]"
            />
            {metrics ? (
              <div className="glass-float absolute bottom-2 left-0 rounded-full px-4 py-2 text-ui-sm text-muted-foreground sm:bottom-4">
                {metrics.totalNodes} entities · {metrics.totalRelationships}{" "}
                relationships
              </div>
            ) : null}
          </div>
        </section>

        {graph.isError ? (
          <div
            role="alert"
            className="surface-card mb-10 flex flex-wrap items-center justify-between gap-4 rounded-3xl px-6 py-5"
          >
            <p className="text-ui text-foreground">
              {toUserMessage(graph.error)}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="h-11"
              onClick={() => void graph.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : null}

        <ScrollReveal>
          <section
            aria-label="Workspace summary"
            className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            {[
              { label: "Observations", value: metrics?.observations },
              { label: "Self-Observations", value: metrics?.selfObservations },
              { label: "Connections", value: metrics?.connections },
              { label: "Self-Strings", value: metrics?.selfStrings },
            ].map((stat) => (
              <div
                key={stat.label}
                className="surface-card flex flex-col justify-between gap-4 rounded-3xl px-6 py-5"
              >
                <span className="label-mono text-subtle-foreground">
                  {stat.label}
                </span>
                <span className="numeric text-[2.25rem] leading-none font-medium tracking-[-0.03em] text-foreground">
                  {stat.value ?? "—"}
                </span>
              </div>
            ))}
          </section>
        </ScrollReveal>

        <div className="mt-12 grid gap-6 lg:grid-cols-12">
          <ScrollReveal className="lg:col-span-7">
            <section
              aria-labelledby="home-graph-heading"
              className="surface-card flex h-full flex-col rounded-[2rem] p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="label-mono text-subtle-foreground">
                    Knowledge graph
                  </p>
                  <h2
                    id="home-graph-heading"
                    className="mt-2 text-heading-lg font-semibold tracking-[-0.03em] text-foreground"
                  >
                    Your connected workspace
                  </h2>
                  <p className="mt-2 max-w-lg text-ui-sm leading-relaxed text-muted-foreground">
                    {metrics
                      ? `${metrics.totalNodes} entities and ${metrics.totalRelationships} relationships in ${session.workspaceName}.`
                      : "Loading the safe workspace projection…"}
                  </p>
                </div>
                <Button asChild variant="secondary" size="sm" className="h-11 gap-1.5">
                  <Link href="/playground">
                    Open Playground
                    <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  </Link>
                </Button>
              </div>
              <div className="mt-6 min-h-[260px] flex-1">
                {data ? (
                  <MiniGraphPreview
                    nodes={data.projection.nodes}
                    edges={data.projection.edges}
                  />
                ) : (
                  <div className="glass-inset flex h-full min-h-[260px] items-center justify-center rounded-2xl text-ui-sm text-muted-foreground">
                    Reading the graph…
                  </div>
                )}
              </div>
            </section>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-5" delay={90}>
            <section
              aria-labelledby="home-capture-heading"
              className="surface-card flex h-full flex-col rounded-[2rem] p-6 sm:p-8"
            >
              <p className="label-mono text-subtle-foreground">
                Quick capture
              </p>
              <h2
                id="home-capture-heading"
                className="mt-2 text-heading-lg font-semibold tracking-[-0.03em] text-foreground"
              >
                Add a thought now
              </h2>
              <p className="mt-2 text-ui-sm leading-relaxed text-muted-foreground">
                Everything saves immediately to this local demo workspace. No
                AI provider is called.
              </p>
              <div className="mt-6 grid flex-1 gap-3 sm:grid-cols-2">
                {QUICK_CAPTURE.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    data-glass=""
                    onClick={() => openCreate(item.kind)}
                    className="glass glass-interactive flex min-h-[104px] flex-col items-start gap-2 rounded-2xl p-4 text-left outline-none focus-ring"
                  >
                    <item.icon
                      className="size-5 text-foreground"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    <span className="text-ui font-medium tracking-[-0.01em] text-foreground">
                      {item.label}
                    </span>
                    <span className="text-caption leading-snug text-muted-foreground">
                      {item.description}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-7" delay={60}>
            <section
              aria-labelledby="home-featured-heading"
              className="surface-card flex h-full flex-col rounded-[2rem] p-6 sm:p-8"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="label-mono text-subtle-foreground">
                    In your workspace
                  </p>
                  <h2
                    id="home-featured-heading"
                    className="mt-2 text-heading-lg font-semibold tracking-[-0.03em] text-foreground"
                  >
                    Starting points
                  </h2>
                </div>
                <span className="text-caption text-subtle-foreground">
                  Sorted by relationship count
                </span>
              </div>
              {metrics && metrics.featured.length > 0 ? (
                <ul className="mt-6 divide-y divide-hairline">
                  {metrics.featured.map((entity) => (
                    <li key={entity.id}>
                      <button
                        type="button"
                        onClick={() => openEntity(entity)}
                        className="group flex w-full items-center justify-between gap-4 rounded-xl px-2 py-4 text-left outline-none transition-colors duration-150 hover:bg-surface-hover focus-ring"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-ui-lg font-medium tracking-[-0.015em] text-foreground">
                            {entity.title}
                          </span>
                          <span className="mt-1 flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                            <span>{getObservationKindLabel(entity.kind)}</span>
                            {entity.dimension ? (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>{entity.dimension}</span>
                              </>
                            ) : null}
                            <span aria-hidden="true">·</span>
                            <span>
                              {entity.linkCount}{" "}
                              {entity.linkCount === 1 ? "link" : "links"}
                            </span>
                          </span>
                        </span>
                        <ArrowRight
                          className="size-5 shrink-0 text-subtle-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-foreground"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="glass-inset mt-6 flex flex-1 flex-col items-center justify-center rounded-2xl px-6 py-10 text-center">
                  <p className="text-ui font-medium text-foreground">
                    This workspace is empty
                  </p>
                  <p className="mt-1.5 max-w-sm text-ui-sm leading-relaxed text-muted-foreground">
                    Create your first observation and it will appear here and
                    in the Playground.
                  </p>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="mt-4 h-11"
                    onClick={() => openCreate("observation")}
                  >
                    Create an observation
                  </Button>
                </div>
              )}
            </section>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-5" delay={140}>
            <section
              aria-labelledby="home-workspace-heading"
              className="surface-card flex h-full flex-col rounded-[2rem] p-6 sm:p-8"
            >
              <p className="label-mono text-subtle-foreground">Workspace</p>
              <h2
                id="home-workspace-heading"
                className="mt-2 text-heading-lg font-semibold tracking-[-0.03em] text-foreground"
              >
                More of your studio
              </h2>
              <ul className="mt-5 grid flex-1 gap-2.5">
                {WORKSPACE_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className="glass-nav flex items-center gap-3.5 rounded-2xl border border-transparent px-3.5 py-3.5 outline-none focus-ring"
                    >
                      <span className="glass flex size-10 shrink-0 items-center justify-center rounded-xl text-foreground">
                        <item.icon
                          className="size-5"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="text-ui font-medium text-foreground">
                            {item.title}
                          </span>
                          <Badge tone="outline">{item.status}</Badge>
                        </span>
                        <span className="mt-0.5 block text-ui-sm leading-snug text-muted-foreground">
                          {item.description}
                        </span>
                      </span>
                      <ArrowRight
                        className="size-4 shrink-0 text-subtle-foreground"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-12" delay={80}>
            <section
              aria-labelledby="home-theme-heading"
              className="surface-card rounded-[2rem] p-6 sm:p-8"
            >
              <div className="max-w-2xl">
                <p className="label-mono text-subtle-foreground">Appearance</p>
                <h2
                  id="home-theme-heading"
                  className="mt-2 text-heading-lg font-semibold tracking-[-0.03em] text-foreground"
                >
                  Choose your atmosphere
                </h2>
                <p className="mt-2 text-ui-sm leading-relaxed text-muted-foreground">
                  Pure black Obsidian, pure white Pearl or warm editorial Sand.
                  Your selection is remembered on this device.
                </p>
              </div>
              <ThemeSwitcher variant="cards" className="mt-6" />
            </section>
          </ScrollReveal>
        </div>
      </div>
    </div>
  );
}

