import type { RichBlocks, RichInline } from "@/domain/content";

import { MathRenderer } from "@/components/content/math-renderer";

function Inlines({ inlines }: { inlines: readonly RichInline[] }) {
  return (
    <>
      {inlines.map((inline, index) => {
        switch (inline.type) {
          case "text":
            return (
              <span
                key={index}
                className={
                  inline.bold ? "font-medium text-foreground" : undefined
                }
              >
                {inline.italic ? <em>{inline.text}</em> : inline.text}
              </span>
            );
          case "math_inline":
            return <MathRenderer key={index} latex={inline.latex} />;
          case "citation":
            return (
              <span key={index} className="label-mono rounded border border-hairline px-1">
                citation
              </span>
            );
          case "entity_reference":
            return (
              <span key={index} className="label-mono rounded border border-hairline px-1">
                {inline.label}
              </span>
            );
        }
      })}
    </>
  );
}

/** Minimal C04 block renderer shared by both workspace types. */
export function ContentRenderer({
  content,
  className,
}: {
  content: RichBlocks;
  className?: string;
}) {
  return (
    <div className={className}>
      {content.blocks.map((block, index) => {
        switch (block.type) {
          case "heading":
            return (
              <h3 key={index} className="mt-4 mb-2 text-[15px] font-medium text-foreground">
                {block.text}
              </h3>
            );
          case "paragraph":
            return (
              <p key={index} className="my-2 text-[13px] leading-relaxed text-muted-foreground">
                <Inlines inlines={block.inlines} />
              </p>
            );
          case "math_block":
            return <MathRenderer key={index} latex={block.latex} display="block" />;
          case "list":
            return block.ordered ? (
              <ol key={index} className="my-2 list-decimal space-y-1 pl-5 text-[13px] text-muted-foreground">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inlines inlines={item} />
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={index} className="my-2 list-disc space-y-1 pl-5 text-[13px] text-muted-foreground">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inlines inlines={item} />
                  </li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote key={index} className="my-3 border-l border-hairline-strong pl-3 text-[13px] text-muted-foreground">
                <Inlines inlines={block.inlines} />
              </blockquote>
            );
          case "definition":
            return (
              <p key={index} className="my-2 text-[13px] text-muted-foreground">
                <strong className="text-foreground">{block.term}</strong>:{" "}
                <Inlines inlines={block.explanation} />
              </p>
            );
          case "code":
            return (
              <pre key={index} className="my-3 overflow-x-auto rounded-lg border border-hairline bg-surface p-3 text-[12px] text-foreground">
                <code>{block.code}</code>
              </pre>
            );
          case "callout":
            return (
              <aside key={index} className="glass-inset my-3 rounded-xl p-3">
                <p className="label-mono text-subtle-foreground">{block.label}</p>
                <ContentRenderer content={{ schemaVersion: 1, blocks: block.blocks }} className="mt-1" />
              </aside>
            );
          case "table":
            return (
              <div key={index} className="my-3 overflow-x-auto">
                <table className="w-full border-collapse text-[12px]">
                  <thead>
                    <tr>
                      {block.headers.map((header, cellIndex) => (
                        <th key={cellIndex} className="border border-hairline px-2 py-1 text-left text-foreground">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className="border border-hairline px-2 py-1 text-muted-foreground">
                            <Inlines inlines={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          case "image":
            return (
              <p key={index} className="my-2 text-[12px] text-subtle-foreground">
                [Image: {block.alt}]
              </p>
            );
          case "entity_reference":
            return (
              <p key={index} className="my-2 text-[13px] text-muted-foreground">
                {block.label}
              </p>
            );
        }
      })}
    </div>
  );
}
