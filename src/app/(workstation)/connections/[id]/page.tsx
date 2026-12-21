import type { Metadata } from "next";

import { ConnectionWorkspace } from "@/features/observations/components/connection-workspace";

export const instant = false;

export const metadata: Metadata = {
  title: "Connection workspace",
  description:
    "Research workspace for a Connection or Self-String with staged learning and personal research.",
};

export default async function ConnectionWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ConnectionWorkspace key={id} id={id} />;
}