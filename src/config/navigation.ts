import {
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
  /** Lucide icon rendered at 20px. */
  icon: LucideIcon;
  /** Supporting copy for the mobile sheet and future command menu. */
  description: string;
}

/**
 * The five primary destinations defined by the product dossier (§3).
 * Order is meaningful: it mirrors the user's learning loop.
 */
export const primaryNavigation: NavItem[] = [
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
  return primaryNavigation.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
}
