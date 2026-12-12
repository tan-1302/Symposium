import type { Metadata } from "next";
import { ListChecks } from "lucide-react";

import { PagePlaceholder } from "@/components/layout/page-placeholder";

export const metadata: Metadata = {
  title: "Checklist",
  description: "Research tasks with priority, due dates and entity links.",
};

const scope = [
  "Checklists and tasks with priority and completion state",
  "Due dates, sorting and overdue review",
  "Links to observations, connections and notes",
  "Inline creation from a selected graph entity",
] as const;

export default function ChecklistPage() {
  return (
    <PagePlaceholder
      eyebrow="Checklist"
      title="Research tracking"
      description="Turn open questions into small, finishable steps and keep each task tied to the idea that produced it."
      icon={ListChecks}
      emptyTitle="No checklists yet"
      emptyDescription="Task management ships after the graph and notes foundations. This view will hold checklists, statuses and linked entities."
      scope={scope}
    />
  );
}
