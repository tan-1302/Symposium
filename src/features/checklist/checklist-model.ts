import type { Checklist, ChecklistItem, TaskPriority, TaskStatus } from "@/domain/checklist";

export function taskStatusLabel(status: TaskStatus): string {
  switch (status) {
    case "todo":
      return "To do";
    case "in_progress":
      return "In progress";
    case "done":
      return "Done";
  }
}

export function taskPriorityLabel(priority: TaskPriority): string {
  switch (priority) {
    case "low":
      return "Low";
    case "normal":
      return "Normal";
    case "high":
      return "High";
  }
}

export interface ChecklistProgress {
  readonly total: number;
  readonly done: number;
  readonly percent: number;
}

export function computeChecklistProgress(
  items: readonly Pick<ChecklistItem, "status" | "archivedAt">[],
): ChecklistProgress {
  const active = items.filter((item) => item.archivedAt === null);
  const done = active.filter((item) => item.status === "done").length;
  return {
    total: active.length,
    done,
    percent: active.length === 0 ? 0 : Math.round((done / active.length) * 100),
  };
}

export function progressFromChecklist(checklist: Checklist): ChecklistProgress {
  return computeChecklistProgress(checklist.items);
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/**
 * Locale-explicit due-date convention: the datetime-local control shows and
 * accepts the browser's local timezone; persisted values are UTC ISO strings.
 * Empty input clears the due date.
 */
export function localInputToUtcIso(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

export function utcIsoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatDueLabel(iso: string | null): string {
  if (!iso) return "No due date";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "No due date";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

export function isOverdue(
  item: Pick<ChecklistItem, "status" | "dueAt">,
  now: number = Date.now(),
): boolean {
  if (!item.dueAt || item.status === "done") return false;
  const due = new Date(item.dueAt).getTime();
  return !Number.isNaN(due) && due < now;
}

export type DueFilter = "all" | "overdue" | "today" | "next7" | "none";

export function dueFilterLabel(filter: DueFilter): string {
  switch (filter) {
    case "all":
      return "All due dates";
    case "overdue":
      return "Overdue";
    case "today":
      return "Due today";
    case "next7":
      return "Due in the next 7 days";
    case "none":
      return "No due date";
  }
}

function startOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function matchesDueFilter(
  item: Pick<ChecklistItem, "status" | "dueAt">,
  filter: DueFilter,
  now: number = Date.now(),
): boolean {
  if (filter === "all") return true;
  if (filter === "none") return item.dueAt === null;
  if (!item.dueAt) return false;
  const due = new Date(item.dueAt).getTime();
  if (Number.isNaN(due)) return false;
  if (filter === "overdue") return isOverdue(item, now);
  if (filter === "today") {
    const start = startOfLocalDay(new Date(now));
    return due >= start && due < start + 24 * 60 * 60 * 1000;
  }
  const sevenDaysLater = now + 7 * 24 * 60 * 60 * 1000;
  return due >= now && due <= sevenDaysLater;
}

export function filterChecklistItems(
  items: readonly ChecklistItem[],
  filters: {
    readonly status: "all" | TaskStatus;
    readonly priority: "all" | TaskPriority;
    readonly due: DueFilter;
    readonly search?: string;
  },
  now: number = Date.now(),
): ChecklistItem[] {
  const term = filters.search?.trim().toLowerCase() ?? "";
  return items.filter((item) => {
    if (filters.status !== "all" && item.status !== filters.status) return false;
    if (filters.priority !== "all" && item.priority !== filters.priority) {
      return false;
    }
    if (!matchesDueFilter(item, filters.due, now)) return false;
    if (term) {
      const haystack = [item.title, item.description].join(" ").toLowerCase();
      if (!haystack.includes(term)) return false;
    }
    return true;
  });
}

export function moveItemInOrder(
  itemIds: readonly string[],
  itemId: string,
  direction: "up" | "down",
): string[] {
  const index = itemIds.indexOf(itemId);
  if (index < 0) return [...itemIds];
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= itemIds.length) return [...itemIds];
  const next = [...itemIds];
  const [moved] = next.splice(index, 1);
  if (moved === undefined) return [...itemIds];
  next.splice(target, 0, moved);
  return next;
}

export function checklistTitleValid(title: string): boolean {
  const trimmed = title.trim();
  return trimmed.length > 0 && trimmed.length <= 120;
}

export function checklistItemTitleValid(title: string): boolean {
  const trimmed = title.trim();
  return trimmed.length > 0 && trimmed.length <= 160;
}

export function taskErrorMessage(error: unknown): string {
  if (error && typeof error === "object" && "message" in error) {
    const message = (error as { message?: unknown }).message;
    if (typeof message === "string" && message) return message;
  }
  return "Something went wrong. Please try again.";
}
