"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Check,
  ChevronDown,
  Copy,
  ExternalLink,
  Feather,
  FileText,
  Link2,
  LoaderCircle,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  type LucideIcon,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ContentRenderer, hasRichBlocksContent } from "@/components/content/content-renderer";
import { RichDocRenderer, richDocHasContent } from "@/components/content/rich-doc-renderer";
import { ScrollReveal } from "@/components/motion/scroll-reveal";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import type { EntityRef } from "@/domain/contracts";
import type { RichBlocks } from "@/domain/content";
import {
  getObservationKindLabel,
  getOriginLabel,
  getStatusLabel,
} from "@/domain/graph";
import { isSimulatedProvenance } from "@/domain/generation";
import type {
  ResearchEntry,
  RevisionSummary,
  SourceDTO,
  Stage1,
  Stage2,
  Stage2Projection,
} from "@/domain/research";
import { safeExternalUrl } from "@/lib/url";
import { cn } from "@/lib/utils";

import {
  findSourceById,
  formatIsoDate,
  researchEntryPreview,
  revisionStage1Label,
  revisionStage2Label,
  sourceTypeLabel,
  type RelatedRelationshipGroup,
} from "@/features/observations/workspace-model";
import { safeProvenanceLabel } from "@/features/generation/generation-model";
import {
  researchEntryTypeLabel,
} from "@/features/research/document-model";
import { stage2ToNoteDraft } from "@/features/notes/notes-model";

