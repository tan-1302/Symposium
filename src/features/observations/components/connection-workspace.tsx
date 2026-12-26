"use client";

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  LoaderCircle,
  Pencil,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  isSymposiumError,
  toUserMessage,
  type EntityRef,
} from "@/domain/contracts";
import {
  getRelationshipKindLabel,
  getStatusLabel,
} from "@/domain/graph";
import { isSimulatedProvenance } from "@/domain/generation";
import type { ResearchEntry, Stage2Projection } from "@/domain/research";

import {
  CollapsiblePanel,
  EmptyPanel,
  GenericError,
  GenericLoading,
  RelatedEntitiesBody,
  ResearchEntryCard,
  RevisionsSectionBody,
  SourcesSectionBody,
  Stage1ResearchView,
  Stage2ResearchView,
  WorkspaceSection,
} from "@/features/observations/components/workspace-sections";
import { ConnectionVisualization } from "@/features/observations/components/connection-visualization";
import { RevealStage2Dialog } from "@/features/observations/components/reveal-stage2-dialog";
import { ManualSourcesPanel } from "@/features/observations/components/manual-sources-panel";
import { WorkspaceBacklinks } from "@/features/workspace/components/workspace-backlinks";
import { GenerationPanel } from "@/features/generation/components/generation-panel";
import { AttachmentsPanel } from "@/features/observations/components/attachments-panel";
import {
  useManualSources,
} from "@/features/observations/queries/source-queries";
import {
  useAttachmentUrls,
  useEntityAttachments,
} from "@/features/observations/queries/attachment-queries";
import {
  buildConnectionMembers,
  buildRelatedRelationships,
  findRevision,
  formatIsoDate,
  groupResearchEntries,
  revealStateLabel,
} from "@/features/observations/connection-workspace-model";
import { useKnowledgeEditorStore } from "@/features/knowledge/state/knowledge-editor-store";
import { usePlaygroundGraph } from "@/features/playground/queries/use-playground-graph";
import { useGraphSelectionStore } from "@/features/playground/state/graph-selection-store";
import type { ResearchEntryType } from "@/features/research/document-model";
import { DeleteResearchDialog } from "@/features/research/components/delete-research-dialog";
import { ResearchEditorSheet } from "@/features/research/components/research-editor-sheet";
import type { ResearchEditorIntent } from "@/features/research/components/research-editor-sheet";
import {
  useConnectionEntity,
  useConnectionLearning,
  useConnectionRevisions,
  useResearchEntries,
  useRevealStage2,
  useRevisionLearning,
} from "@/features/research/queries/research-queries";

const EMPTY_ATTACHMENTS: never[] = [];

