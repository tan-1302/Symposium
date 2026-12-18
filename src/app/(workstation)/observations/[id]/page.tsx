import type { Metadata } from "next";

import { ObservationWorkspace } from "@/features/observations/components/observation-workspace";

export const instant = false;

export const metadata: Metadata = {
  title: "Observation workspace",
  description:
    "Research workspace for an Observation or Self-Observation with staged learning and personal research.",
};

export default async function ObservationWorkspacePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ObservationWorkspace key={id} id={id} />;
}
