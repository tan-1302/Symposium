/**
 * Static product identity. Keep copy in one place so the shell, metadata and
 * future onboarding screens cannot drift apart.
 */
export const siteConfig = {
  name: "Symposium",
  shortName: "SYM",
  tagline: "Learning Across Dimensions",
  description:
    "A private, cross-dimensional learning workstation for observations, relationships and research.",
  workspaceLabel: "Private workspace",
  milestoneLabel: "M00 · Foundation",
} as const;

export type SiteConfig = typeof siteConfig;
