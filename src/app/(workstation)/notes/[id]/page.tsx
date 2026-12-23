import type { Metadata } from "next";

import { NoteEditor } from "@/features/notes/components/note-editor";

export const instant = false;

export const metadata: Metadata = {
  title: "Note",
  description:
    "Edit a note with structured rich text, exact LaTeX and linked knowledge entities.",
};

export default async function NotePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <NoteEditor key={id} noteId={id} />;
}
