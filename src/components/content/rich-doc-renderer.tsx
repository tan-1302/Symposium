import type { ReactNode } from "react";
import Link from "next/link";
import { ImageOff } from "lucide-react";

import type { EntityRef } from "@/domain/contracts";
import type { RichDoc, TipTapMark, TipTapNode } from "@/domain/content";
import { safeExternalUrl } from "@/lib/url";

import { MathRenderer } from "@/components/content/math-renderer";

function safeLinkHref(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^mailto:/i.test(trimmed)) {
    return /^[^\s]+@[^\s]+$/i.test(trimmed.slice(7)) ? trimmed : null;
  }
  return safeExternalUrl(trimmed);
}

function markLinkHref(mark: TipTapMark): string | null {
  return mark.type === "link" ? safeLinkHref(mark.attrs?.href) : null;
}

function renderMarks(content: ReactNode, marks: readonly TipTapMark[]): ReactNode {
  let result = content;
  for (const [index, mark] of marks.entries()) {
    switch (mark.type) {
      case "bold":
        result = <strong key={`mark-${index}-b`}>{result}</strong>;
        break;
      case "italic":
        result = <em key={`mark-${index}-i`}>{result}</em>;
        break;
      case "underline":
        result = (
          <span key={`mark-${index}-u`} className="underline underline-offset-2">
            {result}
          </span>
        );
        break;
      case "strike":
        result = <s key={`mark-${index}-s`}>{result}</s>;
        break;
      case "code":
        result = (
          <code
            key={`mark-${index}-c`}
            className="rounded bg-surface px-1 py-0.5 font-mono text-[0.92em]"
          >
            {result}
          </code>
        );
        break;
      case "link": {
        const href = markLinkHref(mark);
        if (!href) break;
        const target =
          mark.attrs?.target === "_self" ? undefined : "_blank";
        result = (
          <a
            key={`mark-${index}-l`}
            href={href}
            target={target}
            rel={target ? "noreferrer noopener" : undefined}
            className="underline decoration-hairline-strong underline-offset-2 transition-colors hover:decoration-foreground focus-ring rounded-sm"
          >
            {result}
          </a>
        );
        break;
      }
      default:
        break;
    }
  }
  return result;
}

function attrsNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function renderEntityReference(
  entityRef: EntityRef,
  label: string,
  block = false,
): ReactNode {
  if (entityRef.type === "observation") {
    return (
      <Link
        href={`/observations/${entityRef.id}`}
        className={
          block
            ? "inline-flex items-center gap-2 text-ui-lg font-medium text-foreground underline decoration-hairline-strong underline-offset-4 hover:decoration-foreground focus-ring rounded-sm"
            : "font-medium text-foreground underline decoration-hairline-strong underline-offset-2 hover:decoration-foreground focus-ring rounded-sm"
        }
      >
        {label}
      </Link>
    );
  }
  return (
    <span
      title="Connection workspace arrives in FE-05"
      className="font-medium text-foreground"
    >
      {label}
    </span>
  );
}

function renderInlineNode(node: TipTapNode, key: string): ReactNode {
  switch (node.type) {
    case "text": {
      const text = node.text ?? "";
      return (
        <span key={key}>{renderMarks(text, node.marks ?? [])}</span>
      );
    }
    case "inlineMath": {
      const latex = node.attrs?.latex;
      return typeof latex === "string" ? (
        <MathRenderer key={key} latex={latex} />
      ) : (
        <span key={key} className="text-ui-sm text-subtle-foreground">
          [Unsupported math]
        </span>
      );
    }
    case "hardBreak":
      return <br key={key} />;
    case "entityReference": {
      const entityRef = node.attrs?.entityRef as EntityRef | undefined;
      const label =
        typeof node.attrs?.label === "string" && node.attrs.label
          ? node.attrs.label
          : "Referenced entity";
      if (!entityRef) {
        return (
          <span key={key} className="text-ui-sm text-subtle-foreground">
            {label}
          </span>
        );
      }
      return <span key={key}>{renderEntityReference(entityRef, label)}</span>;
    }
    default:
      return null;
  }
}