export function CollapsiblePanel({
  title,
  defaultOpen = true,
  children,
}: {
  title: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(defaultOpen);
  const id = React.useId();
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const contentRef = React.useRef<HTMLDivElement>(null);

  function toggle() {
    if (
      open &&
      contentRef.current &&
      document.activeElement instanceof Node &&
      contentRef.current.contains(document.activeElement)
    ) {
      triggerRef.current?.focus();
    }
    setOpen((value) => !value);
  }

  return (
    <div className="border-b border-hairline py-4 last:border-b-0">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={toggle}
        className="flex w-full items-center justify-between gap-3 rounded-lg text-left outline-none focus-ring"
      >
        <span className="label-mono text-subtle-foreground">{title}</span>
        <ChevronDown
          className={cn(
            "size-4 shrink-0 text-subtle-foreground transition-transform duration-200 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
            open && "rotate-180",
          )}
          strokeWidth={1.75}
          aria-hidden="true"
        />
      </button>
      <div
        ref={contentRef}
        id={id}
        aria-hidden={open ? undefined : true}
        inert={open ? undefined : true}
        data-collapsed={open ? "false" : "true"}
        className={cn(
          "grid transition-[grid-template-rows,opacity] duration-200 ease-[var(--ease-out-soft)] motion-reduce:transition-none",
          open ? "mt-3 grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0",
        )}
      >
        <div className="min-h-0 overflow-hidden">{children}</div>
      </div>
    </div>
  );
}

export function WorkspaceSection({
  id,
  eyebrow,
  title,
  description,
  actions,
  children,
}: {
  id: string;
  eyebrow: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="scroll-mt-36 border-t border-hairline py-10 first:border-t-0"
    >
      <ScrollReveal>
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <p className="chapter-overline">{eyebrow}</p>
            <h2
              id={`${id}-heading`}
              tabIndex={-1}
              className="mt-3 rounded-sm font-serif text-[clamp(1.75rem,2.6vw,2.15rem)] leading-[1.08] font-semibold tracking-[-0.025em] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-hairline-strong"
            >
              {title}
            </h2>
            {description ? (
              <p className="reading-measure mt-3 font-serif text-[1.02rem] leading-[1.7] text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>
          {actions ? (
            <div className="flex flex-wrap items-center gap-2">{actions}</div>
          ) : null}
        </div>
        {children}
      </ScrollReveal>
    </section>
  );
}

export function EmptyPanel({
  icon: Icon = FileText,
  title,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="relative isolate overflow-hidden rounded-[14px] border border-dashed border-hairline bg-surface/50 px-5 py-9 text-center">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_80%_at_50%_0%,var(--atmosphere-glow),transparent_75%)]"
      />
      <Icon
        className="mx-auto size-5 text-[var(--accent-ink)]"
        strokeWidth={1.5}
        aria-hidden="true"
      />
      <p className="mt-3 font-serif text-[1.12rem] font-medium tracking-[-0.015em] text-foreground">
        {title}
      </p>
      {children ? (
        <div className="reading-measure mx-auto mt-2 text-ui-sm leading-relaxed text-muted-foreground">
          {children}
        </div>
      ) : null}
    </div>
  );
}

export function SourceReferenceList({
  sourceIds,
  sources,
}: {
  sourceIds: readonly string[];
  sources: readonly SourceDTO[];
}) {
  if (sourceIds.length === 0) return null;
  return (
    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
      {sourceIds.map((sourceId) => {
        const source = findSourceById(sources, sourceId);
        if (!source) {
          return (
            <span
              key={sourceId}
              className="label-mono rounded border border-dashed border-hairline px-1.5 py-0.5 text-subtle-foreground"
            >
              unresolved source
            </span>
          );
        }
        const label = source.citationKey ? `[${source.citationKey}]` : source.title;
        const href = safeExternalUrl(source.url);
        return href ? (
          <a
            key={sourceId}
            href={href}
            target="_blank"
            rel="noreferrer noopener"
            title={source.title}
            className="label-mono inline-flex items-center gap-1 rounded border border-hairline px-1.5 py-0.5 text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring"
          >
            {label}
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        ) : (
          <span
            key={sourceId}
            title={source.title}
            className="label-mono rounded border border-hairline px-1.5 py-0.5 text-muted-foreground"
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

function ResearchSubsection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="mt-8 first:mt-0">
      <h3 className="flex items-baseline gap-3 font-serif text-[1.32rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
        <span
          aria-hidden="true"
          className="inline-block h-px w-5 shrink-0 translate-y-[-0.28em] bg-[var(--accent)] opacity-80"
        />
        {title}
      </h3>
      <div className="mt-2.5">{children}</div>
    </div>
  );
}

function BlocksList({
  blocks,
  sources,
}: {
  blocks: readonly RichBlocks[];
  sources: readonly SourceDTO[];
}) {
  const visible = blocks.filter((block) => hasRichBlocksContent(block));
  if (visible.length === 0) return null;
  return (
    <div className="flex flex-col gap-4">
      {visible.map((block, index) => (
        <ContentRenderer key={index} content={block} sources={sources} />
      ))}
    </div>
  );
}

function richBlocksPlainText(content: RichBlocks): string {
  const parts: string[] = [];
  const inlineText = (inlines: readonly { type: string; text?: string; latex?: string; label?: string }[]) => {
    for (const inline of inlines) {
      if (typeof inline.text === "string") parts.push(inline.text);
      else if (typeof inline.latex === "string") parts.push(`$${inline.latex}$`);
      else if (typeof inline.label === "string") parts.push(inline.label);
    }
  };
  for (const block of content.blocks) {
    switch (block.type) {
      case "heading":
        parts.push(block.text);
        break;
      case "paragraph":
        inlineText(block.inlines);
        break;
      case "list":
        for (const item of block.items) inlineText(item);
        break;
      case "quote":
        inlineText(block.inlines);
        break;
      case "definition":
        parts.push(block.term);
        inlineText(block.explanation);
        break;
      case "math_block":
        parts.push(`$$${block.latex}$$`);
        break;
      case "code":
        parts.push(block.code);
        break;
      case "table":
        for (const row of block.rows) {
          for (const cell of row) inlineText(cell);
        }
        break;
      case "callout":
        for (const child of block.blocks) {
          if (child.type === "paragraph") inlineText(child.inlines);
          if (child.type === "list") {
            for (const item of child.items) inlineText(item);
          }
          if (child.type === "quote") inlineText(child.inlines);
          if (child.type === "definition") {
            parts.push(child.term);
            inlineText(child.explanation);
          }
        }
        break;
      default:
        break;
    }
  }
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function InvestigationQuestionItem({
  question,
  sources,
  index,
}: {
  question: RichBlocks;
  sources: readonly SourceDTO[];
  index: number;
}) {
  const [copied, setCopied] = React.useState(false);
  const plain = richBlocksPlainText(question);

  async function copyQuestion() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plain);
        setCopied(true);
      }
    } catch {
      // Clipboard access can be unavailable in constrained browsers.
    }
  }

  return (
    <li
      data-testid="investigation-question"
      className="my-4 flex flex-col gap-2 rounded-r-[10px] border-l-2 border-[var(--accent-border)] bg-tint py-3 pr-4 pl-4"
    >
      <ContentRenderer content={question} sources={sources} />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 px-2.5 text-caption"
          aria-label={`Copy investigation question ${index + 1}`}
          onClick={() => void copyQuestion()}
        >
          {copied ? (
            <Check className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          ) : (
            <Copy className="size-3.5" strokeWidth={1.75} aria-hidden="true" />
          )}
          {copied ? "Copied" : "Copy question"}
        </Button>
        <span aria-live="polite" className="sr-only">
          {copied ? "Investigation question copied to clipboard." : ""}
        </span>
      </div>
    </li>
  );
}

export function Stage1ResearchView({
  stage1,
  sources,
  isSelf,
}: {
  stage1: Stage1 | null;
  sources: readonly SourceDTO[];
  isSelf: boolean;
}) {
  if (!stage1) {
    return (
      <EmptyPanel icon={BookOpen} title="Stage 1 research is not available">
        {isSelf
          ? "Research stages are optional for Self-Observations. Your original thought, questions and personal investigations work fully without AI."
          : "This observation has no generated research yet. You can still record hypotheses and investigation notes; no research content is fabricated here."}
      </EmptyPanel>
    );
  }

  const hasOriginators = stage1.originators.length > 0;
  const hasQuestions = stage1.investigationQuestions.some((question) =>
    hasRichBlocksContent(question),
  );

  return (
    <div className="relative isolate overflow-hidden rounded-[14px] border border-hairline bg-surface p-5 sm:p-7">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-40 bg-[radial-gradient(70%_100%_at_20%_0%,var(--atmosphere-glow),transparent_75%)]"
      />
      <div
        role="note"
        data-testid="stage1-generated-note"
        className="glass-inset mb-6 rounded-[10px] px-4 py-3 text-caption leading-relaxed text-muted-foreground"
      >
        <strong className="font-medium text-foreground">
          Model-generated explanation:
        </strong>{" "}
        Stage 1 is Groq model output, not externally verified. No external
        retrieval provider is used; source references resolve only to manual
        sources added by users.
      </div>

      {stage1.historicalPeriod ? (
        <p className="glass-inset mb-6 inline-flex flex-wrap items-center gap-2 rounded-[8px] px-3 py-1.5 text-ui-sm text-foreground">
          <span className="label-mono text-subtle-foreground">
            Historical period
          </span>
          <span className="font-serif">{stage1.historicalPeriod}</span>
        </p>
      ) : null}

      {hasOriginators ? (
        <ResearchSubsection title="Originators">
          <ul className="flex flex-col gap-5">
            {stage1.originators.map((originator, index) => (
              <li key={`${originator.name}-${index}`}>
                <p className="text-ui-lg font-medium text-foreground">
                  {originator.name}
                </p>
                <ContentRenderer
                  content={originator.context}
                  sources={sources}
                />
                <SourceReferenceList
                  sourceIds={originator.sourceIds}
                  sources={sources}
                />
              </li>
            ))}
          </ul>
        </ResearchSubsection>
      ) : null}

      {hasRichBlocksContent(stage1.originalContext) ? (
        <ResearchSubsection title="Historical context">
          <ContentRenderer content={stage1.originalContext} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {hasRichBlocksContent(stage1.significance) ? (
        <ResearchSubsection title="Significance">
          <ContentRenderer content={stage1.significance} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {hasRichBlocksContent(stage1.bottleneck) ? (
        <ResearchSubsection title="Intellectual bottleneck">
          <ContentRenderer content={stage1.bottleneck} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {hasRichBlocksContent(stage1.problemStatement) ? (
        <ResearchSubsection title="Original problem">
          <ContentRenderer content={stage1.problemStatement} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {hasQuestions ? (
        <ResearchSubsection title="Investigation questions">
          <ol className="flex list-decimal flex-col gap-4 pl-5 marker:text-subtle-foreground">
            {stage1.investigationQuestions
              .filter((question) => hasRichBlocksContent(question))
              .map((question, index) => (
                <InvestigationQuestionItem
                  key={index}
                  question={question}
                  sources={sources}
                  index={index}
                />
              ))}
          </ol>
        </ResearchSubsection>
      ) : null}

      <SourceReferenceList sourceIds={stage1.sourceIds} sources={sources} />
    </div>
  );
}

const evidenceLabels = {
  fact: "Fact",
  interpretation: "Interpretation",
  hypothesis: "Hypothesis",
  analogy: "Analogy",
} as const;

const verificationLabels = {
  supported: "Model assessment: supported",
  partial: "Model assessment: partial",
  uncertain: "Model assessment: uncertain",
} as const;

function Stage2RevealedContent({
  content,
  sources,
}: {
  content: Stage2;
  sources: readonly SourceDTO[];
}) {
  return (
    <div className="pl-1">
      <div
        role="note"
        data-testid="stage2-generated-note"
        className="glass-inset mb-6 rounded-[10px] px-4 py-3 text-caption leading-relaxed text-muted-foreground"
      >
        <strong className="font-medium text-foreground">
          Model-generated explanation:
        </strong>{" "}
        This Stage 2 content is Groq model output and has not been externally
        verified. No external retrieval provider was used. Claim labels such as
        &ldquo;model assessment&rdquo; are the model&rsquo;s own judgments, not
        external fact-checking; source references resolve only to manual sources
        added by users.
      </div>
      <ResearchSubsection title="Core solution">
        <ContentRenderer content={content.coreSolution} sources={sources} />
      </ResearchSubsection>

      <ResearchSubsection title="Mechanism">
        <ContentRenderer content={content.mechanism} sources={sources} />
      </ResearchSubsection>

      {content.timeline.length > 0 ? (
        <ResearchSubsection title="Historical timeline">
          <ol className="flex flex-col gap-5 border-l border-hairline pl-5">
            {content.timeline.map((item, index) => (
              <li key={`${item.period}-${index}`} className="relative">
                <span
                  aria-hidden="true"
                  className="absolute top-2.5 -left-[25px] size-2 rounded-full border border-hairline-strong bg-canvas"
                />
                <p className="label-mono text-subtle-foreground">
                  {item.period}
                </p>
                <ContentRenderer content={item.event} sources={sources} />
                <SourceReferenceList
                  sourceIds={item.sourceIds}
                  sources={sources}
                />
              </li>
            ))}
          </ol>
        </ResearchSubsection>
      ) : null}

      {content.originalBreakthrough &&
      hasRichBlocksContent(content.originalBreakthrough) ? (
        <ResearchSubsection title="Original breakthrough">
          <ContentRenderer
            content={content.originalBreakthrough}
            sources={sources}
          />
        </ResearchSubsection>
      ) : null}

      {content.intermediateWorkarounds.some((block) =>
        hasRichBlocksContent(block),
      ) ? (
        <ResearchSubsection title="Intermediate workarounds">
          <BlocksList
            blocks={content.intermediateWorkarounds}
            sources={sources}
          />
        </ResearchSubsection>
      ) : null}

      {content.modernDevelopments.some((block) =>
        hasRichBlocksContent(block),
      ) ? (
        <ResearchSubsection title="Modern developments">
          <BlocksList blocks={content.modernDevelopments} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {content.limitations.some((block) => hasRichBlocksContent(block)) ? (
        <ResearchSubsection title="Limitations and uncertainty">
          <BlocksList blocks={content.limitations} sources={sources} />
        </ResearchSubsection>
      ) : null}

      {content.crossDimensionalFraming.some((block) =>
        hasRichBlocksContent(block),
      ) ? (
        <ResearchSubsection title="Cross-dimensional framing">
          <BlocksList
            blocks={content.crossDimensionalFraming}
            sources={sources}
          />
        </ResearchSubsection>
      ) : null}

      {content.claims.length > 0 ? (
        <ResearchSubsection title="Claims and evidence">
          <ul className="flex flex-col gap-5">
            {content.claims.map((claim, index) => (
              <li
                key={index}
                className="border-l border-hairline pl-4"
              >
                <div className="mb-2 flex flex-wrap gap-1.5">
                  <Badge tone="outline">
                    {evidenceLabels[claim.evidenceType]}
                  </Badge>
                  <Badge tone="neutral">
                    {verificationLabels[claim.verification]}
                  </Badge>
                </div>
                <ContentRenderer content={claim.text} sources={sources} />
                <SourceReferenceList
                  sourceIds={claim.sourceIds}
                  sources={sources}
                />
              </li>
            ))}
          </ul>
        </ResearchSubsection>
      ) : null}

      {content.relationshipDetails ? (
        <>
          {content.relationshipDetails.sharedPrinciples.some((block) =>
            hasRichBlocksContent(block),
          ) ? (
            <ResearchSubsection title="Shared principles">
              <BlocksList
                blocks={content.relationshipDetails.sharedPrinciples}
                sources={sources}
              />
            </ResearchSubsection>
          ) : null}
          {content.relationshipDetails.similarities.some((block) =>
            hasRichBlocksContent(block),
          ) ? (
            <ResearchSubsection title="Similarities">
              <BlocksList
                blocks={content.relationshipDetails.similarities}
                sources={sources}
              />
            </ResearchSubsection>
          ) : null}
          {content.relationshipDetails.differences.some((block) =>
            hasRichBlocksContent(block),
          ) ? (
            <ResearchSubsection title="Differences">
              <BlocksList
                blocks={content.relationshipDetails.differences}
                sources={sources}
              />
            </ResearchSubsection>
          ) : null}
          {content.relationshipDetails.analogyLimits.some((block) =>
            hasRichBlocksContent(block),
          ) ? (
            <ResearchSubsection title="Analogy limits">
              <BlocksList
                blocks={content.relationshipDetails.analogyLimits}
                sources={sources}
              />
            </ResearchSubsection>
          ) : null}
          {content.relationshipDetails.evidence.length > 0 ? (
            <ResearchSubsection title="Evidence">
              <ul className="flex flex-col gap-5">
                {content.relationshipDetails.evidence.map((item, index) => (
                  <li key={index} className="border-l border-hairline pl-4">
                    <ContentRenderer content={item.claim} sources={sources} />
                    <SourceReferenceList
                      sourceIds={item.sourceIds}
                      sources={sources}
                    />
                    {item.caveat && hasRichBlocksContent(item.caveat) ? (
                      <div className="mt-2">
                        <ContentRenderer content={item.caveat} sources={sources} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </ResearchSubsection>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function CopyStage2ToNoteButton({
  stage2,
  sources,
  entityRef,
  entityTitle,
  revisionNo,
}: {
  stage2: Stage2;
  sources: readonly SourceDTO[];
  entityRef: EntityRef;
  entityTitle: string;
  revisionNo: number | null;
}) {
  const runtime = useApplicationRuntime();
  const router = useRouter();
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const idempotencyRef = React.useRef<string | null>(null);

  async function copyToNote() {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      const draft = stage2ToNoteDraft({
        stage2,
        sources,
        entityRef,
        entityTitle: entityTitle || "Research",
        revisionNo,
        copiedAt: new Date().toISOString(),
      });
      const key =
        idempotencyRef.current ?? (idempotencyRef.current = crypto.randomUUID());
      const note = await runtime.workspace.createNote(
        {
          title: draft.title,
          content: draft.content,
          tags: [...draft.tags],
          entities: [...draft.entities],
        },
        { idempotencyKey: key },
      );
      idempotencyRef.current = null;
      router.push(`/notes/${note.id}`);
    } catch (cause) {
      setError(
        cause instanceof Error && cause.message
          ? cause.message
          : "The revealed research could not be copied to a note.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => void copyToNote()}
      >
        <Copy className="size-4" strokeWidth={1.75} aria-hidden="true" />
        {pending ? "Preparing note…" : "Copy revealed research to note"}
      </Button>
      <span className="text-caption text-subtle-foreground">
        Creates a new note with attribution, source links and exact LaTeX from
        this revealed revision.
      </span>
      {error ? (
        <p role="alert" className="w-full text-caption text-foreground">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function Stage2ResearchView({
  stage2,
  sources,
  revisionNo,
  isSelf,
  onReveal,
  entityRef,
  entityTitle,
}: {
  stage2: Stage2Projection;
  sources: readonly SourceDTO[];
  revisionNo: number | null;
  isSelf: boolean;
  onReveal: () => void;
  entityRef?: EntityRef;
  entityTitle?: string;
}) {
  if (stage2.state === "not_generated") {
    return (
      <EmptyPanel icon={BookOpen} title="Stage 2 has not been generated">
        {isSelf
          ? "Optional AI research has not been generated for this observation. Your personal research is complete without it."
          : "Only the research available for this revision is shown. If a Stage 1 draft exists, it remains a draft with no solution content; nothing is fabricated."}
      </EmptyPanel>
    );
  }

  if (stage2.state === "locked") {
    return (
      <div
        data-testid="stage2-locked"
        className="relative isolate overflow-hidden rounded-[14px] border border-hairline bg-surface"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(65%_70%_at_12%_0%,var(--atmosphere-glow),transparent_72%)]"
        />
        <div className="flex flex-col gap-6 p-5 sm:p-7">
          <div className="flex flex-wrap items-start gap-4">
            <span className="flex size-12 shrink-0 items-center justify-center rounded-[11px] border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent-ink)]">
              <Lock className="size-5" strokeWidth={1.6} aria-hidden="true" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="chapter-overline">Sealed until you choose</p>
              <p className="mt-2 font-serif text-[1.5rem] leading-tight font-semibold tracking-[-0.02em] text-foreground">
                Stage 2 is locked
                {revisionNo !== null ? ` · Revision ${revisionNo}` : ""}
              </p>
              <p className="mt-2 max-w-[62ch] text-ui leading-relaxed text-muted-foreground">
                Model-generated solution and subsequent developments are withheld
                until you explicitly reveal this revision. They are not
                externally verified. Your hypotheses and
                personal research entries stay independent and are never
                overwritten.
              </p>
            </div>
          </div>

          <div className="glass-inset rounded-[11px]">
            <p className="border-b border-hairline px-4 py-3 text-caption font-medium text-foreground sm:px-5">
              How Symposium separates investigation from explanation
            </p>
            <ol className="grid sm:grid-cols-3 sm:divide-x sm:divide-hairline">
              {[
                {
                  step: "01",
                  title: "Frame",
                  copy: "Stage 1 gives the historical context, bottleneck and open questions.",
                },
                {
                  step: "02",
                  title: "Investigate",
                  copy: "Write your own hypotheses and notes first. They remain yours.",
                },
                {
                  step: "03",
                  title: "Reveal",
                  copy: "Stage 2 unlocks explicitly for this revision, only when you ask.",
                },
              ].map((item, index) => (
                <li
                  key={item.step}
                  className={cn(
                    "flex flex-col gap-1.5 px-4 py-4 sm:px-5",
                    index > 0 && "border-t border-hairline sm:border-t-0",
                  )}
                >
                  <span className="numeric text-caption text-subtle-foreground">
                    {item.step}
                  </span>
                  <span className="font-serif text-ui-lg font-medium text-foreground">
                    {item.title}
                  </span>
                  <span className="text-caption leading-relaxed text-muted-foreground">
                    {item.copy}
                  </span>
                </li>
              ))}
            </ol>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              variant="default"
              size="lg"
              className="gap-2 px-6"
              onClick={onReveal}
            >
              <Lock className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Reveal Stage 2
            </Button>
            <p className="text-caption text-subtle-foreground">
              Nothing from Stage 2 is loaded in your browser before you reveal.
            </p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="stage2-revealed"
      className="motion-fade-enter relative isolate overflow-hidden rounded-[14px] border border-hairline bg-surface p-5 sm:p-7"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-32 bg-[radial-gradient(65%_100%_at_15%_0%,var(--accent-soft),transparent_75%)]"
      />
      <div className="glass-inset mb-6 flex flex-wrap items-center gap-2.5 rounded-[10px] px-4 py-3">
        <Badge tone="success">Revealed</Badge>
        <p className="text-ui-sm text-muted-foreground">
          {revisionNo !== null
            ? `Stage 2 revealed for Revision ${revisionNo}.`
            : "Stage 2 is revealed for this revision."}
        </p>
      </div>
      <Stage2RevealedContent content={stage2.content} sources={sources} />
      {entityRef ? (
        <CopyStage2ToNoteButton
          stage2={stage2.content}
          sources={sources}
          entityRef={entityRef}
          entityTitle={entityTitle ?? "Research"}
          revisionNo={revisionNo}
        />
      ) : null}
    </div>
  );
}

export function ResearchEntryCard({
  entry,
  disabled,
  onEdit,
  onDelete,
  resolveAttachmentUrl,
}: {
  entry: ResearchEntry;
  disabled?: boolean;
  onEdit: (entry: ResearchEntry) => void;
  onDelete: (entry: ResearchEntry) => void;
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
}) {
  const label = researchEntryTypeLabel(entry.type);
  const title = researchEntryPreview(entry);
  return (
    <article
      data-research-entry={entry.id}
      className="surface-card rounded-[14px] px-5 py-5 sm:px-6"
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{label}</Badge>
            <span className="numeric text-caption text-subtle-foreground">
              v{entry.version}
            </span>
          </div>
          {title ? (
            <h3 className="mt-2.5 font-serif text-[1.28rem] leading-snug font-semibold tracking-[-0.02em] text-foreground">
              {title}
            </h3>
          ) : null}
          <p className="mt-1 text-caption text-subtle-foreground">
            Updated {formatIsoDate(entry.updatedAt)} · Created{" "}
            {formatIsoDate(entry.createdAt)}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`Edit ${title || label}`}
            onClick={() => onEdit(entry)}
          >
            <Pencil className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Edit
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`Delete ${title || label}`}
            onClick={() => onDelete(entry)}
          >
            <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Delete
          </Button>
        </div>
      </header>
      <div className="mt-3">
        {richDocHasContent(entry.content) ? (
          <RichDocRenderer
            doc={entry.content}
            resolveAttachmentUrl={resolveAttachmentUrl}
          />
        ) : (
          <p className="text-ui-sm text-subtle-foreground">
            This entry has no document content yet.
          </p>
        )}
      </div>
    </article>
  );
}

export function SourcesSectionBody({
  sources,
  isLocked,
}: {
  sources: readonly SourceDTO[];
  isLocked: boolean;
}) {
  if (sources.length === 0) {
    return (
      <EmptyPanel icon={Link2} title="No sources are available">
        No source records are attached to the currently available research
        for this revision.
      </EmptyPanel>
    );
  }

  return (
    <div>
      <p className="mb-4 text-ui-sm text-muted-foreground">
        {isLocked
          ? "Only pre-reveal sources safe for the locked stage are shown."
          : "Sources authorized for the revealed research are shown below."}
      </p>
      <ul className="divide-y divide-hairline">
        {sources.map((source) => {
          const href = safeExternalUrl(source.url);
          return (
            <li key={source.id} className="py-5 first:pt-0 last:pb-0">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="outline">{sourceTypeLabel(source.sourceType)}</Badge>
                <Badge tone="neutral">
                  {source.visibility === "post_reveal"
                    ? "Post-reveal"
                    : "Pre-reveal"}
                </Badge>
                {source.citationKey ? (
                  <span className="numeric text-caption text-subtle-foreground">
                    [{source.citationKey}]
                  </span>
                ) : null}
              </div>
              <h3 className="mt-2.5 text-ui-lg font-medium leading-snug text-foreground">
                {href ? (
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1.5 underline decoration-hairline-strong underline-offset-4 transition-colors hover:decoration-foreground focus-ring rounded-sm"
                  >
                    {source.title}
                    <ExternalLink
                      className="size-4 shrink-0"
                      aria-hidden="true"
                    />
                  </a>
                ) : (
                  source.title
                )}
              </h3>
              <p className="mt-1 text-ui-sm text-subtle-foreground">
                {[
                  source.authors.join(", "),
                  source.publisher,
                  source.publishedAt ? formatIsoDate(source.publishedAt) : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
              {source.snippet ? (
                <p className="mt-2 max-w-[70ch] text-ui leading-relaxed text-muted-foreground">
                  {source.snippet}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function RevisionsSectionBody({
  revisions,
  currentRevisionId,
  selectedRevisionId = null,
  isPending,
  error,
  onRetry,
  onSelectRevision,
  onReturnToCurrent,
  resolveMemberName,
}: {
  revisions: readonly RevisionSummary[];
  currentRevisionId: string | null;
  selectedRevisionId?: string | null;
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
  onSelectRevision?: (revisionId: string) => void;
  onReturnToCurrent?: () => void;
  resolveMemberName?: (memberId: string) => string | null;
}) {
  if (isPending) {
    return (
      <p
        role="status"
        className="flex items-center gap-2.5 text-ui-sm text-muted-foreground"
      >
        <LoaderCircle
          className="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        Loading research revisions…
      </p>
    );
  }

  if (error) {
    return (
      <div role="alert" className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-3.5 py-3">
        <AlertTriangle
          className="size-5 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-ui-sm text-foreground">
          Research revision metadata could not be loaded.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Retry
        </Button>
      </div>
    );
  }

  if (revisions.length === 0) {
    return (
      <EmptyPanel icon={FileText} title="No research revisions published">
        This entity has no published revision yet. Personal hypotheses and
        research entries do not require one.
      </EmptyPanel>
    );
  }

  return (
    <ol className="divide-y divide-hairline">
      {revisions.map((revision) => {
        const current = revision.id === currentRevisionId;
        const viewing = !current && revision.id === selectedRevisionId;
        const provenance = safeProvenanceLabel(revision.provenance);
        const simulated = isSimulatedProvenance(revision.provenance);
        const memberIds = revision.memberSnapshot?.memberIds ?? [];
        const membership =
          memberIds.length >= 2
            ? memberIds
                .map(
                  (memberId) =>
                    resolveMemberName?.(memberId) ??
                    `${memberId.slice(0, 8)}…`,
                )
                .join(" → ")
            : null;
        return (
          <li
            key={revision.id}
            data-testid="revision-row"
            data-revision-id={revision.id}
            data-revision-current={current ? "true" : "false"}
            data-revision-viewing={viewing ? "true" : "false"}
            className="flex flex-wrap items-start justify-between gap-3 py-4 first:pt-0 last:pb-0"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ui-lg font-medium text-foreground">
                  Revision {revision.revisionNo}
                </span>
                {current ? <Badge tone="solid">Current</Badge> : null}
                {!current ? <Badge tone="neutral">Historical</Badge> : null}
                {viewing ? <Badge tone="outline">Viewing</Badge> : null}
              </div>
              <p className="mt-1 text-ui-sm text-subtle-foreground">
                {formatIsoDate(revision.createdAt)} · Schema v
                {revision.schemaVersion} · {revisionStage1Label(revision.stage1Available)}{" "}
                · {revisionStage2Label(revision.stage2State)}
              </p>
              {provenance || simulated ? (
                <p className="mt-1 max-w-[62ch] text-ui-sm text-subtle-foreground">
                  <span className="label-mono mr-2">Provenance</span>
                  {simulated ? "Simulated demo research · " : ""}
                  {provenance ?? "unspecified"}
                </p>
              ) : null}
              {membership ? (
                <p
                  data-testid="revision-membership"
                  className="mt-1 max-w-[62ch] text-ui-sm text-subtle-foreground"
                >
                  <span className="label-mono mr-2">Membership at publication</span>
                  {membership}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {onSelectRevision && !current && !viewing ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label={`View Revision ${revision.revisionNo}`}
                    onClick={() => onSelectRevision(revision.id)}
                  >
                    View
                  </Button>
                ) : null}
                {current && selectedRevisionId && (onReturnToCurrent || onSelectRevision) ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      if (onReturnToCurrent) onReturnToCurrent();
                      else onSelectRevision?.(revision.id);
                    }}
                  >
                    Return to current
                  </Button>
                ) : null}
              </div>
            </div>
            <span
              className="numeric max-w-[46%] truncate text-caption text-subtle-foreground"
              title={revision.id}
            >
              {revision.id}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function RelatedEntitiesBody({
  relationships,
  isPending,
  error,
  onRetry,
}: {
  relationships: readonly RelatedRelationshipGroup[];
  isPending: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (isPending) {
    return (
      <p
        role="status"
        className="flex items-center gap-2.5 text-ui-sm text-muted-foreground"
      >
        <LoaderCircle
          className="size-4 animate-spin motion-reduce:animate-none"
          aria-hidden="true"
        />
        Loading related entities…
      </p>
    );
  }

  if (error) {
    return (
      <div role="alert" className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-3.5 py-3">
        <AlertTriangle
          className="size-5 text-muted-foreground"
          strokeWidth={1.75}
          aria-hidden="true"
        />
        <p className="text-ui-sm text-foreground">
          Related entities could not be loaded.
        </p>
        <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="size-4" aria-hidden="true" />
          Retry
        </Button>
      </div>
    );
  }

  if (relationships.length === 0) {
    return (
      <EmptyPanel icon={Link2} title="No connections or self-strings yet">
        Connect this observation to another node in the Playground to build
        related knowledge paths.
      </EmptyPanel>
    );
  }

  return (
    <ul className="flex flex-col gap-5">
      {relationships.map((relationship) => (
        <li
          key={relationship.id}
          className="border-l border-hairline pl-4"
        >
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{relationship.kindLabel}</Badge>
            <Badge tone="neutral">{getStatusLabel(relationship.status)}</Badge>
          </div>
          <h3 className="mt-2 text-ui-lg font-medium leading-snug text-foreground">
            {relationship.title}
          </h3>
          {relationship.safeSummary ? (
            <p className="mt-1.5 max-w-[68ch] text-ui leading-relaxed text-muted-foreground">
              {relationship.safeSummary}
            </p>
          ) : null}
          {relationship.relatedEntities.length > 0 ? (
            <div className="mt-3">
              <p className="label-mono text-subtle-foreground">
                Related knowledge
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {relationship.relatedEntities.map((related) => (
                  <Link
                    key={related.id}
                    href={`/observations/${related.id}`}
                    className="glass glass-interactive inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-ui-sm text-foreground outline-none focus-ring"
                  >
                    <span className="max-w-[18rem] truncate">
                      {related.title}
                    </span>
                    <span className="label-mono text-subtle-foreground">
                      {related.kind === "observation" ? "Observation" : "Self"}
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function GenericLoading({ label }: { label: string }) {
  return (
    <p
      role="status"
      className="flex items-center gap-2.5 text-ui-sm text-muted-foreground"
    >
      <LoaderCircle
        className="size-4 animate-spin motion-reduce:animate-none"
        aria-hidden="true"
      />
      {label}
    </p>
  );
}

export function GenericError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="glass-inset flex flex-wrap items-center gap-3 rounded-2xl px-3.5 py-3">
      <AlertTriangle
        className="size-5 text-muted-foreground"
        strokeWidth={1.75}
        aria-hidden="true"
      />
      <p className="text-ui-sm text-foreground">{message}</p>
      <Button type="button" variant="secondary" size="sm" onClick={onRetry}>
        <RefreshCw className="size-4" aria-hidden="true" />
        Retry
      </Button>
    </div>
  );
}

export function ObservationMetadataValues({
  kind,
  origin,
  status,
}: {
  kind: "observation" | "self-observation";
  origin: "manual" | "ai_generated" | "self_observation";
  status: "draft" | "ready" | "archived";
}) {
  return (
    <>
      {getObservationKindLabel(kind)} · {getOriginLabel(origin)} ·{" "}
      {getStatusLabel(status)}
    </>
  );
}

export function SelfOriginalThought({
  doc,
  resolveAttachmentUrl,
}: {
  doc: ResearchEntry["content"] | null;
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
}) {
  return (
    <div className="relative isolate overflow-hidden rounded-[14px] border border-hairline bg-surface shadow-[0_24px_54px_-44px_rgb(0_0_0/60%)]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-y-0 left-0 w-[2px] bg-[var(--accent)] opacity-70"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-5 py-3.5 sm:px-7">
        <div className="flex items-center gap-2">
          <Feather
            className="size-4 text-[var(--accent-ink)]"
            strokeWidth={1.75}
            aria-hidden="true"
          />
          <p className="chapter-overline">
            Original thought · preserved exactly
          </p>
        </div>
        <Badge tone="outline">Private</Badge>
      </div>
      <div className="px-5 py-6 sm:px-8">
        {doc && richDocHasContent(doc) ? (
          <RichDocRenderer
            doc={doc}
            resolveAttachmentUrl={resolveAttachmentUrl}
          />
        ) : (
          <p className="text-ui leading-relaxed text-muted-foreground">
            No original thought was captured for this Self-Observation. You can
            still build personal research below.
          </p>
        )}
      </div>
    </div>
  );
}

