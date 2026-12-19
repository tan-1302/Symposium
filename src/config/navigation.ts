import {
  House,
  ListChecks,
  NotebookPen,
  Settings2,
  UserRound,
  Waypoints,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export interface NavItem {
  /** Visible label. */
  label: string;
  /** Stable route handled by the workstation route group. */
  href: string;
  /** Lucide icon rendered at 22px. */
  icon: LucideIcon;
  /** Supporting copy for the mobile sheet and future command menu. */
  description: string;
}

/**
 * The primary destinations. Home precedes the Playground as the workstation
 * entry surface; the remaining order mirrors the learning loop.
 */
export const primaryNavigation: NavItem[] = [
  {
    label: "Home",
    href: "/home",
    icon: House,
    description: "Your research workspace overview",
  },
  {
    label: "Playground",
    href: "/playground",
    icon: Waypoints,
    description: "Explore observations and relationships",
  },
  {
    label: "Notes",
    href: "/notes",
    icon: NotebookPen,
    description: "Personal research notebook",
  },
  {
    label: "Checklist",
    href: "/checklist",
    icon: ListChecks,
    description: "Tasks and research tracking",
  },
  {
    label: "Profile",
    href: "/profile",
    icon: UserRound,
    description: "Identity, activity and collections",
  },
  {
    label: "Settings",
    href: "/settings",
    icon: Settings2,
    description: "Appearance, account and privacy",
  },
];

/** Resolve the active destination from the current pathname. */
export function findNavItem(pathname: string): NavItem | undefined {
  const match = primaryNavigation.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  if (match) return match;
  // Observation and Self-Observation workspaces belong to the Playground flow.
  if (pathname.startsWith("/observations/")) {
    return primaryNavigation.find((item) => item.href === "/playground");
  }
  return undefined;
}
