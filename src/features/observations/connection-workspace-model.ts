import type {
  GraphLinkDTO,
  GraphNodeDTO,
  GraphSnapshot,
} from "@/domain/graph";
import { getDimensionLabel, getObservationKindLabel, getRelationshipKindLabel } from "@/domain/graph";
import type {
  Learning,
  ResearchEntry,
  RevisionSummary,
  SourceDTO,
} from "@/domain/research";
import { docContainsMath } from "@/features/research/document-model";

export interface RelatedEntityItem {
  readonly id: string;
  readonly title: string;
  readonly kind: GraphNodeDTO["kind"];
  readonly kindLabel: string;
  readonly dimensionLabel: string | null;
  readonly status: GraphNodeDTO["status"];
}

export interface RelatedRelationshipGroup {
  readonly id: string;
  readonly kind: GraphLinkDTO["kind"];
  readonly kindLabel: string;
  readonly title: string;
  readonly safeSummary: string;
  readonly status: GraphLinkDTO["status"];
  readonly relatedEntities: readonly RelatedEntityItem[];
}

function toRelatedEntity(node: GraphNodeDTO): RelatedEntityItem {
  return {
    id: node.id,
    title: node.title,
    kind: node.kind,
    kindLabel: getObservationKindLabel(node.kind),
    dimensionLabel: getDimensionLabel(node.dimension),
    status: node.status,
  };
}

export function buildRelatedRelationships(
  snapshot: GraphSnapshot | null | undefined,
  entityId: string,
): RelatedRelationshipGroup[] {
  if (!snapshot) return [];

  const nodeMap = new Map(snapshot.nodes.map((node) => [node.id, node]));
  return snapshot.relationships
    .filter((link) => link.memberIds.includes(entityId))
    .map((link) => {
      const relatedEntities = link.memberIds
        .filter((memberId) => memberId !== entityId)
        .map((memberId) => nodeMap.get(memberId))
        .filter((node): node is GraphNodeDTO => node !== undefined)
        .map(toRelatedEntity);
      return {
        id: link.id,
        kind: link.kind,
        kindLabel: getRelationshipKindLabel(link.kind),
        title:
          link.title ??
          (link.kind === "connection"
            ? "Untitled connection"
            : "Untitled self-string"),
        safeSummary: link.safeSummary,
        status: link.status,
        relatedEntities,
      };
    })
    .sort((a, b) => a.title.localeCompare(b.title));
}

export interface ConnectionMemberItem {
  readonly id: string;
  readonly title: string;
  readonly kind: "observation" | "self-observation";
  readonly kindLabel: string;
  readonly dimensionLabel: string | null;
  readonly safeSummary: string;
  readonly status: GraphNodeDTO["status"];
  readonly ordinal: number;
}

export function buildConnectionMembers(
  snapshot: GraphSnapshot | null | undefined,
  memberIds: readonly string[],
): ConnectionMemberItem[] {
  if (!snapshot) return [];

  const nodeMap = new Map(snapshot.nodes.map((node) => [node.id, node]));
  return memberIds
    .map((memberId, ordinal) => {
      const node = nodeMap.get(memberId);
      if (!node) return null;
      return {
        id: node.id,
        title: node.title,
        kind: node.kind,
        kindLabel: getObservationKindLabel(node.kind),
        dimensionLabel: getDimensionLabel(node.dimension),
        safeSummary: node.safeSummary,
        status: node.status,
        ordinal,
      };
    })
    .filter((item): item is ConnectionMemberItem => item !== null);
}

export interface ResearchEntryGroups {
  readonly hypotheses: readonly ResearchEntry[];
  readonly investigations: readonly ResearchEntry[];
  readonly reflections: readonly ResearchEntry[];
  readonly mathematical: readonly ResearchEntry[];
  readonly all: readonly ResearchEntry[];
}

export function groupResearchEntries(
  entries: readonly ResearchEntry[],
): ResearchEntryGroups {
  const sorted = [...entries].sort((a, b) =>
    b.updatedAt.localeCompare(a.updatedAt),
  );
  return {
    hypotheses: sorted.filter((entry) => entry.type === "hypothesis"),
    investigations: sorted.filter((entry) => entry.type === "investigation"),
    reflections: sorted.filter((entry) => entry.type === "raw_thought"),
    mathematical: sorted.filter((entry) => docContainsMath(entry.content)),
    all: sorted,
  };
}

export function findSourceById(
  sources: readonly SourceDTO[],
  sourceId: string,
): SourceDTO | undefined {
  return sources.find((source) => source.id === sourceId);
}

export function findRevision(
  revisions: readonly RevisionSummary[],
  revisionId: string | null,
): RevisionSummary | undefined {
  if (!revisionId) return undefined;
  return revisions.find((revision) => revision.id === revisionId);
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

/** Deterministic UTC date formatting; never depends on the host locale. */
export function formatIsoDate(value: string | null | undefined): string {
  if (!value) return "Unknown";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!match) return value;
  const year = match[1];
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return value;
  return `${MONTHS[month - 1]} ${day}, ${year}`;
}

export function revealStateLabel(state: Learning["stage2"]["state"]): string {
  switch (state) {
    case "not_generated":
      return "Not generated";
    case "locked":
      return "Locked";
    case "revealed":
      return "Revealed";
  }
}

export function revisionStage2Label(
  state: RevisionSummary["stage2State"],
): string {
  switch (state) {
    case "none":
      return "No Stage 2";
    case "locked":
      return "Stage 2 locked";
    case "revealed":
      return "Stage 2 revealed";
  }
}

export function revisionStage1Label(available: boolean): string {
  return available ? "Stage 1 available" : "No Stage 1";
}

export function sourceTypeLabel(type: SourceDTO["sourceType"]): string {
  switch (type) {
    case "web":
      return "Web source";
    case "manual":
      return "Manual source";
    case "photo":
      return "Photo source";
  }
}

export function researchEntryPreview(entry: ResearchEntry): string {
  return entry.title ?? "";
}