import type { ReactNode } from "react";
import Link from "next/link";
import { ImageOff } from "lucide-react";

import type { EntityRef } from "@/domain/contracts";
import type { RichBlocks, RichInline } from "@/domain/content";
import type { SourceDTO } from "@/domain/research";
import { safeExternalUrl } from "@/lib/url";

import { MathRenderer } from "@/components/content/math-renderer";

function CitationChip({
  sourceId,
  sources,
}: {
  sourceId: string;
  sources: ReadonlyMap<string, SourceDTO>;
}) {
  const source = sources.get(sourceId);
  if (!source) {
    return (
      <span
        className="label-mono inline-flex rounded border border-dashed border-hairline px-1.5 py-0.5 align-middle text-subtle-foreground"
        title="Citation is not available in the authorized source set."
      >
        unresolved citation
      </span>
    );
  }

  const label = source.citationKey ? `[${source.citationKey}]` : "[source]";
  const href = safeExternalUrl(source.url);
  if (href) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noreferrer noopener"
        title={source.title}
        className="label-mono inline-flex rounded border border-hairline px-1.5 py-0.5 align-middle text-muted-foreground transition-colors hover:border-hairline-strong hover:text-foreground focus-ring"
      >
        {label}
      </a>
    );
  }

  return (
    <span
      title={source.title}
      className="label-mono inline-flex rounded border border-hairline px-1.5 py-0.5 align-middle text-muted-foreground"
    >
      {label}
    </span>
  );
}

function EntityReference({
  entityRef,
  label,
  block = false,
}: {
  entityRef: EntityRef;
  label: string;
  block?: boolean;
}) {
  if (entityRef.type === "observation") {
    return (
      <Link
        href={`/observations/${entityRef.id}`}
        className={
          block
            ? "inline-flex items-center gap-2 text-ui-lg font-medium text-foreground underline decoration-hairline-strong underline-offset-4 transition-colors hover:decoration-foreground focus-ring rounded-sm"
            : "font-medium text-foreground underline decoration-hairline-strong underline-offset-2 transition-colors hover:decoration-foreground focus-ring rounded-sm"
        }
      >
        {label}
      </Link>
    );
  }

  return (
    <span
      title="Connection workspace arrives in FE-05"
      className={
        block
          ? "inline-flex items-center gap-2 text-ui-lg font-medium text-foreground"
          : "font-medium text-foreground"
      }
    >
      {label}
    </span>
  );
}

function Inlines({
  inlines,
  sources,
}: {
  inlines: readonly RichInline[];
  sources: ReadonlyMap<string, SourceDTO>;
}) {
  return (
    <>
      {inlines.map((inline, index) => {
        switch (inline.type) {
          case "text": {
            let content: ReactNode = inline.text;
            if (inline.italic) content = <em>{content}</em>;
            if (inline.bold) content = <strong>{content}</strong>;
            return (
              <span
                key={index}
                className={inline.bold ? "font-semibold text-foreground" : undefined}
              >
                {content}
              </span>
            );
          }
          case "math_inline":
            return <MathRenderer key={index} latex={inline.latex} />;
          case "citation":
            return (
              <CitationChip key={index} sourceId={inline.sourceId} sources={sources} />
            );
          case "entity_reference":
            return (
              <EntityReference
                key={index}
                entityRef={inline.entityRef}
                label={inline.label}
              />
            );
        }
      })}
    </>
  );
}

