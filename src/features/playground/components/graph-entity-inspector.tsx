"use client";

import { Badge } from "@/components/ui/badge";
import {
  getDimensionLabel,
  getObservationKindLabel,
  getOriginLabel,
  getRelationshipKindLabel,
  getStatusLabel,
  relationshipFallbackLabel,
} from "@/domain/graph";
import type { SelectionDetails } from "@/domain/graph-projection";

function Rows({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <dl className="glass-inset mt-2.5 divide-y divide-hairline overflow-hidden rounded-2xl">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-3 px-3.5 py-2.5"
        >
          <dt className="text-ui-sm text-muted-foreground">{row.label}</dt>
          <dd
            className="numeric max-w-[62%] truncate text-right text-ui-sm text-subtle-foreground"
            title={row.value}
          >
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function GraphEntityInspector({ details }: { details: SelectionDetails }) {
  if (details.type === "node") {
    const { node } = details;
    return (
      <section aria-label="Selected observation">
        <div className="glass-inset rounded-2xl px-4 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="outline">{getObservationKindLabel(node.kind)}</Badge>
            {node.kind === "self-observation" ? (
              <Badge tone="neutral">Personal</Badge>
            ) : null}
          </div>
          <h2 className="mt-2.5 text-title-lg leading-snug font-medium tracking-[-0.015em] text-foreground">
            {node.title}
          </h2>
          <p className="mt-2 text-ui leading-relaxed text-muted-foreground">
            {node.safeSummary || "No safe summary has been authored yet."}
          </p>
        </div>
        <h2 className="label-mono mt-6 text-subtle-foreground">Properties</h2>
        <Rows
          rows={[
            { label: "Kind", value: getObservationKindLabel(node.kind) },
            { label: "Origin", value: getOriginLabel(node.origin) },
            { label: "Dimension", value: getDimensionLabel(node.dimension) ?? "Unassigned" },
            { label: "Relationships", value: String(node.linkCount) },
            { label: "Status", value: getStatusLabel(node.status) },
            { label: "Identifier", value: node.id },
          ]}
        />
      </section>
    );
  }

  const { link, entities } = details;
  const kindLabel = getRelationshipKindLabel(link.kind);
  return (
    <section aria-label="Selected relationship">
      <div className="glass-inset rounded-2xl px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="outline">{kindLabel}</Badge>
          <Badge tone="neutral">
            {link.kind === "connection" ? "Analytical" : "Personal"}
          </Badge>
        </div>
        <h2 className="mt-2.5 text-title-lg leading-snug font-medium tracking-[-0.015em] text-foreground">
          {link.title ?? relationshipFallbackLabel(link.kind)}
        </h2>
        <p className="mt-2 text-ui leading-relaxed text-muted-foreground">
          {link.safeSummary || "No safe summary has been authored yet."}
        </p>
      </div>
      <h2 className="label-mono mt-6 text-subtle-foreground">Properties</h2>
      <Rows
        rows={[
          { label: "Kind", value: kindLabel },
          { label: "Identifier", value: link.id },
          { label: "Status", value: getStatusLabel(link.status) },
          { label: "Connected entities", value: String(entities.length) },
        ]}
      />
      <h2 className="label-mono mt-6 text-subtle-foreground">
        {link.kind === "connection" ? "Connected observations" : "Personal thread"}
      </h2>
      <ul className="glass-inset mt-2.5 divide-y divide-hairline overflow-hidden rounded-2xl">
        {entities.map((entity) => (
          <li
            key={entity.id}
            className="flex items-center justify-between gap-3 px-3.5 py-2.5"
          >
            <span className="truncate text-ui-sm text-foreground">
              {entity.title}
            </span>
            <span className="label-mono shrink-0 text-subtle-foreground">
              {entity.kind === "observation" ? "Observation" : "Self"}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
