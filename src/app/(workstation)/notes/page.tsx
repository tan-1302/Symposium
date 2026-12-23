import type { Metadata } from "next";

import { NotesScreen } from "@/features/notes/components/notes-screen";

export const metadata: Metadata = {
  title: "Notes",
  description:
    "Personal research notebook with structured rich text, exact LaTeX, private attachments and graph associations.",
};

export default function NotesPage() {
  return <NotesScreen />;
}
