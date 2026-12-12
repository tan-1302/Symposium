import type { Metadata } from "next";
import { NotebookPen } from "lucide-react";

import { PagePlaceholder } from "@/components/layout/page-placeholder";

export const metadata: Metadata = {
  title: "Notes",
  description: "Personal research notebook with equations, code and references.",
};

const scope = [
  "Rich-text editor with headings, lists, equations and code blocks",
  "Versioned autosave with conflict detection and draft recovery",
  "Tags, search and backlinks across the workbook",
  "References to observations, connections and research entries",
  "Private attachments with signed access",
] as const;

export default function NotesPage() {
  return (
    <PagePlaceholder
      eyebrow="Notes"
      title="Research notebook"
      description="A private writing surface for hypotheses, derivations and source notes that stay connected to the graph."
      icon={NotebookPen}
      emptyTitle="No notes yet"
      emptyDescription="Notes arrive with the editor milestone. Until then, the shell keeps this destination stable and routable."
      scope={scope}
    />
  );
}
