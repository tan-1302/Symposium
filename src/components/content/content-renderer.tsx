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
              <h3 key={index} className="mt-5 mb-2.5 text-heading font-medium tracking-[-0.015em] text-foreground">
                {block.text}
              </h3>
            );
          case "paragraph":
            return (
              <p key={index} className="my-3 text-[17px] leading-relaxed text-muted-foreground">
                <Inlines inlines={block.inlines} />
              </p>
            );
          case "math_block":
            return <MathRenderer key={index} latex={block.latex} display="block" />;
          case "list":
            return block.ordered ? (
              <ol key={index} className="my-3 list-decimal space-y-1.5 pl-6 text-[17px] leading-relaxed text-muted-foreground">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inlines inlines={item} />
                  </li>
                ))}
              </ol>
            ) : (
              <ul key={index} className="my-3 list-disc space-y-1.5 pl-6 text-[17px] leading-relaxed text-muted-foreground">
                {block.items.map((item, itemIndex) => (
                  <li key={itemIndex}>
                    <Inlines inlines={item} />
                  </li>
                ))}
              </ul>
            );
          case "quote":
            return (
              <blockquote key={index} className="my-4 border-l-2 border-hairline-strong pl-4 font-serif text-[17px] leading-relaxed text-muted-foreground">
                <Inlines inlines={block.inlines} />
              </blockquote>
            );
          case "definition":
            return (
              <p key={index} className="my-3 text-[17px] leading-relaxed text-muted-foreground">
                <strong className="text-foreground">{block.term}</strong>:{" "}
                <Inlines inlines={block.explanation} />
              </p>
            );
          case "code":
            return (
              <pre key={index} className="my-4 overflow-x-auto rounded-xl border border-hairline bg-surface p-4 text-ui-sm leading-relaxed text-foreground">
                <code>{block.code}</code>
              </pre>
            );
          case "callout":
            return (
              <aside key={index} className="glass-inset my-4 rounded-2xl p-4">
                <p className="label-mono text-subtle-foreground">{block.label}</p>
                <ContentRenderer content={{ schemaVersion: 1, blocks: block.blocks }} className="mt-1.5" />
              </aside>
            );
          case "table":
            return (
              <div key={index} className="my-4 overflow-x-auto">
                <table className="w-full border-collapse text-ui-sm">
                  <thead>
                    <tr>
                      {block.headers.map((header, cellIndex) => (
                        <th key={cellIndex} className="border border-hairline px-2.5 py-1.5 text-left text-foreground">
                          {header}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, rowIndex) => (
                      <tr key={rowIndex}>
                        {row.map((cell, cellIndex) => (
                          <td key={cellIndex} className="border border-hairline px-2.5 py-1.5 text-muted-foreground">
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
              <p key={index} className="my-3 text-ui-sm text-subtle-foreground">
                [Image: {block.alt}]
              </p>
            );
          case "entity_reference":
            return (
              <p key={index} className="my-3 text-[17px] leading-relaxed text-muted-foreground">
                {block.label}
              </p>
            );
        }
      })}
    </div>
  );
}