function EntryGroup({
  title,
  entries,
  emptyText,
  disabled,
  onEdit,
  onDelete,
  resolveAttachmentUrl,
}: {
  title: string;
  entries: readonly ResearchEntry[];
  emptyText: string;
  disabled: boolean;
  onEdit: (entry: ResearchEntry) => void;
  onDelete: (entry: ResearchEntry) => void;
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
}) {
  return (
    <div className="mt-8 first:mt-0">
      <div className="mb-3 flex items-baseline justify-between gap-3">
        <h3 className="text-title-lg font-medium tracking-[-0.01em] text-foreground">
          {title}
        </h3>
        <span className="numeric text-caption text-subtle-foreground">
          {entries.length}
        </span>
      </div>
      {entries.length === 0 ? (
        <p className="text-ui-sm leading-relaxed text-subtle-foreground">
          {emptyText}
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          {entries.map((entry) => (
            <ResearchEntryCard
              key={entry.id}
              entry={entry}
              disabled={disabled}
              onEdit={onEdit}
              onDelete={onDelete}
              resolveAttachmentUrl={resolveAttachmentUrl}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function MetadataRow({
  label,
  children,
  mono = false,
}: {
  label: string;
  children: React.ReactNode;
  mono?: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="shrink-0 text-ui-sm text-muted-foreground">{label}</dt>
      <dd
        className={
          mono
            ? "numeric max-w-[62%] truncate text-right text-ui-sm text-foreground"
            : "max-w-[62%] text-right text-ui-sm text-foreground"
        }
      >
        {children}
      </dd>
    </div>
  );
}

export function ConnectionWorkspace({ id }: { id: string }) {
  const entityRef = React.useMemo<EntityRef>(
    () => ({ type: "connection", id }),
    [id],
  );

  const entityQuery = useConnectionEntity(id);
  const entity = entityQuery.data;
  const activeLearning = useConnectionLearning(entityRef, Boolean(entity));
  const revisions = useConnectionRevisions(entityRef, Boolean(entity));
  const [revisionSelection, setRevisionSelection] = React.useState<{
    entityId: string;
    revisionId: string;
  } | null>(null);
  const selectedRevisionId =
    revisionSelection && revisionSelection.entityId === id
      ? revisionSelection.revisionId
      : null;
  const viewingHistorical = selectedRevisionId !== null;
  const revisionLearning = useRevisionLearning(
    entityRef,
    selectedRevisionId,
    Boolean(entity) && viewingHistorical,
  );
  const learning = viewingHistorical ? revisionLearning : activeLearning;
  const activeRevisionId = entity
    ? entity.activeRevisionId
    : (activeLearning.data?.revisionId ?? null);
  const research = useResearchEntries(entityRef, Boolean(entity));
  const manualSources = useManualSources(entityRef, Boolean(entity));
  const attachmentsQuery = useEntityAttachments(entityRef, Boolean(entity));
  const graph = usePlaygroundGraph("canvas");
  const reveal = useRevealStage2(entityRef, activeRevisionId);
  const openEditEntity = useKnowledgeEditorStore((state) => state.openEdit);
  const setSelection = useGraphSelectionStore((state) => state.setSelection);

  const handleSelectRevision = React.useCallback(
    (revisionId: string) => {
      setRevisionSelection(
        revisionId === activeRevisionId
          ? null
          : { entityId: id, revisionId },
      );
    },
    [activeRevisionId, id],
  );
  const handleReturnToCurrent = React.useCallback(() => {
    setRevisionSelection(null);
  }, []);
  const handleRevisionPublished = React.useCallback(() => {
    setRevisionSelection(null);
  }, []);

  const [editorIntent, setEditorIntent] =
    React.useState<ResearchEditorIntent | null>(null);
  const editorSession = React.useRef(0);
  const [deleteTarget, setDeleteTarget] = React.useState<ResearchEntry | null>(
    null,
  );
  const [revealOpen, setRevealOpen] = React.useState(false);
  const [revealError, setRevealError] = React.useState<string | null>(null);
  const [activeSection, setActiveSection] = React.useState("overview");
  const scrollerRef = React.useRef<HTMLDivElement>(null);

  const isSelfString = entity?.kind === "self-string";
  const archived = entity?.status === "archived";

  const learningData = learning.data;
  const activeLearningData = activeLearning.data;
  const sources = React.useMemo(
    () => learningData?.sources ?? [],
    [learningData],
  );
  const activeSources = React.useMemo(
    () => activeLearningData?.sources ?? [],
    [activeLearningData],
  );
  const stage1 = learningData?.stage1 ?? null;
  const activeStage1 = activeLearningData?.stage1 ?? null;
  const stage2: Stage2Projection = learningData?.stage2 ?? {
    state: "not_generated",
    revisionId: null,
  };
  const activeStage2: Stage2Projection = activeLearningData?.stage2 ?? {
    state: "not_generated",
    revisionId: null,
  };
  const currentRevision = findRevision(revisions.data ?? [], activeRevisionId);
  const selectedRevision = findRevision(
    revisions.data ?? [],
    selectedRevisionId,
  );
  const effectiveRevision = findRevision(
    revisions.data ?? [],
    learningData?.revisionId ?? activeRevisionId,
  );
  const simulatedResearch = isSimulatedProvenance(
    effectiveRevision?.provenance ?? currentRevision?.provenance,
  );
  const viewingRevisionNo = viewingHistorical
    ? (selectedRevision?.revisionNo ?? null)
    : null;
  const stage2RevisionNo =
    stage2.state === "locked" || stage2.state === "revealed"
      ? (findRevision(revisions.data ?? [], stage2.revisionId)?.revisionNo ??
        null)
      : null;
  const resolveMemberName = React.useCallback(
    (memberId: string) => {
      const node = graph.data?.snapshot.nodes.find(
        (candidate) => candidate.id === memberId,
      );
      return node?.title ?? null;
    },
    [graph.data],
  );

  const unavailableResearch = research.data?.unavailable ?? [];
  const groups = React.useMemo(
    () => groupResearchEntries(research.data?.entries ?? []),
    [research.data],
  );
  const attachments = attachmentsQuery.data ?? EMPTY_ATTACHMENTS;
  const attachmentUrls = useAttachmentUrls(entityRef, attachments);
  const resolveAttachmentUrl = React.useCallback(
    (attachmentId: string) => attachmentUrls.get(attachmentId) ?? null,
    [attachmentUrls],
  );
  const manualSourceIds = React.useMemo(
    () => new Set((manualSources.data ?? []).map((item) => item.id)),
    [manualSources.data],
  );
  const generatedSources = React.useMemo(
    () => sources.filter((source) => !manualSourceIds.has(source.id)),
    [sources, manualSourceIds],
  );
  const relatedRelationships = React.useMemo(
    () => buildRelatedRelationships(graph.data?.snapshot, id),
    [graph.data, id],
  );
  const connectionMembers = React.useMemo(
    () => buildConnectionMembers(graph.data?.snapshot, entity?.memberIds ?? []),
    [graph.data, entity?.memberIds],
  );
  const generationPrompt = React.useMemo(() => {
    if (!entity) return undefined;
    const parts = [entity.title?.trim(), entity.safeSummary?.trim()].filter(
      Boolean,
    );
    if (connectionMembers.length > 0) {
      parts.push(
        `Members:\n${connectionMembers
          .map((member) =>
            member.safeSummary
              ? `- ${member.title}: ${member.safeSummary}`
              : `- ${member.title}`,
          )
          .join("\n")}`,
      );
    }
    return parts.join("\n\n");
  }, [entity, connectionMembers]);

  React.useEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller || !entity) return;
    const sectionIds = isSelfString
      ? [
          "overview",
          "personal-research",
          "mathematical",
          "optional-stages",
          "members",
          "related",
          "sources",
          "attachments",
          "notes-activity",
          "revisions",
        ]
      : [
          "overview",
          "stage-1",
          "personal-research",
          "stage-2",
          "members",
          "related",
          "sources",
          "attachments",
          "notes-activity",
          "revisions",
        ];

    function syncActiveSection() {
      if (!scroller) return;
      const threshold = scroller.getBoundingClientRect().top + 150;
      let current = sectionIds[0] ?? "overview";
      for (const sectionId of sectionIds) {
        const element = scroller.querySelector<HTMLElement>(`#${sectionId}`);
        if (element && element.getBoundingClientRect().top <= threshold) {
          current = sectionId;
        }
      }
      setActiveSection((previous) => (previous === current ? previous : current));
    }

    scroller.addEventListener("scroll", syncActiveSection, { passive: true });
    return () => scroller.removeEventListener("scroll", syncActiveSection);
  }, [id, entity, isSelfString]);

  const selectEntityForPlayground = React.useCallback(() => {
    if (!entity) return;
    setSelection({
      type: "edge",
      relationshipId: entity.id,
      relationshipKind: entity.kind,
    });
  }, [entity, setSelection]);

  function openCreateEditor(entryType: ResearchEntryType) {
    if (!entity || archived) return;
    editorSession.current += 1;
    setEditorIntent({
      sessionId: editorSession.current,
      mode: "create",
      entityRef,
      entityKind: entity.kind,
      entryType,
    });
  }

  function openEditEditor(entry: ResearchEntry) {
    if (archived) return;
    editorSession.current += 1;
    setEditorIntent({
      sessionId: editorSession.current,
      mode: "edit",
      entityRef,
      entityKind: entity?.kind ?? "connection",
      entryType: entry.type,
      entry,
    });
  }

  async function confirmReveal() {
    if (stage2.state !== "locked") return;
    setRevealError(null);
    try {
      await reveal.mutateAsync(stage2.revisionId);
      setRevealOpen(false);
    } catch (error) {
      setRevealError(isSymposiumError(error) ? error.message : toUserMessage(error));
    }
  }

  if (entityQuery.isPending) {
    return (
      <div
        data-testid="connection-workspace"
        data-workspace-state="loading"
        className="flex h-full items-center justify-center bg-canvas p-6"
      >
        <p
          role="status"
          className="glass-inset flex items-center gap-2.5 rounded-2xl px-5 py-4 text-ui-sm text-muted-foreground"
        >
          <LoaderCircle
            className="size-5 animate-spin motion-reduce:animate-none"
            aria-hidden="true"
          />
          Loading research workspace…
        </p>
      </div>
    );
  }

  if (entityQuery.isError || !entity) {
    const notFound =
      isSymposiumError(entityQuery.error) &&
      entityQuery.error.code === "not_found";
    return (
      <div
        data-testid="connection-workspace"
        data-workspace-state={notFound ? "not-found" : "error"}
        className="scrollbar-subtle flex h-full items-center justify-center overflow-y-auto bg-canvas px-5 py-16"
      >
        <div className="glass-inset w-full max-w-md rounded-3xl px-6 py-9 text-center">
          {notFound ? (
            <>
              <p className="label-mono text-subtle-foreground">
                {isSelfString ? "Self-String workspace" : "Connection workspace"}
              </p>
              <h1 className="mt-3 font-serif text-[1.85rem] leading-tight font-semibold text-foreground">
                {isSelfString ? "Self-String not found" : "Connection not found"}
              </h1>
              <p className="mt-3 text-ui leading-relaxed text-muted-foreground">
                This {isSelfString ? "self-string" : "connection"} does not exist in your private workspace, or it
                is not available to this session. No data from another workspace
                is shown.
              </p>
              <Button asChild variant="secondary" size="sm" className="mt-6">
                <Link href="/playground">
                  <ArrowLeft className="size-4" aria-hidden="true" />
                  Back to Playground
                </Link>
              </Button>
            </>
          ) : (
            <>
              <AlertTriangle
                className="mx-auto size-6 text-muted-foreground"
                strokeWidth={1.75}
                aria-hidden="true"
              />
              <h1 className="mt-3 text-title-lg font-medium text-foreground">
                Workspace could not be loaded
              </h1>
              <p role="alert" className="mt-2 text-ui-sm leading-relaxed text-muted-foreground">
                {toUserMessage(entityQuery.error)}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => void entityQuery.refetch()}
                >
                  Retry
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href="/playground">Back to Playground</Link>
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    );
  }

  const kindLabel = getRelationshipKindLabel(entity.kind);
  const navItems: readonly { id: string; label: string }[] = isSelfString
    ? [
        { id: "overview", label: "Original rationale" },
        { id: "personal-research", label: "Personal research" },
        { id: "mathematical", label: "Mathematical exploration" },
        { id: "optional-stages", label: "Optional stages" },
        { id: "members", label: "Connected entities" },
        { id: "related", label: "Related knowledge" },
        { id: "sources", label: "Sources" },
        { id: "attachments", label: "Attachments" },
        { id: "notes-activity", label: "Notes & activity" },
        { id: "revisions", label: "Revisions" },
      ]
    : [
        { id: "overview", label: "Overview" },
        { id: "stage-1", label: "Stage 1" },
        { id: "personal-research", label: "Personal research" },
        { id: "stage-2", label: "Stage 2" },
        { id: "members", label: "Connected entities" },
        { id: "related", label: "Connections & self-strings" },
        { id: "sources", label: "Sources" },
        { id: "attachments", label: "Attachments" },
        { id: "notes-activity", label: "Notes & activity" },
        { id: "revisions", label: "Revisions" },
      ];

  const researchDisabled = Boolean(archived);
  const otherEntries = groups.all.filter((entry) => entry.type !== "hypothesis");

  function handleSectionNav(
    event: React.MouseEvent<HTMLAnchorElement>,
    sectionId: string,
  ) {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    event.preventDefault();
    setActiveSection(sectionId);
    const target = scrollerRef.current?.querySelector<HTMLElement>(
      `#${sectionId}`,
    );
    if (!target) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    target.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
      block: "start",
    });
    try {
      window.history.replaceState(
        null,
        "",
        `${window.location.pathname}${window.location.search}#${sectionId}`,
      );
    } catch {
      // Ignore history failures in constrained environments.
    }
    const heading =
      target.querySelector<HTMLElement>(`#${sectionId}-heading`) ?? target;
    if (!heading.hasAttribute("tabindex")) heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }

  return (
    <div
      ref={scrollerRef}
      data-testid="connection-workspace"
      data-workspace-state="ready"
      data-entity-kind={entity.kind}
      data-entity-id={entity.id}
      data-viewing-revision={selectedRevisionId ?? ""}
      className="scrollbar-subtle h-full overflow-y-auto bg-canvas"
    >
      <header className="glass-chrome sticky top-0 z-30 border-b border-hairline">
        <div className="mx-auto flex h-16 w-full max-w-[1360px] items-center justify-between gap-3 px-5 sm:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <Button asChild variant="ghost" size="sm" className="-ml-2">
              <Link href="/playground" onClick={selectEntityForPlayground}>
                <ArrowLeft className="size-4" aria-hidden="true" />
                Playground
              </Link>
            </Button>
            <span className="hidden h-4 w-px bg-hairline sm:block" aria-hidden="true" />
            <span className="label-mono hidden truncate text-subtle-foreground sm:block">
              {isSelfString ? "Self-String workspace" : "Connection workspace"}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="outline" className="hidden sm:inline-flex">
              {kindLabel}
            </Badge>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={archived}
              title={archived ? "Archived relationships are read-only" : undefined}
              onClick={() => openEditEntity(entityRef)}
            >
              <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Edit details
            </Button>
          </div>
        </div>
      </header>

      <nav
        aria-label="Workspace sections"
        className="glass-chrome sticky top-16 z-20 border-b border-hairline"
      >
        <div className="scrollbar-subtle mx-auto flex w-full max-w-[1360px] items-center gap-1 overflow-x-auto px-3 py-2 sm:px-6">
          {navItems.map((item) => {
            const active = activeSection === item.id;
            return (
              <a
                key={item.id}
                href={`#${item.id}`}
                aria-current={active ? "location" : undefined}
                onClick={(event) => handleSectionNav(event, item.id)}
                className={
                  active
                    ? "glass-inset inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-ui-sm font-medium text-foreground outline-none focus-ring"
                    : "inline-flex h-9 shrink-0 items-center rounded-full px-3.5 text-ui-sm text-muted-foreground transition-colors hover:bg-surface-hover/70 hover:text-foreground focus-ring"
                }
              >
                {item.label}
              </a>
            );
          })}
        </div>
      </nav>

      <div className="mx-auto w-full max-w-[1360px] px-5 pb-28 sm:px-8">
        <div className="motion-rise-enter pt-8 sm:pt-10">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{kindLabel}</Badge>
            <Badge tone={archived ? "solid" : "outline"}>
              {getStatusLabel(entity.status)}
            </Badge>
            {isSelfString ? <Badge tone="neutral">Private</Badge> : null}
            {archived ? <Badge tone="solid">Archived · read-only</Badge> : null}
          </div>

          <h1 className="mt-4 max-w-[30ch] font-serif text-[2.2rem] leading-[1.12] font-semibold tracking-[-0.025em] text-foreground sm:text-[2.6rem]">
            {entity.title ?? (isSelfString ? "Untitled self-string" : "Untitled connection")}
          </h1>

          {!isSelfString ? (
            <p className="mt-4 max-w-[68ch] text-[18px] leading-[1.7] text-muted-foreground">
              {entity.safeSummary || "No safe summary has been authored yet."}
            </p>
          ) : null}

          <div className="mt-5 flex flex-wrap items-center gap-2">
            {connectionMembers.length > 0 ? (
              <>
                {connectionMembers.map((member) => (
                  <Badge key={member.id} tone="outline">
                    {member.kindLabel}: {member.title}
                  </Badge>
                ))}
              </>
            ) : (
              <Badge tone="outline">No connected entities</Badge>
            )}
          </div>

          <dl className="mt-6 flex flex-wrap gap-x-7 gap-y-2 text-ui-sm text-subtle-foreground">
            <div>
              <dt className="label-mono mr-2 inline">Updated</dt>
              <dd className="inline">{formatIsoDate(entity.updatedAt)}</dd>
            </div>
            <div>
              <dt className="label-mono mr-2 inline">Revision</dt>
              <dd className="inline">
                {currentRevision
                  ? `Revision ${currentRevision.revisionNo}`
                  : "None"}
              </dd>
            </div>
            <div>
              <dt className="label-mono mr-2 inline">Identifier</dt>
              <dd className="numeric inline">{entity.id}</dd>
            </div>
          </dl>
        </div>

        <div className="mt-8 grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,860px)_minmax(260px,300px)] lg:justify-between">
          <div className="min-w-0">
            {archived ? (
              <p
                role="status"
                className="glass-inset mb-6 rounded-2xl px-4 py-3 text-ui-sm leading-relaxed text-muted-foreground"
              >
                This {isSelfString ? "self-string" : "connection"} is archived. Its personal research, revisions
                and sources remain preserved and are shown read-only.
              </p>
            ) : null}

            {viewingHistorical ? (
              <div
                role="status"
                data-testid="historical-revision-banner"
                className="glass-inset mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3"
              >
                <p className="max-w-[62ch] text-ui-sm leading-relaxed text-muted-foreground">
                  Viewing historical Revision {viewingRevisionNo ?? "…"}. Stage
                  1, Stage 2 and sources below belong to this exact revision;
                  the active revision is{" "}
                  {currentRevision
                    ? `Revision ${currentRevision.revisionNo}`
                    : "not set"}
                  . Each revision keeps its own reveal state.
                </p>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleReturnToCurrent}
                >
                  Return to current revision
                </Button>
              </div>
            ) : null}

              {isSelfString ? (
                <>
                  <WorkspaceSection
                    id="overview"
                    eyebrow="Overview"
                    title="Original rationale and context"
                    description="Your personal rationale for linking these entities is preserved exactly as written. Metadata edits never rewrite it."
                  >
                    <ConnectionVisualization
                      snapshot={graph.data?.snapshot}
                      entity={{ id: entity.id, kind: entity.kind, memberIds: entity.memberIds }}
                    />
                    <div className="surface-card overflow-hidden rounded-3xl mt-6">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <p className="label-mono text-subtle-foreground">
                          Original rationale · preserved exactly
                        </p>
                      </div>
                      <Badge tone="outline">Private</Badge>
                    </div>
                    <div className="px-5 py-5 sm:px-7">
                      <p className="whitespace-pre-wrap text-[17px] leading-[1.8] text-muted-foreground">
                        {entity.rationale ||
                          "No rationale was captured for this Self-String."}
                      </p>
                    </div>
                  </div>
                  <div className="mt-8">
                    <dl className="divide-y divide-hairline border-y border-hairline">
                      <MetadataRow label="Connected entities">
                        {connectionMembers.length === 0
                          ? "None"
                          : connectionMembers.map((m, i) => (
                              <span key={m.id}>
                                {i > 0 && ", "}{m.title} ({m.kindLabel})
                              </span>
                            ))}
                      </MetadataRow>
                      <MetadataRow label="Styling">
                        Tone: {entity.style.tone}, Weight: {entity.style.weight}, Dash: {entity.style.dash}
                      </MetadataRow>
                      <MetadataRow label="Created">
                        {formatIsoDate(entity.createdAt)}
                      </MetadataRow>
                      <MetadataRow label="Original rationale">
                        {entity.rationale
                          ? "Preserved exactly"
                          : "No original rationale captured"}
                      </MetadataRow>
                    </dl>
                  </div>
                </WorkspaceSection>
              </>
            ) : (
              <WorkspaceSection
                id="overview"
                eyebrow="Overview"
                title="Workspace orientation"
                description="Historical framing, personal investigation and model-generated explanations live in distinct layers; generated content is not externally verified. Stage 2 is withheld until you explicitly reveal it."
              >
                <ConnectionVisualization
                  snapshot={graph.data?.snapshot}
                  entity={{ id: entity.id, kind: entity.kind, memberIds: entity.memberIds }}
                />
                <dl className="divide-y divide-hairline border-y border-hairline mt-6">
                  <MetadataRow label="Kind">{kindLabel}</MetadataRow>
                  <MetadataRow label="Status">{getStatusLabel(entity.status)}</MetadataRow>
                  <MetadataRow label="Connected entities">
                    {connectionMembers.length === 0
                      ? "None"
                      : connectionMembers.map((m, i) => (
                          <span key={m.id}>
                            {i > 0 && ", "}{m.title} ({m.kindLabel})
                          </span>
                        ))}
                  </MetadataRow>
                  <MetadataRow label="Current revision">
                    {currentRevision
                      ? `Revision ${currentRevision.revisionNo}`
                      : "No published revision yet"}
                  </MetadataRow>
                  <MetadataRow label="Stage 2 state">
                    {activeLearning.isPending
                      ? "Loading…"
                      : activeLearning.isError
                        ? "Unavailable"
                        : revealStateLabel(activeStage2.state)}
                  </MetadataRow>
                  <MetadataRow label="Personal research entries">
                    {research.data
                      ? unavailableResearch.length > 0
                        ? `${groups.all.length} valid · ${unavailableResearch.length} unavailable`
                        : String(groups.all.length)
                      : "Loading…"}
                  </MetadataRow>
                  <MetadataRow label="Sources available">
                    {activeLearning.data
                      ? String(activeSources.length)
                      : "Loading…"}
                  </MetadataRow>
                </dl>
              </WorkspaceSection>
            )}

            {!isSelfString ? (
              <WorkspaceSection
                id="stage-1"
                eyebrow="Stage 1"
                title="Historical problem and investigation"
                description="The original context, intellectual bottleneck and questions that frame the inquiry — presented without the solution."
                actions={
                  simulatedResearch ? (
                    <Badge tone="neutral" data-testid="simulated-research-badge">
                      Simulated demo research
                    </Badge>
                  ) : undefined
                }
              >
                {!viewingHistorical ? (
                  <GenerationPanel
                    key={entity.id}
                    entityRef={entityRef}
                    entityKind={entity.kind}
                    entityVersion={entity.version}
                    archived={archived}
                    hasExistingRevision={Boolean(activeRevisionId)}
                    activeRevisionId={activeRevisionId}
                    generationPrompt={generationPrompt}
                    onRevisionPublished={handleRevisionPublished}
                  />
                ) : null}
                {learning.isPending ? (
                  <GenericLoading label="Loading Stage 1 research…" />
                ) : learning.isError ? (
                  <GenericError
                    message={toUserMessage(learning.error)}
                    onRetry={() => void learning.refetch()}
                  />
                ) : (
                  <Stage1ResearchView
                    stage1={stage1}
                    sources={sources}
                    isSelf={false}
                  />
                )}
              </WorkspaceSection>
            ) : null}

            <WorkspaceSection
              id="personal-research"
              eyebrow="Personal research"
              title={
                isSelfString
                  ? "Questions, investigations and reflections"
                  : "Hypotheses and research entries"
              }
              description={
                isSelfString
                  ? "Your own line of inquiry, kept separate from your original rationale and from optional generated research."
                  : "Your hypotheses, investigations and reflections. Generated research never overwrites these entries."
              }
              actions={
                <>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={researchDisabled}
                    onClick={() => openCreateEditor("hypothesis")}
                  >
                    {isSelfString ? "New question" : "New hypothesis"}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={researchDisabled}
                    onClick={() => openCreateEditor("investigation")}
                  >
                    New investigation
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={researchDisabled}
                    onClick={() => openCreateEditor("raw_thought")}
                  >
                    New reflection
                  </Button>
                </>
              }
            >
              {research.isPending ? (
                <GenericLoading label="Loading personal research…" />
              ) : research.isError ? (
                <GenericError
                  message={toUserMessage(research.error)}
                  onRetry={() => void research.refetch()}
                />
              ) : groups.all.length === 0 && unavailableResearch.length === 0 ? (
                <EmptyPanel title="No personal research yet">
                  {isSelfString
                    ? "Write a follow-up question, an investigation or a reflection. No AI, dimension or taxonomy is required."
                    : "Record your first hypothesis or investigation note before or after revealing Stage 2. Your entries remain independent of generated research."}
                </EmptyPanel>
              ) : (
                <>
                  {unavailableResearch.length > 0 ? (
                    <div className="mb-6 flex flex-col gap-3">
                      <h3 className="text-title-lg font-medium tracking-[-0.01em] text-foreground">
                        Unavailable research entries
                      </h3>
                      <p className="text-ui-sm leading-relaxed text-muted-foreground">
                        These stored documents use an unsupported version or
                        structure. They are preserved unchanged in storage and
                        do not block your other research entries.
                      </p>
                      {unavailableResearch.map((item) => (
                        <article
                          key={item.id}
                          data-unavailable-research={item.id}
                          className="rounded-2xl border border-dashed border-hairline px-5 py-4"
                        >
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="outline">Unavailable</Badge>
                            {item.type ? (
                              <Badge tone="neutral">
                                {item.type.replace("_", " ")}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="mt-2 text-ui font-medium text-foreground">
                            This research entry cannot be safely displayed
                          </p>
                          <p className="mt-1 text-ui-sm leading-relaxed text-muted-foreground">
                            {item.message}
                          </p>
                          <p className="numeric mt-2 text-caption text-subtle-foreground">
                            {item.id}
                          </p>
                        </article>
                      ))}
                    </div>
                  ) : null}
                  {groups.all.length === 0 ? (
                    <p className="text-ui-sm text-subtle-foreground">
                      No valid personal research entries yet.
                    </p>
                  ) : isSelfString ? (
                <>
                  <EntryGroup
                    title="Follow-up questions & hypotheses"
                    entries={groups.hypotheses}
                    emptyText="No follow-up questions or hypotheses yet."
                    disabled={researchDisabled}
                    onEdit={openEditEditor}
                    onDelete={setDeleteTarget}
                    resolveAttachmentUrl={resolveAttachmentUrl}
                  />
                  <EntryGroup
                    title="Personal investigations"
                    entries={groups.investigations}
                    emptyText="No investigations recorded yet."
                    disabled={researchDisabled}
                    onEdit={openEditEditor}
                    onDelete={setDeleteTarget}
                    resolveAttachmentUrl={resolveAttachmentUrl}
                  />
                  <EntryGroup
                    title="Personal reflections"
                    entries={groups.reflections}
                    emptyText="No personal reflections recorded yet."
                    disabled={researchDisabled}
                    onEdit={openEditEditor}
                    onDelete={setDeleteTarget}
                    resolveAttachmentUrl={resolveAttachmentUrl}
                  />
                </>
              ) : (
                <>
                  <EntryGroup
                    title="Personal hypotheses"
                    entries={groups.hypotheses}
                    emptyText="No personal hypotheses yet. Capture your own explanation before revealing Stage 2."
                    disabled={researchDisabled}
                    onEdit={openEditEditor}
                    onDelete={setDeleteTarget}
                    resolveAttachmentUrl={resolveAttachmentUrl}
                  />
                  <EntryGroup
                    title="Research entries"
                    entries={otherEntries}
                    emptyText="No investigation or reflection entries yet."
                    disabled={researchDisabled}
                    onEdit={openEditEditor}
                    onDelete={setDeleteTarget}
                    resolveAttachmentUrl={resolveAttachmentUrl}
                  />
                </>
                  )}
                </>
              )}
            </WorkspaceSection>

            {isSelfString ? (
              <WorkspaceSection
                id="mathematical"
                eyebrow="Mathematical exploration"
                title="Equations, derivations and working"
                description="Entries that contain inline or block mathematics, rendered with KaTeX from the exact stored LaTeX source."
                actions={
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={researchDisabled}
                    onClick={() => openCreateEditor("investigation")}
                  >
                    Add mathematical exploration
                  </Button>
                }
              >
                {research.isPending ? (
                  <GenericLoading label="Loading mathematical exploration…" />
                ) : research.isError ? (
                  <GenericError
                    message={toUserMessage(research.error)}
                    onRetry={() => void research.refetch()}
                  />
                ) : groups.mathematical.length === 0 ? (
                  <EmptyPanel title="No mathematical exploration yet">
                    Add an investigation or question containing an inline or
                    block equation. The exact LaTeX source is stored and copied
                    unchanged.
                  </EmptyPanel>
                ) : (
                  <div className="flex flex-col gap-4">
                    {groups.mathematical.map((entry) => (
                      <ResearchEntryCard
                        key={entry.id}
                        entry={entry}
                        disabled={researchDisabled}
                        onEdit={openEditEditor}
                        onDelete={setDeleteTarget}
                        resolveAttachmentUrl={resolveAttachmentUrl}
                      />
                    ))}
                  </div>
                )}
              </WorkspaceSection>
            ) : null}

            {!isSelfString ? (
              <WorkspaceSection
                id="stage-2"
                eyebrow="Stage 2"
                title="Generated solution"
                description="The model-generated solution and subsequent developments for the current revision; not externally verified. Locked content is never sent to the browser until you reveal it."
                actions={
                  simulatedResearch ? (
                    <Badge tone="neutral">Simulated demo research</Badge>
                  ) : undefined
                }
              >
                {learning.isPending ? (
                  <GenericLoading label="Loading Stage 2 state…" />
                ) : learning.isError ? (
                  <GenericError
                    message={toUserMessage(learning.error)}
                    onRetry={() => void learning.refetch()}
                  />
                ) : (
                  <Stage2ResearchView
                    stage2={stage2}
                    sources={sources}
                    revisionNo={stage2RevisionNo}
                    isSelf={false}
                    onReveal={() => {
                      setRevealError(null);
                      setRevealOpen(true);
                    }}
                    entityRef={entityRef}
                    entityTitle={entity?.title ?? "Connection"}
                  />
                )}
              </WorkspaceSection>
            ) : (
              <WorkspaceSection
                id="optional-stages"
                eyebrow="Optional research stages"
                title="AI research, only if you choose it"
                description="Self-Strings work fully without AI. Any research stage here is optional and never replaces your original rationale or personal entries."
              >
                {learning.isPending ? (
                  <GenericLoading label="Loading research stages…" />
                ) : learning.isError ? (
                  <GenericError
                    message={toUserMessage(learning.error)}
                    onRetry={() => void learning.refetch()}
                  />
                ) : (
                  <div>
                    <h3 className="text-title-lg font-medium tracking-[-0.01em] text-foreground">
                      Stage 1 · Research framing
                    </h3>
                    <div className="mt-3">
                      <Stage1ResearchView
                        stage1={stage1}
                        sources={sources}
                        isSelf
                      />
                    </div>
                    <h3 className="mt-10 text-title-lg font-medium tracking-[-0.01em] text-foreground">
                      Stage 2 · Solution
                    </h3>
                    <div className="mt-3">
                      <Stage2ResearchView
                        stage2={stage2}
                        sources={sources}
                        revisionNo={stage2RevisionNo}
                        isSelf
                        onReveal={() => {
                          setRevealError(null);
                          setRevealOpen(true);
                        }}
                        entityRef={entityRef}
                        entityTitle={entity?.title ?? "Connection"}
                      />
                    </div>
                  </div>
                )}
              </WorkspaceSection>
            )}

            <WorkspaceSection
              id="members"
              eyebrow="Connected entities"
              title="Members of this relationship"
              description="All entities participating in this connection. Navigate to their workspaces to explore their research."
            >
              {connectionMembers.length === 0 ? (
                <EmptyPanel title="No connected entities">
                  This relationship has no accessible member entities.
                </EmptyPanel>
              ) : (
                <ul className="divide-y divide-hairline">
                  {connectionMembers.map((member) => (
                    <li key={member.id} className="py-4 first:pt-0 last:pb-0">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge tone="outline">{member.kindLabel}</Badge>
                            <Badge tone="neutral">{getStatusLabel(member.status)}</Badge>
                            <span className="text-caption text-subtle-foreground">
                              Member {member.ordinal + 1}
                            </span>
                          </div>
                          <h3 className="mt-2 text-ui-lg font-medium text-foreground">
                            {member.title}
                          </h3>
                          <p className="mt-1 text-ui-sm text-subtle-foreground">
                            Dimension: {member.dimensionLabel ?? "Unassigned"}
                          </p>
                          {member.safeSummary ? (
                            <p className="mt-2 max-w-[68ch] text-ui leading-relaxed text-muted-foreground">
                              {member.safeSummary}
                            </p>
                          ) : null}
                        </div>
                        <Link
                          href={`/observations/${member.id}`}
                          className="glass glass-interactive shrink-0 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-ui-sm text-foreground outline-none focus-ring"
                        >
                          Open workspace
                          <ArrowUpRight className="size-3.5" aria-hidden="true" />
                        </Link>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </WorkspaceSection>

            <WorkspaceSection
              id="related"
              eyebrow="Related knowledge"
              title="Connections and self-strings"
              description="Structured connections and personal self-strings that involve this relationship's members."
            >
              <RelatedEntitiesBody
                relationships={relatedRelationships}
                isPending={graph.isPending}
                error={graph.error}
                onRetry={() => void graph.refetch()}
              />
            </WorkspaceSection>

            <WorkspaceSection
              id="sources"
              eyebrow="Sources"
              title="Available sources"
              description="Only sources authorized for the current stage and revision are listed. Post-reveal sources never appear before a reveal."
              actions={
                simulatedResearch ? (
                  <Badge tone="neutral">Simulated demo research</Badge>
                ) : undefined
              }
            >
              {learning.isPending ? (
                <GenericLoading label="Loading sources…" />
              ) : learning.isError ? (
                <GenericError
                  message={toUserMessage(learning.error)}
                  onRetry={() => void learning.refetch()}
                />
              ) : generatedSources.length === 0 ? (
                <p className="rounded-2xl border border-dashed border-hairline px-4 py-6 text-center text-ui-sm text-muted-foreground">
                  No generated research sources are available for the current
                  stage. Manual sources below are independent of generated
                  revisions.
                </p>
              ) : (
                <SourcesSectionBody
                  sources={generatedSources}
                  isLocked={stage2.state === "locked"}
                />
              )}
              <ManualSourcesPanel
                entityRef={entityRef}
                items={manualSources.data ?? []}
                isPending={manualSources.isPending}
                error={manualSources.error}
                onRetry={() => void manualSources.refetch()}
                archived={researchDisabled}
              />
            </WorkspaceSection>

            <WorkspaceSection
              id="attachments"
              eyebrow="Attachments"
              title="Local attachments"
              description="Validated files are stored in this demo workspace and read only through authorized repository methods."
            >
              <AttachmentsPanel
                entityRef={entityRef}
                attachments={attachments}
                urls={attachmentUrls}
                isPending={attachmentsQuery.isPending}
                error={attachmentsQuery.error}
                onRetry={() => void attachmentsQuery.refetch()}
                archived={researchDisabled}
              />
            </WorkspaceSection>

            <WorkspaceSection
              id="notes-activity"
              eyebrow="Notes & activity"
              title="Notes and tasks"
              description="Backlinks use the real local workspace contracts. Only safe note metadata and checklist task fields are shown; private note bodies stay in the notebook."
            >
              <WorkspaceBacklinks entityRef={entityRef} />
            </WorkspaceSection>

            <WorkspaceSection
              id="revisions"
              eyebrow="Research log"
              title="Research revision information"
              description="Safe metadata about published revisions. No hidden stage content is included in this history."
            >
              <RevisionsSectionBody
                revisions={revisions.data ?? []}
                currentRevisionId={activeRevisionId}
                selectedRevisionId={selectedRevisionId}
                isPending={revisions.isPending}
                error={revisions.error}
                onRetry={() => void revisions.refetch()}
                onSelectRevision={handleSelectRevision}
                onReturnToCurrent={handleReturnToCurrent}
                resolveMemberName={resolveMemberName}
              />
            </WorkspaceSection>
          </div>

          <aside className="order-2 flex flex-col gap-5 lg:sticky lg:top-36 lg:self-start">
            <div className="surface-card rounded-2xl px-4 py-1">
              <CollapsiblePanel title="Workspace details">
                <dl className="divide-y divide-hairline">
                  <MetadataRow label="Kind">{kindLabel}</MetadataRow>
                  <MetadataRow label="Status">
                    {getStatusLabel(entity.status)}
                  </MetadataRow>
                  <MetadataRow label="Connected entities">
                    {connectionMembers.length === 0
                      ? "None"
                      : connectionMembers.map((m, i) => (
                          <span key={m.id}>
                            {i > 0 && ", "}{m.title} ({m.kindLabel})
                          </span>
                        ))}
                  </MetadataRow>
                  {isSelfString ? (
                    <>
                      <MetadataRow label="Styling">
                        Tone: {entity.style.tone}, Weight: {entity.style.weight}, Dash: {entity.style.dash}
                      </MetadataRow>
                    </>
                  ) : null}
                  <MetadataRow label="Version">
                    v{entity.version}
                  </MetadataRow>
                  <MetadataRow label="Created">
                    {formatIsoDate(entity.createdAt)}
                  </MetadataRow>
                  <MetadataRow label="Updated">
                    {formatIsoDate(entity.updatedAt)}
                  </MetadataRow>
                  <MetadataRow label="Identifier" mono>
                    <span title={entity.id}>{entity.id}</span>
                  </MetadataRow>
                </dl>
              </CollapsiblePanel>

              <CollapsiblePanel title="Research status">
                <dl className="divide-y divide-hairline">
                  <MetadataRow label="Current revision">
                    {currentRevision
                      ? `Revision ${currentRevision.revisionNo}`
                      : "None"}
                  </MetadataRow>
                  <MetadataRow label="Stage 1">
                    {activeLearning.isPending
                      ? "Loading…"
                      : activeStage1
                        ? "Available"
                        : "Not available"}
                  </MetadataRow>
                  <MetadataRow label="Stage 2">
                    {activeLearning.isPending
                      ? "Loading…"
                      : revealStateLabel(activeStage2.state)}
                  </MetadataRow>
                  <MetadataRow label="Sources">
                    {activeLearning.data
                      ? String(activeSources.length)
                      : "Loading…"}
                  </MetadataRow>
                  <MetadataRow label="Personal entries">
                    {research.data
                      ? unavailableResearch.length > 0
                        ? `${groups.all.length} valid · ${unavailableResearch.length} unavailable`
                        : String(groups.all.length)
                      : "Loading…"}
                  </MetadataRow>
                </dl>
              </CollapsiblePanel>

              <CollapsiblePanel title="Related entities" defaultOpen={false}>
                {graph.isPending ? (
                  <p className="text-ui-sm text-subtle-foreground">Loading…</p>
                ) : relatedRelationships.length === 0 ? (
                  <p className="text-ui-sm leading-relaxed text-subtle-foreground">
                    No connections or self-strings yet.
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {relatedRelationships.flatMap((relationship) =>
                      relationship.relatedEntities.map((related) => (
                        <li key={`${relationship.id}:${related.id}`}>
                          <Link
                            href={`/observations/${related.id}`}
                            className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-ui-sm text-muted-foreground transition-colors hover:bg-surface-hover hover:text-foreground focus-ring"
                          >
                            <span className="max-w-[18rem] truncate">{related.title}</span>
                            <span className="label-mono text-subtle-foreground">
                              {related.kind === "observation" ? "Observation" : "Self"}
                            </span>
                            <ArrowUpRight
                              className="size-3.5 shrink-0"
                              aria-hidden="true"
                            />
                          </Link>
                        </li>
                      )),
                    )}
                  </ul>
                )}
              </CollapsiblePanel>
            </div>

            <Button asChild variant="secondary" size="sm" className="justify-between">
              <Link href="/playground" onClick={selectEntityForPlayground}>
                Return to Playground
                <ArrowUpRight className="size-4" aria-hidden="true" />
              </Link>
            </Button>
          </aside>
        </div>
      </div>

      {editorIntent ? (
        <ResearchEditorSheet
          key={editorIntent.sessionId}
          intent={editorIntent}
          onClose={() => setEditorIntent(null)}
          onSaved={() => setEditorIntent(null)}
        />
      ) : null}

      {deleteTarget ? (
        <DeleteResearchDialog
          key={`${deleteTarget.id}:${deleteTarget.version}`}
          entry={deleteTarget}
          entityRef={entityRef}
          onClose={() => setDeleteTarget(null)}
          onDeleted={() => setDeleteTarget(null)}
        />
      ) : null}

      {revealOpen && stage2.state === "locked" ? (
        <RevealStage2Dialog
          revisionNo={stage2RevisionNo}
          pending={reveal.isPending}
          error={revealError}
          onClose={() => {
            if (reveal.isPending) return;
            setRevealOpen(false);
            setRevealError(null);
          }}
          onConfirm={() => void confirmReveal()}
        />
      ) : null}
    </div>
  );
}