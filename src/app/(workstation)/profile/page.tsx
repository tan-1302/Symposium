import type { Metadata } from "next";
import { UserRound } from "lucide-react";

import { PagePlaceholder } from "@/components/layout/page-placeholder";

export const metadata: Metadata = {
  title: "Profile",
  description: "Identity, activity and collections for the private workspace.",
};

const scope = [
  "Profile identity: username, bio and avatar",
  "Entity counts across observations and relationships",
  "Activity timeline drawn from safe metadata",
  "Collections for curated reading paths",
] as const;

export default function ProfilePage() {
  return (
    <PagePlaceholder
      eyebrow="Profile"
      title="Researcher identity"
      description="A quiet record of who is doing the thinking: identity, output and the trails worth returning to."
      icon={UserRound}
      emptyTitle="Profile not configured"
      emptyDescription="Profile editing follows account and authentication work. No personal data is collected in this milestone."
      scope={scope}
    />
  );
}
