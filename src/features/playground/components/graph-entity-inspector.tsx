"use client";

import { Badge } from "@/components/ui/badge";
import {
  getDimensionLabel,
  getObservationKindLabel,
  getOriginLabel,
  getRelationshipKindLabel,
} from "@/domain/graph";
import type { SelectionDetails } from "@/domain/graph-projection";

interface PropertyRow {
  readonly label: string;
  readonly value: string;
}

function PropertyList({ rows }: { rows: readonly PropertyRow[] }) {
  return (
    <dl className="glass-inset mt-2 divide-y divide-hairline overflow-hidden rounded-xl">
      {rows.map((row) => (
        <div
          key={row.label}
          className="flex items-center justify-between gap-3 px-2.5 py-2"
        >
          <dt className="text-[12px] text-muted-foreground">{row.label}</dt>
          <dd className="numeric max-w-[60%] truncate text-right text-[12px] text-subtle-foreground">
            {row.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function NodeDetails({ details }: { details: Extract<SelectionDetails, { type: "node" }> }) {
  const { entity, relationshipCount } = details;
  const isSelf = entity.kind === "self-observation";

  return (
    <section aria-label="Selected observation">
      <div className="glass-inset rounded-xl px-3 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="outline">{getObservationKindLabel(entity.kind)}</Badge>
          {isSelf ? <Badge tone="neutral">Personal</Badge> : null}
        </div>
        <h2 className="mt-2 text-[15px] leading-snug font-medium tracking-[-0.01em] text-foreground">
          {entity.title}
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          {entity.description}
        </p>
      </div>

      <h2 className="label-mono mt-5 text-subtle-foreground">Properties</h2>
      <PropertyList
        rows={[
          { label: "Kind", value: getObservationKindLabel(entity.kind) },
          { label: "Origin", value: getOriginLabel(entity.origin) },
          {
            label: "Dimension",
            value: getDimensionLabel(entity.dimension) ?? "Unassigned",
          },
          {
            label: "Relationships",
            value: String(relationshipCount),
          },
        ]}
      />
    </section>
  );
}

function RelationshipDetails({
  details,
}: {
  details: Extract<SelectionDetails, { type: "edge" }>;
}) {
  const { relationship, entities } = details;
  const isConnection = relationship.kind === "connection";
  const body = isConnection
    ? relationship.description
    : relationship.rationale;

  return (
    <section aria-label="Selected relationship">
      <div className="glass-inset rounded-xl px-3 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="outline">
            {getRelationshipKindLabel(relationship.kind)}
          </Badge>
          <Badge tone="neutral">{isConnection ? "Analytical" : "Personal"}</Badge>
        </div>
        <h2 className="mt-2 text-[15px] leading-snug font-medium tracking-[-0.01em] text-foreground">
          {relationship.title}
        </h2>
        <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
          {body}
        </p>
      </div>

      <h2 className="label-mono mt-5 text-subtle-foreground">Properties</h2>
      <PropertyList
        rows={[
          {
            label: "Kind",
            value: getRelationshipKindLabel(relationship.kind),
          },
          { label: "Identifier", value: relationship.id },
          { label: "Connected entities", value: String(entities.length) },
        ]}
      />

      <h2 className="label-mono mt-5 text-subtle-foreground">
        {isConnection ? "Connected observations" : "Personal thread"}
      </h2>
      <ul className="glass-inset mt-2 divide-y divide-hairline overflow-hidden rounded-xl">
        {entities.map((entity) => (
          <li
            key={entity.id}
            className="flex items-center justify-between gap-3 px-2.5 py-2"
          >
            <span className="truncate text-[12px] text-foreground">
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

/**
 * Inspector body for a selected graph entity. The shell owns the panel chrome
 * and the empty state; this feature component owns knowledge-specific fields.
 */
export function GraphEntityInspector({
  details,
}: {
  details: SelectionDetails;
}) {
  if (details.type === "node") {
    return <NodeDetails details={details} />;
  }

  return <RelationshipDetails details={details} />;
}
