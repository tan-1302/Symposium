import type { Metadata } from "next";
import { Settings2 } from "lucide-react";

import { PagePlaceholder } from "@/components/layout/page-placeholder";

export const metadata: Metadata = {
  title: "Settings",
  description: "Appearance, account, privacy and research preferences.",
};

const scope = [
  "Appearance: theme, density and reduced motion",
  "Account and session management",
  "Provider credentials, masked and revocable",
  "Generation preferences and privacy controls",
  "Usage, quotas and data export",
] as const;

export default function SettingsPage() {
  return (
    <PagePlaceholder
      eyebrow="Settings"
      title="Workspace configuration"
      description="Every preference that governs the workstation, grouped by intent rather than by screen."
      icon={Settings2}
      emptyTitle="Settings not wired"
      emptyDescription="Controls appear alongside the account, credential and privacy milestones. Nothing is configurable yet."
      scope={scope}
    />
  );
}
