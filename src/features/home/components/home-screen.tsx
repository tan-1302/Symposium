"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Feather,
  FileText,
  FolderKanban,
  GitBranch,
  Link2,
  ListChecks,
  NotebookPen,
  RotateCcw,
  Settings2,
  UserRound,
} from "lucide-react";

import { useApplicationRuntime } from "@/application/runtime/application-provider";
import { PageScroll } from "@/components/layout/page-scroll";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { useParallax } from "@/components/motion/use-parallax";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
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
import {
  useChecklistsList,
} from "@/features/checklist/queries/checklist-queries";
import {
  useCollectionsList,
  useNotesList,
} from "@/features/notes/queries/notes-queries";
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

const STUDIO_LINKS = [
  { href: "/notes", label: "Notebook", icon: NotebookPen },
  { href: "/checklist", label: "Checklist", icon: ListChecks },
  { href: "/profile", label: "Profile", icon: UserRound },
  { href: "/settings", label: "Settings", icon: Settings2 },
] as const;

function formatShortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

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
              strokeWidth: 2.5,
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
                strokeWidth: 3,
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
              strokeWidth: 3,
            }}
          />
        );
      })}
    </svg>
  );
}

function RecentNotes() {
  const notes = useNotesList({ status: "active", limit: 3, offset: 0 });

  return (
    <section
      aria-labelledby="home-notes-heading"
      className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Notebook</p>
          <h2
            id="home-notes-heading"
            className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
          >
            Recent notes
          </h2>
        </div>
        <Link
          href="/notes"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-2 text-caption text-muted-foreground transition-colors hover:text-foreground focus-ring"
        >
          Open notebook
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {notes.isPending ? (
        <div role="status" className="mt-5 grid gap-3">
          <span className="sr-only">Loading recent notes...</span>
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-4 w-40 max-w-[70%]" />
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        </div>
      ) : notes.isError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Notes could not be loaded.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void notes.refetch()}
          >
            Retry
          </Button>
        </div>
      ) : notes.data.items.length === 0 ? (
        <div className="mt-5 flex flex-1 flex-col items-start justify-center rounded-xl border border-dashed border-hairline px-4 py-6">
          <p className="text-ui-sm font-medium text-foreground">
            The notebook is open
          </p>
          <p className="mt-1 max-w-sm text-caption leading-relaxed text-muted-foreground">
            No notes yet. Keep long-form thoughts, sources and equations in
            your own words — nothing is generated here.
          </p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-hairline">
          {notes.data.items.map((note) => (
            <li key={note.id}>
              <Link
                href={`/notes/${note.id}`}
                className="group flex flex-col gap-1 rounded-lg py-3 outline-none focus-ring"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-ui-sm font-medium text-foreground">
                    {note.title}
                  </span>
                  <span className="numeric shrink-0 text-[11px] text-subtle-foreground">
                    {formatShortDate(note.updatedAt)}
                  </span>
                </span>
                {note.plainTextPreview ? (
                  <span className="line-clamp-2 text-caption leading-relaxed text-muted-foreground">
                    {note.plainTextPreview}
                  </span>
                ) : null}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ActiveChecklists() {
  const checklists = useChecklistsList("active");

  return (
    <section
      aria-labelledby="home-checklists-heading"
      className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Checklists</p>
          <h2
            id="home-checklists-heading"
            className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
          >
            Open research tasks
          </h2>
        </div>
        <Link
          href="/checklist"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-2 text-caption text-muted-foreground transition-colors hover:text-foreground focus-ring"
        >
          Open checklist
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {checklists.isPending ? (
        <div role="status" className="mt-5 grid gap-3">
          <span className="sr-only">Loading checklists...</span>
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-4 w-44 max-w-[70%]" />
              <Skeleton className="h-1.5 w-full rounded-full" />
            </div>
          ))}
        </div>
      ) : checklists.isError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Checklists could not be loaded.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => checklists.reload()}
          >
            Retry
          </Button>
        </div>
      ) : checklists.items.length === 0 ? (
        <div className="mt-5 flex flex-1 flex-col items-start justify-center rounded-xl border border-dashed border-hairline px-4 py-6">
          <p className="text-ui-sm font-medium text-foreground">
            Nothing on the desk
          </p>
          <p className="mt-1 max-w-sm text-caption leading-relaxed text-muted-foreground">
            No checklists yet. Create one to track the questions and readings
            you intend to return to.
          </p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-hairline">
          {checklists.items.slice(0, 3).map((checklist) => {
            const progress =
              checklist.itemCount === 0
                ? 0
                : Math.round((checklist.doneCount / checklist.itemCount) * 100);
            return (
              <li key={checklist.id}>
                <Link
                  href={`/checklist/${checklist.id}`}
                  className="group flex flex-col gap-2 rounded-lg py-3 outline-none focus-ring"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-ui-sm font-medium text-foreground">
                      {checklist.title}
                    </span>
                    <span className="numeric shrink-0 text-[11px] text-subtle-foreground">
                      {checklist.doneCount}/{checklist.itemCount}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-1 w-full overflow-hidden rounded-full bg-hairline"
                  >
                    <span
                      className="block h-full rounded-full bg-foreground/70"
                      style={{ width: `${progress}%` }}
                    />
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function ActiveCollections() {
  const collections = useCollectionsList("active");

  return (
    <section
      aria-labelledby="home-collections-heading"
      className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="label-mono text-subtle-foreground">Collections</p>
          <h2
            id="home-collections-heading"
            className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
          >
            Curated threads
          </h2>
        </div>
        <Link
          href="/profile#collections"
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-2 text-caption text-muted-foreground transition-colors hover:text-foreground focus-ring"
        >
          Manage
          <ArrowRight className="size-3.5" aria-hidden="true" />
        </Link>
      </div>

      {collections.isPending ? (
        <div role="status" className="mt-5 grid gap-3">
          <span className="sr-only">Loading collections...</span>
          {Array.from({ length: 2 }, (_, index) => (
            <div key={index} className="space-y-2">
              <Skeleton className="h-4 w-36 max-w-[65%]" />
              <Skeleton className="h-3 w-52 max-w-full" />
            </div>
          ))}
        </div>
      ) : collections.isError ? (
        <div role="alert" className="mt-5 flex flex-wrap items-center gap-2">
          <p className="text-caption text-foreground">
            Collections could not be loaded.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => collections.reload()}
          >
            Retry
          </Button>
        </div>
      ) : collections.items.length === 0 ? (
        <div className="mt-5 flex flex-1 flex-col items-start justify-center rounded-xl border border-dashed border-hairline px-4 py-6">
          <p className="flex items-center gap-2 text-ui-sm font-medium text-foreground">
            <FolderKanban className="size-4" aria-hidden="true" />
            No collections yet
          </p>
          <p className="mt-1 max-w-sm text-caption leading-relaxed text-muted-foreground">
            Collect ordered observations and connections into a thread on your
            profile.
          </p>
        </div>
      ) : (
        <ul className="mt-4 divide-y divide-hairline">
          {collections.items.slice(0, 4).map((collection) => (
            <li key={collection.id}>
              <Link
                href="/profile#collections"
                className="group flex items-baseline justify-between gap-3 rounded-lg py-3 outline-none focus-ring"
              >
                <span className="min-w-0">
                  <span className="block truncate text-ui-sm font-medium text-foreground">
                    {collection.name}
                  </span>
                  {collection.description ? (
                    <span className="mt-0.5 line-clamp-1 block text-caption text-muted-foreground">
                      {collection.description}
                    </span>
                  ) : null}
                </span>
                <span className="numeric shrink-0 text-[11px] text-subtle-foreground">
                  {collection.memberCount}{" "}
                  {collection.memberCount === 1 ? "member" : "members"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Home is a personal intellectual starting point rather than a metrics
 * dashboard. Every figure and list is derived from authorized workspace data
 * through the same repositories as the rest of the application; no activity,
 * suggestions or statistics are fabricated.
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

  const summaryStats = [
    { label: "Observations", value: metrics?.observations },
    { label: "Self-Observations", value: metrics?.selfObservations },
    { label: "Connections", value: metrics?.connections },
    { label: "Self-Strings", value: metrics?.selfStrings },
  ];

  return (
    <PageScroll
      ref={scrollRef}
      onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 20)}
      data-testid="home-scroll"
    >
      <div className="mx-auto w-full max-w-[1320px] px-5 pb-24 sm:px-8 lg:px-10">
        <div
          className={cn(
            "sticky top-0 z-20 -mx-5 mb-8 flex items-center justify-between gap-3 border-b px-5 py-3.5 transition-[background-color,border-color,box-shadow] duration-300 sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10",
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
          className="grid gap-8 pt-4 pb-12 lg:grid-cols-[1.12fr_0.88fr] lg:items-center lg:pt-8"
        >
          <div className="relative z-10">
            <p className="label-mono text-subtle-foreground">
              Private workspace · {session.displayName}
            </p>
            <h1
              id="home-welcome"
              className="mt-4 font-serif text-[clamp(2.5rem,5.2vw,3.9rem)] leading-[1.02] font-medium tracking-[-0.025em] text-foreground"
            >
              Welcome back, {firstName}.
            </h1>
            <p className="mt-5 max-w-2xl font-serif text-[clamp(1.25rem,2vw,1.5rem)] leading-snug text-foreground/90">
              What are you curious about?
            </p>
            <p className="mt-2.5 max-w-2xl font-serif text-[clamp(1rem,1.5vw,1.12rem)] leading-[1.7] text-muted-foreground">
              Follow a question, capture an observation before it slips away, or
              return to a thread you left open.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-2.5">
              <Button asChild size="lg" className="h-12 gap-2 px-6 text-ui">
                <Link href="/playground">
                  Explore the Playground
                  <ArrowRight className="size-4" strokeWidth={1.9} aria-hidden="true" />
                </Link>
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="h-12 px-5 text-ui"
                onClick={() => openCreate("observation")}
              >
                <FileText className="size-4" strokeWidth={1.75} aria-hidden="true" />
                Create an Observation
              </Button>
              <Button
                variant="ghost"
                size="lg"
                className="h-12 px-4 text-ui"
                onClick={() => openCreate("self-observation")}
              >
                <Feather className="size-4" strokeWidth={1.75} aria-hidden="true" />
                Capture a Self-Observation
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
            className="surface-card mb-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4"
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
            className="surface-card grid grid-cols-2 divide-y divide-hairline rounded-2xl sm:grid-cols-4 sm:divide-x sm:divide-y-0"
          >
            {summaryStats.map((stat) => (
              <div key={stat.label} className="flex flex-col gap-2 px-5 py-4 sm:px-6">
                <span className="label-mono text-subtle-foreground">
                  {stat.label}
                </span>
                <span className="numeric text-[2rem] leading-none font-medium tracking-[-0.03em] text-foreground">
                  {stat.value ?? "—"}
                </span>
              </div>
            ))}
          </section>
        </ScrollReveal>

        <div className="mt-8 grid gap-5 lg:grid-cols-12">
          <ScrollReveal className="lg:col-span-7">
            <section
              aria-labelledby="home-featured-heading"
              className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="label-mono text-subtle-foreground">
                    Continue your research
                  </p>
                  <h2
                    id="home-featured-heading"
                    className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
                  >
                    Starting points
                  </h2>
                </div>
                <span className="text-caption text-subtle-foreground">
                  Ranked by connection count
                </span>
              </div>
              {metrics && metrics.featured.length > 0 ? (
                <ul className="mt-4 divide-y divide-hairline">
                  {metrics.featured.map((entity) => (
                    <li key={entity.id}>
                      <button
                        type="button"
                        onClick={() => openEntity(entity)}
                        className="group flex w-full items-center justify-between gap-4 rounded-lg px-2 py-3 text-left outline-none transition-colors duration-150 hover:bg-tint focus-ring"
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-serif text-[1.05rem] leading-snug font-medium tracking-[-0.01em] text-foreground">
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
                          className="size-4 shrink-0 text-subtle-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-foreground"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="glass-inset mt-5 flex flex-1 flex-col items-center justify-center rounded-xl px-6 py-10 text-center">
                  <p className="font-serif text-ui-lg font-medium text-foreground">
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

          <ScrollReveal className="lg:col-span-5" delay={90}>
            <section
              aria-labelledby="home-capture-heading"
              className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
            >
              <p className="label-mono text-subtle-foreground">
                Capture
              </p>
              <h2
                id="home-capture-heading"
                className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
              >
                Add a thought now
              </h2>
              <p className="mt-1.5 text-caption leading-relaxed text-muted-foreground">
                Everything saves immediately to this private demo workspace. No
                AI provider is called.
              </p>
              <div className="mt-4 grid flex-1 gap-2 sm:grid-cols-2">
                {QUICK_CAPTURE.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    data-glass=""
                    onClick={() => openCreate(item.kind)}
                    className="group flex min-h-[104px] flex-col items-start gap-1.5 rounded-xl border border-hairline bg-transparent p-3.5 text-left outline-none transition-[background-color,border-color,transform] duration-150 ease-[var(--ease-out-soft)] hover:border-hairline-strong hover:bg-tint focus-ring active:scale-[0.985]"
                  >
                    <span className="flex items-center gap-2 text-ui-sm font-medium tracking-[-0.01em] text-foreground">
                      <item.icon
                        className="size-4 text-muted-foreground transition-colors group-hover:text-foreground"
                        strokeWidth={1.7}
                        aria-hidden="true"
                      />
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

          <ScrollReveal className="lg:col-span-7" delay={40}>
            <section
              aria-labelledby="home-graph-heading"
              className="surface-card flex h-full flex-col rounded-2xl p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="label-mono text-subtle-foreground">
                    Knowledge graph
                  </p>
                  <h2
                    id="home-graph-heading"
                    className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
                  >
                    Your knowledge universe
                  </h2>
                  <p className="mt-1.5 max-w-lg text-caption leading-relaxed text-muted-foreground">
                    {metrics
                      ? `${metrics.totalNodes} entities and ${metrics.totalRelationships} relationships in ${session.workspaceName}.`
                      : "Reading the safe workspace projection…"}
                  </p>
                </div>
                <Button asChild variant="secondary" size="sm" className="h-11 gap-1.5">
                  <Link href="/playground">
                    Open Playground
                    <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                  </Link>
                </Button>
              </div>
              <div className="mt-5 min-h-[230px] flex-1">
                {data ? (
                  <MiniGraphPreview
                    nodes={data.projection.nodes}
                    edges={data.projection.edges}
                  />
                ) : (
                  <div className="glass-inset flex h-full min-h-[230px] items-center justify-center rounded-xl text-ui-sm text-muted-foreground">
                    Reading the graph…
                  </div>
                )}
              </div>
            </section>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-5" delay={100}>
            <RecentNotes />
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-6" delay={60}>
            <ActiveChecklists />
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-6" delay={120}>
            <ActiveCollections />
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-12" delay={60}>
            <nav
              aria-label="Workspace shortcuts"
              className="flex flex-wrap items-center justify-between gap-3 border-y border-hairline py-3"
            >
              <p className="font-serif text-ui-sm italic text-muted-foreground">
                Your workspace, in your own words.
              </p>
              <div className="flex flex-wrap items-center gap-1">
                {STUDIO_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="inline-flex h-11 items-center gap-2 rounded-full px-3.5 text-ui-sm text-muted-foreground transition-colors duration-150 hover:bg-tint hover:text-foreground focus-ring"
                  >
                    <item.icon className="size-4" strokeWidth={1.7} aria-hidden="true" />
                    {item.label}
                  </Link>
                ))}
              </div>
            </nav>
          </ScrollReveal>

          <ScrollReveal className="lg:col-span-12" delay={80}>
            <section
              aria-labelledby="home-theme-heading"
              className="surface-card rounded-2xl p-5 sm:p-6"
            >
              <div className="max-w-2xl">
                <p className="label-mono text-subtle-foreground">Appearance</p>
                <h2
                  id="home-theme-heading"
                  className="mt-1.5 font-serif text-title-lg font-semibold text-foreground"
                >
                  Choose your atmosphere
                </h2>
                <p className="mt-1.5 text-caption leading-relaxed text-muted-foreground">
                  Pure black Obsidian, pure white Pearl or warm editorial Sand.
                  Your selection is remembered on this device.
                </p>
              </div>
              <ThemeSwitcher variant="cards" className="mt-4" />
            </section>
          </ScrollReveal>
        </div>
      </div>
    </PageScroll>
  );
}