function BlockContent({
  content,
  sources,
  resolveAttachmentUrl,
  className,
}: {
  content: RichBlocks;
  sources: ReadonlyMap<string, SourceDTO>;
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
  className?: string;
}) {
  return (
    <div className={className}>
      {content.blocks.map((block, index) => {
        switch (block.type) {
          case "heading": {
            const Tag =
              block.level === 2 ? "h2" : block.level === 3 ? "h3" : "h4";
            return (
              <Tag
                key={index}
                className={
                  block.level === 2
                    ? "mt-7 mb-3 font-serif text-heading font-medium tracking-[-0.01em] text-foreground"
                    : block.level === 3
                      ? "mt-6 mb-2.5 font-serif text-title-lg font-medium tracking-[-0.01em] text-foreground"
                      : "mt-5 mb-2 text-title font-medium text-foreground"
                }
              >
                {block.text}
              </Tag>
            );
          }
          case "paragraph":
            return (
              <p
                key={index}
                className="my-4 max-w-[70ch] break-words font-serif text-reading leading-[1.82] text-muted-foreground"
              >
                <Inlines inlines={block.inlines} sources={sources} />
              </p>
            );
          case "math_block":
            return (
              <MathRenderer key={index} latex={block.latex} display="block" />
            );
          case "list":
            return block.ordered ? (
              <ol
                key={index}
                className="my-4 max-w-[70ch] list-decimal space-y-2 pl-6 font-serif text-reading leading-[1.8] text-muted-foreground marker:font-mono marker:text-caption marker:text-[var(--accent-ink)]"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="pl-1">
                    <Inlines inlines={item} sources={sources} />
                  </li>
                ))}
              </ol>
            ) : (
              <ul
                key={index}
                className="my-4 max-w-[70ch] list-disc space-y-2 pl-6 font-serif text-reading leading-[1.8] text-muted-foreground marker:text-subtle-foreground"
              >
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex} className="pl-1">
                    <Inlines inlines={item} sources={sources} />
                  </li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote
                key={index}
                className="my-6 max-w-[66ch] rounded-r-[12px] border-l-2 border-[var(--accent-border)] bg-tint py-3 pr-5 pl-5 font-serif text-reading leading-[1.8] text-foreground italic"
              >
                <p>
                  <Inlines inlines={block.inlines} sources={sources} />
                </p>
                {block.sourceIds.length > 0 ? (
                  <footer className="mt-2 flex flex-wrap gap-1.5">
                    {block.sourceIds.map((sourceId) => (
                      <CitationChip
                        key={sourceId}
                        sourceId={sourceId}
                        sources={sources}
                      />
                    ))}
                  </footer>
                ) : null}
              </blockquote>
            );
          case "definition":
            return (
              <dl
                key={index}
                className="my-4 grid gap-1 border-l border-hairline pl-4 sm:grid-cols-[minmax(0,11rem)_minmax(0,1fr)] sm:gap-4"
              >
                <dt className="font-serif text-ui-lg font-medium text-foreground">{block.term}</dt>
                <dd className="max-w-[68ch] text-reading text-muted-foreground">
                  <Inlines inlines={block.explanation} sources={sources} />
                </dd>
              </dl>
            );
          case "code":
            return (
              <div key={index} className="my-5">
                {block.language ? (
                  <p className="label-mono mb-1.5 text-subtle-foreground">
                    {block.language}
                  </p>
                ) : null}
                <pre className="scrollbar-subtle overflow-x-auto rounded-[10px] border border-hairline bg-surface-recessed p-4 text-ui-sm leading-relaxed text-foreground">
                  <code className="font-mono">{block.code}</code>
                </pre>
              </div>
            );
          case "callout":
            return (
              <aside
                key={index}
                className="glass-inset my-5 max-w-[70ch] rounded-[11px] border-l-2 border-l-[var(--accent-border)] px-4 py-4"
              >
                <p className="chapter-overline">{block.label}</p>
                <BlockContent
                  content={{ schemaVersion: 1, blocks: block.blocks }}
                  sources={sources}
                  resolveAttachmentUrl={resolveAttachmentUrl}
                  className="mt-1.5"
                />
              </aside>
            );
          case "table":
            return (
              <div
                key={index}
                className="scrollbar-subtle my-5 overflow-x-auto rounded-xl border border-hairline"
              >
                <table className="w-full border-collapse text-ui-sm">
                  <thead className="bg-surface-recessed">
                    <tr>
                      {block.headers.map((header, cellIndex) => (
                        <th
                          key={cellIndex}
                          scope="col"
                          className="border-b border-hairline px-3 py-2 text-left font-medium text-foreground"
                        >
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr
                        key={rowIndex}
                        className="border-b border-hairline last:border-b-0"
                      >
                        {row.map((cell, cellIndex) => (
                          <td
                            key={cellIndex}
                            className="px-3 py-2 align-top leading-relaxed text-muted-foreground"
                          >
                            <Inlines inlines={cell} sources={sources} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "image": {
            const src = resolveAttachmentUrl?.(block.attachmentId) ?? null;
            const safeSrc =
              src && (src.startsWith("https://") || src.startsWith("http://") || src.startsWith("blob:"))
                ? src
                : null;
            return (
              <figure
                key={index}
                data-attachment-id={block.attachmentId}
                className="surface-card my-5 overflow-hidden rounded-2xl"
              >
                {safeSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safeSrc}
                    alt={block.alt}
                    className="h-auto w-full object-contain"
                  />
                ) : (
                  <div className="glass-inset flex min-h-32 flex-col items-center justify-center gap-2 rounded-none px-5 py-8 text-center">
                    <ImageOff
                      className="size-5 text-subtle-foreground"
                      strokeWidth={1.5}
                      aria-hidden="true"
                    />
                    <p className="text-ui-sm text-muted-foreground">
                      {block.alt || "Attached image"}
                    </p>
                    <p className="label-mono text-subtle-foreground">
                      Attachment preview unavailable
                    </p>
                  </div>
                )}
                {block.caption && block.caption.length > 0 ? (
                  <figcaption className="border-t border-hairline px-4 py-3 text-ui-sm leading-relaxed text-muted-foreground">
                    <Inlines inlines={block.caption} sources={sources} />
                  </figcaption>
                ) : null}
              </figure>
            );
          }
          case "entity_reference":
            return (
              <p key={index} className="my-4">
                <EntityReference
                  entityRef={block.entityRef}
                  label={block.label}
                  block
                />
              </p>
            );
          default:
            return (
              <p
                key={index}
                className="my-3 text-ui-sm text-subtle-foreground"
              >
                Unsupported content block.
              </p>
            );
        }
      })}
    </div>
  );
}

/** C04 structured block renderer shared by every research workspace. */
export function ContentRenderer({
  content,
  className,
  sources = [],
  resolveAttachmentUrl,
}: {
  content: RichBlocks;
  className?: string;
  sources?: readonly SourceDTO[];
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
}) {
  const sourceMap = new Map(sources.map((source) => [source.id, source]));
  return (
    <BlockContent
      content={content}
      sources={sourceMap}
      resolveAttachmentUrl={resolveAttachmentUrl}
      className={className}
    />
  );
}

export function hasRichBlocksContent(content: RichBlocks | null | undefined): boolean {
  if (!content || content.blocks.length === 0) return false;
  return content.blocks.some((block) => {
    switch (block.type) {
      case "heading":
        return block.text.trim().length > 0;
      case "paragraph":
        return block.inlines.some(
          (inline) =>
            (inline.type === "text" && inline.text.trim().length > 0) ||
            inline.type !== "text",
        );
      case "list":
        return block.items.some((item) => item.length > 0);
      case "math_block":
        return block.latex.trim().length > 0;
      case "code":
        return block.code.trim().length > 0;
      case "quote":
        return block.inlines.length > 0;
      case "definition":
        return block.term.trim().length > 0 || block.explanation.length > 0;
      case "callout":
        return block.blocks.length > 0;
      case "table":
        return block.headers.length > 0 || block.rows.length > 0;
      case "image":
        return Boolean(block.alt || block.attachmentId);
      case "entity_reference":
        return Boolean(block.label);
    }
  });
}