function renderBlockNode(
  node: TipTapNode,
  key: string,
  resolveAttachmentUrl?: (attachmentId: string) => string | null,
): ReactNode {
  switch (node.type) {
    case "paragraph":
      return (
        <p
          key={key}
          className="my-4 max-w-[68ch] whitespace-pre-wrap break-words text-reading text-muted-foreground"
        >
          {(node.content ?? []).map((child, index) =>
            renderInlineNode(child, `${key}-${index}`),
          )}
        </p>
      );
    case "heading": {
      const level = attrsNumber(node.attrs?.level) ?? 2;
      const Tag =
        level <= 1 ? "h2" : level === 2 ? "h3" : level === 3 ? "h4" : "h5";
      const className =
        level <= 1
          ? "mt-7 mb-3 font-serif text-heading font-medium tracking-[-0.01em] text-foreground"
          : level === 2
            ? "mt-6 mb-2.5 font-serif text-title-lg font-medium tracking-[-0.01em] text-foreground"
            : "mt-5 mb-2 text-title font-medium text-foreground";
      return (
        <Tag key={key} className={`${className} whitespace-pre-wrap break-words`}>
          {(node.content ?? []).map((child, index) =>
            renderInlineNode(child, `${key}-${index}`),
          )}
        </Tag>
      );
    }
    case "bulletList":
      return (
        <ul
          key={key}
          className="my-3.5 list-disc space-y-1.5 pl-6 marker:text-subtle-foreground"
        >
          {(node.content ?? []).map((child, index) =>
            renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </ul>
      );
    case "orderedList": {
      const start = attrsNumber(node.attrs?.start) ?? 1;
      return (
        <ol
          key={key}
          start={start}
          className="my-3.5 list-decimal space-y-1.5 pl-6 marker:text-subtle-foreground"
        >
          {(node.content ?? []).map((child, index) =>
            renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </ol>
      );
    }
    case "listItem":
      return (
        <li
          key={key}
          className="pl-1 text-muted-foreground [&>p]:my-1"
        >
          {(node.content ?? []).map((child, index) =>
            renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </li>
      );
    case "blockquote":
      return (
        <blockquote
          key={key}
          className="my-6 max-w-[64ch] rounded-r-xl border-l-2 border-hairline-strong bg-tint py-2 pr-4 pl-5 font-serif text-reading text-foreground italic"
        >
          {(node.content ?? []).map((child, index) =>
            renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </blockquote>
      );
    case "codeBlock": {
      const language =
        typeof node.attrs?.language === "string" ? node.attrs.language : null;
      const code = (node.content ?? [])
        .map((child) => child.text ?? "")
        .join("");
      return (
        <div key={key} className="my-5">
          {language ? (
            <p className="label-mono mb-1.5 text-subtle-foreground">
              {language}
            </p>
          ) : null}
          <pre className="scrollbar-subtle overflow-x-auto rounded-xl border border-hairline bg-surface p-4 text-ui-sm leading-relaxed text-foreground">
            <code className="whitespace-pre font-mono">{code}</code>
          </pre>
        </div>
      );
    }
    case "horizontalRule":
      return <hr key={key} className="my-6 border-hairline" />;
    case "table":
      return (
        <div
          key={key}
          className="scrollbar-subtle my-5 overflow-x-auto rounded-xl border border-hairline"
        >
          <table className="w-full border-collapse text-ui-sm">
            <tbody>
              {(node.content ?? []).map((row, rowIndex) =>
                renderBlockNode(row, `${key}-${rowIndex}`, resolveAttachmentUrl),
              )}
            </tbody>
          </table>
        </div>
      );
    case "tableRow":
      return (
        <tr key={key} className="border-b border-hairline last:border-b-0">
          {(node.content ?? []).map((cell, index) =>
            renderBlockNode(cell, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </tr>
      );
    case "tableHeader": {
      const colSpan = attrsNumber(node.attrs?.colspan);
      const rowSpan = attrsNumber(node.attrs?.rowspan);
      return (
        <th
          key={key}
          scope="col"
          colSpan={colSpan}
          rowSpan={rowSpan}
          className="bg-surface-recessed px-3 py-2 text-left align-top font-medium text-foreground"
        >
          <div className="whitespace-pre-wrap break-words [&>p]:my-1">
            {(node.content ?? []).map((child, index) =>
              renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
            )}
          </div>
        </th>
      );
    }
    case "tableCell": {
      const colSpan = attrsNumber(node.attrs?.colspan);
      const rowSpan = attrsNumber(node.attrs?.rowspan);
      return (
        <td
          key={key}
          colSpan={colSpan}
          rowSpan={rowSpan}
          className="px-3 py-2 align-top text-muted-foreground"
        >
          <div className="whitespace-pre-wrap break-words [&>p]:my-1">
            {(node.content ?? []).map((child, index) =>
              renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
            )}
          </div>
        </td>
      );
    }
    case "image": {
      const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : "";
      const attachmentId =
        typeof node.attrs?.attachmentId === "string"
          ? node.attrs.attachmentId
          : "";
      const resolved = attachmentId
        ? resolveAttachmentUrl?.(attachmentId) ?? null
        : null;
      const safeResolved =
        resolved &&
        (resolved.startsWith("blob:") ||
          resolved.startsWith("https://") ||
          resolved.startsWith("http://"))
          ? resolved
          : null;
      return (
        <figure
          key={key}
          data-attachment-id={attachmentId || undefined}
          className="surface-card my-5 overflow-hidden rounded-2xl"
        >
          {safeResolved ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={safeResolved}
              alt={alt || "Attached image"}
              className="h-auto max-h-[32rem] w-full object-contain"
            />
          ) : (
            <div className="glass-inset flex min-h-32 flex-col items-center justify-center gap-2 rounded-none px-5 py-8 text-center">
              <ImageOff
                className="size-5 text-subtle-foreground"
                strokeWidth={1.5}
                aria-hidden="true"
              />
              <p className="text-ui-sm text-muted-foreground">
                {alt || "Attached image"}
              </p>
              <p className="label-mono text-subtle-foreground">
                Attachment preview unavailable
              </p>
            </div>
          )}
        </figure>
      );
    }
    case "blockMath": {
      const latex = node.attrs?.latex;
      return typeof latex === "string" ? (
        <MathRenderer key={key} latex={latex} display="block" />
      ) : (
        <p key={key} className="my-3 text-ui-sm text-subtle-foreground">
          [Unsupported math]
        </p>
      );
    }
    case "entityReference": {
      const entityRef = node.attrs?.entityRef as EntityRef | undefined;
      const label =
        typeof node.attrs?.label === "string" && node.attrs.label
          ? node.attrs.label
          : "Referenced entity";
      return (
        <p key={key} className="my-4">
          {entityRef ? (
            renderEntityReference(entityRef, label, true)
          ) : (
            <span className="text-ui-sm text-subtle-foreground">{label}</span>
          )}
        </p>
      );
    }
    case "doc":
      return (
        <div key={key} className="contents">
          {(node.content ?? []).map((child, index) =>
            renderBlockNode(child, `${key}-${index}`, resolveAttachmentUrl),
          )}
        </div>
      );
    default:
      return (
        <p key={key} className="my-3 text-ui-sm text-subtle-foreground">
          Unsupported document node.
        </p>
      );
  }
}

/** Renders a validated personal RichDoc without HTML injection. */
export function RichDocRenderer({
  doc,
  className,
  resolveAttachmentUrl,
}: {
  doc: RichDoc;
  className?: string;
  resolveAttachmentUrl?: (attachmentId: string) => string | null;
}) {
  return (
    <div data-rich-doc="true" className={className}>
      {(doc.doc.content ?? []).map((node, index) =>
        renderBlockNode(node, `doc-${index}`, resolveAttachmentUrl),
      )}
    </div>
  );
}

export function richDocHasContent(doc: RichDoc | null | undefined): boolean {
  if (!doc) return false;
  const visit = (node: TipTapNode): boolean => {
    if (node.type === "text" && (node.text ?? "").trim().length > 0) return true;
    if (node.type === "inlineMath" || node.type === "blockMath") return true;
    if (node.type === "image") return true;
    if (node.type === "entityReference") return true;
    if (node.type === "horizontalRule") return true;
    return (node.content ?? []).some(visit);
  };
  return visit(doc.doc);
}
