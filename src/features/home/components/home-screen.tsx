"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookOpen,
  Compass,
  Feather,
  FileText,
  FolderKanban,
  GitBranch,
  Link2,
  ListChecks,
  NotebookPen,
  RotateCcw,
  Settings2,
  Sparkles,
  UserRound,
  Waypoints,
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
import { useChecklistsList } from "@/features/checklist/queries/checklist-queries";
import {
  useCollectionsList,
  useNotesList,
} from "@/features/notes/queries/notes-queries";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import { useShell } from "@/features/shell/shell-provider";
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

const PRACTICE = [
  {
    number: "01",
    icon: Compass,
    title: "Observe",
    copy: "Capture the phenomenon as it appears. Formal observations and private thoughts stay distinct and unforced.",
  },
  {
    number: "02",
    icon: Waypoints,
    title: "Connect",
    copy: "Follow real relationships between ideas. Multi-member connections and personal strings remain canonical.",
  },
  {
    number: "03",
    icon: BookOpen,
    title: "Research",
    copy: "Develop questions, hypotheses and long-form inquiry around what you have observed — in your own words.",
  },
] as const;

function formatShortDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Home constellation preview. Draws only canonical projection nodes/edges;
 * circular nodes mirror the Playground Web view, with the highest-degree
 * entity emphasized.
 */
