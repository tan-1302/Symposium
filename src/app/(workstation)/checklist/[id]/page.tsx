import type { Metadata } from "next";

import { ChecklistDetail } from "@/features/checklist/components/checklist-detail";

export const instant = false;

export const metadata: Metadata = {
  title: "Checklist detail",
  description:
    "Manage checklist items, completion state, ordering, due dates and entity links.",
};

export default async function ChecklistDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ChecklistDetail key={id} checklistId={id} />;
}
