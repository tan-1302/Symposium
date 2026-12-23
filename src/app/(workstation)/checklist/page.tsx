import type { Metadata } from "next";

import { ChecklistScreen } from "@/features/checklist/components/checklist-screen";

export const metadata: Metadata = {
  title: "Checklist",
  description:
    "Research tracking checklists with ordered tasks, progress, knowledge links and archive support.",
};

export default function ChecklistPage() {
  return <ChecklistScreen />;
}