function MiniGraphPreview({
  nodes,
  edges,
}: {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
}) {
  if (nodes.length === 0) {
    return (
      <div className="glass-inset flex h-full min-h-[220px] items-center justify-center rounded-[11px] px-5 text-center text-ui-sm text-muted-foreground">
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
  const focusId = [...nodes].sort(
    (left, right) =>
      right.relationshipCount - left.relationshipCount ||
      left.id.localeCompare(right.id),
  )[0]?.id;
  const neighbourIds = new Set<string>();
  if (focusId) {
    for (const edge of edges) {
      if (edge.source === focusId) neighbourIds.add(edge.target);
      if (edge.target === focusId) neighbourIds.add(edge.source);
    }
  }

  return (
    <svg
      viewBox={`${minX} ${minY} ${Math.max(1, maxX - minX)} ${Math.max(1, maxY - minY)}`}
      className="h-full min-h-[220px] w-full"
      role="img"
      aria-label={`Graph overview: ${nodes.length} entities and ${edges.length} relationship segments`}
      preserveAspectRatio="xMidYMid meet"
    >
      {edges.map((edge) => {
        const source = byId.get(edge.source);
        const target = byId.get(edge.target);
        if (!source || !target) return null;
        const touchesFocus =
          focusId !== undefined &&
          (edge.source === focusId || edge.target === focusId);
        return (
          <line
            key={edge.id}
            x1={source.position.x + 160}
            y1={source.position.y + 66}
            x2={target.position.x + 160}
            y2={target.position.y + 66}
            style={{
              stroke: touchesFocus
                ? "var(--web-edge-selected)"
                : edge.relationshipKind === "self-string"
                  ? "var(--edge-muted)"
                  : "var(--edge-stroke)",
              strokeWidth: touchesFocus ? 2.4 : 1.5,
              strokeDasharray:
                edge.relationshipKind === "self-string" ? "8 7" : undefined,
              opacity: touchesFocus ? 0.9 : 0.5,
            }}
          />
        );
      })}
      {nodes.map((node) => {
        const cx = node.position.x + 160;
        const cy = node.position.y + 66;
        const isFocus = node.id === focusId;
        const isNeighbour = neighbourIds.has(node.id);
        const radius = isFocus ? 11 : isNeighbour ? 7 : 5.5;
        return (
          <g key={node.id} opacity={isFocus || isNeighbour ? 1 : 0.66}>
            {isFocus ? (
              <circle
                cx={cx}
                cy={cy}
                r={radius + 7}
                style={{
                  fill: "none",
                  stroke: "var(--web-node-selected)",
                  strokeOpacity: 0.38,
                  strokeWidth: 1.4,
                }}
              />
            ) : null}
            <circle
              cx={cx}
              cy={cy}
              r={radius}
              style={{
                fill: isFocus
                  ? "var(--web-node-selected)"
                  : "var(--node-surface)",
                stroke:
                  node.entityKind === "self-observation"
                    ? "var(--edge-muted)"
                    : isFocus
                      ? "var(--web-node-selected)"
                      : "var(--node-border)",
                strokeWidth: node.entityKind === "self-observation" ? 1.8 : 2,
                strokeDasharray:
                  node.entityKind === "self-observation" ? "3 2.6" : undefined,
              }}
            />
          </g>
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
      data-pointer=""
      className="surface-card flex h-full flex-col p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="chapter-overline">Notebook</p>
          <h2
            id="home-notes-heading"
            className="mt-2 font-serif text-[1.35rem] leading-tight font-semibold tracking-[-0.02em] text-foreground"
          >
            Recent notes
          </h2>
        </div>
        <Link
          href="/notes"
          className="button-ghost inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-caption font-medium text-muted-foreground focus-ring"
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
        <div className="glass-inset mt-5 flex flex-1 flex-col items-start justify-center rounded-[11px] px-4 py-6">
          <p className="font-serif text-ui font-medium text-foreground">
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
                className="group flex flex-col gap-1 rounded-lg px-2 py-3 outline-none transition-colors duration-150 hover:bg-tint focus-ring"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="truncate font-serif text-[1.02rem] leading-snug font-medium tracking-[-0.01em] text-foreground">
                    {note.title}
                  </span>
                  <span className="numeric shrink-0 text-[10px] text-subtle-foreground">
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
      data-pointer=""
      className="surface-card flex h-full flex-col p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="chapter-overline">Checklists</p>
          <h2
            id="home-checklists-heading"
            className="mt-2 font-serif text-[1.35rem] leading-tight font-semibold tracking-[-0.02em] text-foreground"
          >
            Open research tasks
          </h2>
        </div>
        <Link
          href="/checklist"
          className="button-ghost inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-caption font-medium text-muted-foreground focus-ring"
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
        <div className="glass-inset mt-5 flex flex-1 flex-col items-start justify-center rounded-[11px] px-4 py-6">
          <p className="font-serif text-ui font-medium text-foreground">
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
                  className="group flex flex-col gap-2 rounded-lg px-2 py-3 outline-none transition-colors duration-150 hover:bg-tint focus-ring"
                >
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="truncate font-serif text-[1.02rem] leading-snug font-medium tracking-[-0.01em] text-foreground">
                      {checklist.title}
                    </span>
                    <span className="numeric shrink-0 text-[10px] text-subtle-foreground">
                      {checklist.doneCount}/{checklist.itemCount}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-full overflow-hidden rounded-full bg-surface-recessed"
                  >
                    <span
                      className="block h-full rounded-full bg-[var(--accent)]"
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
      data-pointer=""
      className="surface-card flex h-full flex-col p-5 sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="chapter-overline">Collections</p>
          <h2
            id="home-collections-heading"
            className="mt-2 font-serif text-[1.35rem] leading-tight font-semibold tracking-[-0.02em] text-foreground"
          >
            Curated threads
          </h2>
        </div>
        <Link
          href="/profile#collections"
          className="button-ghost inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-caption font-medium text-muted-foreground focus-ring"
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
        <div className="glass-inset mt-5 flex flex-1 flex-col items-start justify-center rounded-[11px] px-4 py-6">
          <p className="flex items-center gap-2 font-serif text-ui font-medium text-foreground">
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
                className="group flex items-baseline justify-between gap-3 rounded-lg px-2 py-3 outline-none transition-colors duration-150 hover:bg-tint focus-ring"
              >
                <span className="min-w-0">
                  <span className="block truncate font-serif text-[1.02rem] leading-snug font-medium tracking-[-0.01em] text-foreground">
                    {collection.name}
                  </span>
                  {collection.description ? (
                    <span className="mt-0.5 line-clamp-1 block text-caption text-muted-foreground">
                      {collection.description}
                    </span>
                  ) : null}
                </span>
                <span className="numeric shrink-0 text-[10px] text-subtle-foreground">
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
  const shell = useShell();
  const graph = usePlaygroundGraph("canvas");
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const heroVisualRef = useParallax<HTMLDivElement>({
    scrollRef,
    strength: 0.06,
    max: 42,
  });
  const [scrolled, setScrolled] = React.useState(false);
  const [question, setQuestion] = React.useState("");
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

  function beginInquiry(kind: "observation" | "self-observation") {
    openCreate(kind, [], question);
  }

  function openWebConstellation() {
    shell.setView("web");
    router.push("/playground");
  }

  return (
    <PageScroll
      ref={scrollRef}
      onScroll={(event) => setScrolled(event.currentTarget.scrollTop > 20)}
      data-testid="home-scroll"
    >
      <div className="relative mx-auto w-full max-w-[1320px] px-5 pb-24 sm:px-8 lg:px-10">
        <div
          className={cn(
            "sticky top-0 z-20 -mx-5 mb-6 flex items-center justify-between gap-3 border-b px-5 py-3 transition-[background-color,border-color,box-shadow] duration-300 sm:-mx-8 sm:px-8 lg:-mx-10 lg:px-10",
            scrolled
              ? "glass-chrome border-hairline"
              : "border-transparent bg-transparent",
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="label-mono text-subtle-foreground">01 · Home</span>
            <span className="hidden truncate text-ui-sm text-muted-foreground sm:inline">
              · {session.workspaceName}
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            {scrolled ? (
              <Button asChild variant="secondary" size="sm" className="h-10 gap-1.5">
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
          className="relative isolate grid gap-8 pt-3 pb-10 lg:gap-10 lg:pt-6 lg:pb-14 min-[1400px]:grid-cols-[minmax(0,1.35fr)_minmax(0,0.65fr)] min-[1400px]:items-center"
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -left-24 -z-10 h-[440px] w-[620px] rounded-full bg-[radial-gradient(closest-side,var(--atmosphere-glow),transparent)]"
          />
          <div className="relative z-10">
            <p className="chapter-overline">
              Private workspace · {session.displayName}
            </p>
            <h1
              id="home-welcome"
              className="mt-4 font-serif text-[clamp(2.6rem,5.2vw,4.1rem)] leading-[0.98] font-medium tracking-[-0.035em] text-foreground"
            >
              Welcome back, {firstName}.
            </h1>
            <p className="mt-5 max-w-2xl font-serif text-[clamp(1.5rem,2.5vw,2rem)] leading-[1.14] font-medium tracking-[-0.025em] text-foreground">
              What are you{" "}
              <span className="editorial-italic text-[var(--accent-ink)]">
                curious
              </span>{" "}
              about?
            </p>
            <p className="mt-3 max-w-2xl text-ui leading-relaxed text-muted-foreground sm:text-reading">
              Follow a question, capture an observation before it slips away, or
              return to a thread you left open. Every observation becomes a
              point of departure.
            </p>

            <form
              className="mt-6 w-full max-w-[720px]"
              onSubmit={(event) => {
                event.preventDefault();
                beginInquiry("observation");
              }}
            >
              <label
                htmlFor="home-curiosity-input"
                className="label-mono block pb-2 text-subtle-foreground"
              >
                Begin an observation
              </label>
              <div className="glass-inset flex flex-col gap-2 rounded-[12px] p-2 sm:flex-row sm:flex-nowrap sm:items-center">
                <input
                  id="home-curiosity-input"
                  value={question}
                  onChange={(event) => setQuestion(event.target.value)}
                  maxLength={180}
                  placeholder="Name a phenomenon, question, or term..."
                  className="h-11 min-w-0 flex-1 rounded-[8px] bg-transparent px-3 text-ui text-foreground outline-none placeholder:text-subtle-foreground"
                />
                <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-nowrap">
                  <Button
                    type="submit"
                    size="sm"
                    className="h-10 gap-1.5 px-3.5"
                    aria-label="Begin an observation from this question"
                  >
                    <Compass className="size-4" strokeWidth={1.8} aria-hidden="true" />
                    Begin inquiry
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-10 gap-1.5 px-3"
                    onClick={() => beginInquiry("self-observation")}
                    aria-label="Capture this thought privately"
                  >
                    <Feather className="size-4" strokeWidth={1.8} aria-hidden="true" />
                    Capture privately
                  </Button>
                </div>
              </div>
            </form>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              <Button asChild size="lg" className="h-11 gap-2 px-5 text-ui-sm">
                <Link href="/playground">
                  Explore the Playground
                  <ArrowRight className="size-4" strokeWidth={1.9} aria-hidden="true" />
                </Link>
              </Button>
              <Button
                variant="secondary"
                size="lg"
                className="h-11 px-4 text-ui-sm"
                onClick={() => openCreate("observation")}
              >
                <FileText className="size-4" strokeWidth={1.75} aria-hidden="true" />
                Create an Observation
              </Button>
              <Button
                variant="outline"
                size="lg"
                className="h-11 px-4 text-ui-sm"
                onClick={() => openCreate("self-observation")}
              >
                <Feather className="size-4" strokeWidth={1.75} aria-hidden="true" />
                Capture a Self-Observation
              </Button>
              <Button asChild variant="ghost" size="sm" className="h-10 gap-1.5 px-3">
                <Link href="/intro">
                  <RotateCcw className="size-4" strokeWidth={1.7} aria-hidden="true" />
                  Replay intro
                </Link>
              </Button>
            </div>
          </div>

          <div
            ref={heroVisualRef}
            className="relative mx-auto flex w-full max-w-[500px] items-center justify-center lg:justify-end"
            style={{ transform: "translate3d(0, var(--parallax-y, 0px), 0)" }}
          >
            <div className="relative flex aspect-square w-full items-center justify-center">
              <div
                aria-hidden="true"
                className="absolute inset-[7%] rounded-full border border-[var(--atmosphere-orbit)]"
              />
              <div
                aria-hidden="true"
                className="absolute inset-[19%] rounded-full border border-dashed border-[var(--atmosphere-orbit)]"
              />
              <span
                aria-hidden="true"
                className="absolute top-6 left-1/2 -translate-x-1/2 font-mono text-[9px] tracking-[0.18em] text-subtle-foreground uppercase"
              >
                Fig. 01 — Knowledge sphere
              </span>
              <KnowledgeSphere
                decorative
                className="h-[min(72vw,320px)] w-[min(72vw,320px)] opacity-90 sm:h-[398px] sm:w-[398px]"
              />
              {metrics ? (
                <p className="glass-float absolute bottom-2 left-0 rounded-[10px] border border-hairline px-3.5 py-2 font-mono text-[11px] tracking-[-0.01em] text-muted-foreground sm:bottom-4">
                  {metrics.totalNodes} entities · {metrics.totalRelationships} relationships
                </p>
              ) : null}
            </div>
          </div>
        </section>

        {graph.isError ? (
          <div
            role="alert"
            className="surface-card mb-8 flex flex-wrap items-center justify-between gap-4 px-5 py-4"
          >
            <p className="text-ui text-foreground">
              {toUserMessage(graph.error)}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="h-10"
              onClick={() => void graph.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : null}

        <ScrollReveal>
          <section
            aria-label="Workspace summary"
            className="surface-card grid grid-cols-2 divide-y divide-hairline sm:grid-cols-4 sm:divide-x sm:divide-y-0"
          >
            {summaryStats.map((stat) => (
              <div key={stat.label} className="flex flex-col gap-2 px-5 py-4 sm:px-6">
                <span className="label-mono text-subtle-foreground">
                  {stat.label}
                </span>
                <span className="numeric text-[2.05rem] leading-none font-medium tracking-[-0.035em] text-foreground">
                  {stat.value ?? "—"}
                </span>
              </div>
            ))}
          </section>
        </ScrollReveal>

        <ScrollReveal delay={60}>
          <section
            aria-label="Research practice"
            className="mt-8 grid gap-6 border-y border-hairline py-7 md:grid-cols-3 md:gap-10"
          >
            {PRACTICE.map((item) => (
              <div key={item.title} className="flex items-start gap-4">
                <span className="numeric pt-0.5 text-caption text-[var(--accent-ink)]">
                  {item.number}
                </span>
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 font-serif text-[1.2rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                    <item.icon
                      className="size-4 text-subtle-foreground"
                      strokeWidth={1.7}
                      aria-hidden="true"
                    />
                    {item.title}
                  </h2>
                  <p className="mt-1.5 max-w-[36ch] text-caption leading-relaxed text-muted-foreground">
                    {item.copy}
                  </p>
                </div>
              </div>
            ))}
          </section>
        </ScrollReveal>

        <div className="mt-8 grid gap-5 lg:grid-cols-12">
          <ScrollReveal className="lg:col-span-7">
            <section
              aria-labelledby="home-featured-heading"
              data-pointer=""
              className="surface-card flex h-full flex-col p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="chapter-overline">Continue your research</p>
                  <h2
                    id="home-featured-heading"
                    className="mt-2 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.022em] text-foreground"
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
                  {metrics.featured.map((entity, index) => (
                    <li key={entity.id}>
                      <button
                        type="button"
                        data-glass=""
                        onClick={() => openEntity(entity)}
                        className="home-featured-row group relative flex w-full items-center justify-between gap-4 rounded-[9px] px-2 py-3 text-left outline-none transition-colors duration-150 hover:bg-tint focus-ring"
                        data-index={String(index + 1).padStart(2, "0")}
                      >
                        <span className="min-w-0">
                          <span className="block truncate font-serif text-[1.08rem] leading-snug font-medium tracking-[-0.015em] text-foreground">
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
                          className="size-4 shrink-0 text-subtle-foreground transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[var(--accent-ink)]"
                          strokeWidth={1.7}
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="glass-inset mt-5 flex flex-1 flex-col items-center justify-center rounded-[11px] px-6 py-10 text-center">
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
                    className="mt-4 h-10"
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
              className="surface-card flex h-full flex-col p-5 sm:p-6"
            >
              <p className="chapter-overline">Capture</p>
              <h2
                id="home-capture-heading"
                className="mt-2 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.022em] text-foreground"
              >
                Add a thought now
              </h2>
              <p className="mt-2 text-caption leading-relaxed text-muted-foreground">
                Everything saves immediately to this private demo workspace. No
                AI provider is called.
              </p>
              <div className="mt-4 grid flex-1 gap-2 sm:grid-cols-2">
                {QUICK_CAPTURE.map((item) => (
                  <button
                    key={item.kind}
                    type="button"
                    data-glass=""
                    data-pointer=""
                    onClick={() => openCreate(item.kind)}
                    className="group pointer-lit relative flex min-h-[108px] flex-col items-start gap-1.5 rounded-[11px] border border-hairline bg-surface-raised/60 p-3.5 text-left outline-none transition-[background-color,border-color,transform,box-shadow] duration-150 ease-[var(--ease-out-soft)] hover:-translate-y-px hover:border-[var(--accent-border)] hover:bg-surface-raised focus-ring active:translate-y-0 active:scale-[0.985]"
                  >
                    <span className="flex items-center gap-2 text-ui-sm font-medium tracking-[-0.01em] text-foreground">
                      <span className="flex size-7 items-center justify-center rounded-[7px] border border-hairline bg-surface text-[var(--accent-ink)]">
                        <item.icon className="size-3.5" strokeWidth={1.8} aria-hidden="true" />
                      </span>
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
              className="surface-card flex h-full flex-col p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="chapter-overline">Knowledge graph</p>
                  <h2
                    id="home-graph-heading"
                    className="mt-2 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.022em] text-foreground"
                  >
                    Your knowledge universe
                  </h2>
                  <p className="mt-2 max-w-lg text-caption leading-relaxed text-muted-foreground">
                    {metrics
                      ? `${metrics.totalNodes} entities and ${metrics.totalRelationships} relationships in ${session.workspaceName}. Every line is an authored relationship.`
                      : "Reading the safe workspace projection…"}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-10 gap-1.5"
                    onClick={openWebConstellation}
                  >
                    <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Web constellation
                  </Button>
                  <Button asChild variant="secondary" size="sm" className="h-10 gap-1.5">
                    <Link href="/playground">
                      Open Playground
                      <ArrowRight className="size-4" strokeWidth={1.8} aria-hidden="true" />
                    </Link>
                  </Button>
                </div>
              </div>
              <div className="glass-inset relative mt-5 min-h-[236px] flex-1 overflow-hidden rounded-[11px] p-2">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-[radial-gradient(70%_70%_at_60%_35%,var(--atmosphere-glow),transparent_70%)]"
                />
                {data ? (
                  <MiniGraphPreview
                    nodes={data.projection.nodes}
                    edges={data.projection.edges}
                  />
                ) : (
                  <div className="flex h-full min-h-[220px] items-center justify-center text-ui-sm text-muted-foreground">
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
                Observe deeply. Question freely. Connect endlessly.
              </p>
              <div className="flex flex-wrap items-center gap-1">
                {STUDIO_LINKS.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    data-pointer=""
                    className="pointer-lit relative inline-flex h-10 items-center gap-2 rounded-[9px] px-3.5 text-ui-sm text-muted-foreground transition-colors duration-150 hover:bg-tint hover:text-foreground focus-ring"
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
              className="surface-card p-5 sm:p-6"
            >
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="max-w-2xl">
                  <p className="chapter-overline">Appearance</p>
                  <h2
                    id="home-theme-heading"
                    className="mt-2 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.022em] text-foreground"
                  >
                    Choose your atmosphere
                  </h2>
                  <p className="mt-2 text-caption leading-relaxed text-muted-foreground">
                    Nine designed environments — from pure black Obsidian and
                    gallery-white Pearl to Ember, Glacier, Oxford, Rosé, Abyss
                    and Saffron. Your selection is remembered on this device.
                  </p>
                </div>
                <span className="label-mono text-subtle-foreground">
                  Nine themes · one workstation
                </span>
              </div>
              <ThemeSwitcher variant="cards" className="mt-5" />
            </section>
          </ScrollReveal>
        </div>
      </div>
    </PageScroll>
  );
}
