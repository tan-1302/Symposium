import { describe, expect, it } from "vitest";

import {
  checklistItemTitleValid,
  computeChecklistProgress,
  filterChecklistItems,
  formatDueLabel,
  isOverdue,
  localInputToUtcIso,
  matchesDueFilter,
  moveItemInOrder,
  taskPriorityLabel,
  taskStatusLabel,
  utcIsoToLocalInput,
} from "@/features/checklist/checklist-model";
import type { ChecklistItem } from "@/domain/checklist";

function item(overrides: Partial<ChecklistItem> & { id: string }): ChecklistItem {
  return {
    id: overrides.id,
    checklistId: "90000000-0000-4000-8000-000000000001",
    title: overrides.title ?? "Task",
    description: overrides.description ?? "",
    status: overrides.status ?? "todo",
    priority: overrides.priority ?? "normal",
    dueAt: overrides.dueAt ?? null,
    sortOrder: overrides.sortOrder ?? 1,
    completedAt: overrides.completedAt ?? null,
    archivedAt: overrides.archivedAt ?? null,
    version: overrides.version ?? 1,
    entities: overrides.entities ?? [],
    createdAt: "2026-12-23T10:00:00.000Z",
    updatedAt: "2026-12-23T10:00:00.000Z",
  };
}

describe("FE-09 checklist model", () => {
  it("derives progress from persisted item state including empty checklists", () => {
    expect(computeChecklistProgress([])).toEqual({
      total: 0,
      done: 0,
      percent: 0,
    });
    const items = [
      item({ id: "a", status: "done" }),
      item({ id: "b", status: "todo" }),
      item({ id: "c", status: "in_progress" }),
      item({ id: "d", status: "done", archivedAt: "2026-12-20T00:00:00.000Z" }),
    ];
    expect(computeChecklistProgress(items)).toEqual({
      total: 3,
      done: 1,
      percent: 33,
    });
    const allDone = [
      item({ id: "a", status: "done" }),
      item({ id: "b", status: "done" }),
    ];
    expect(computeChecklistProgress(allDone)).toEqual({
      total: 2,
      done: 2,
      percent: 100,
    });
  });

  it("normalizes local due-date input to UTC and back without drift", () => {
    const input = "2026-12-31T18:30";
    const utc = localInputToUtcIso(input);
    expect(utc).not.toBeNull();
    expect(utc?.endsWith("Z")).toBe(true);
    expect(utcIsoToLocalInput(utc)).toBe(input);
    expect(localInputToUtcIso("")).toBeNull();
    expect(utcIsoToLocalInput(null)).toBe("");
    expect(formatDueLabel(null)).toBe("No due date");
    expect(taskStatusLabel("in_progress")).toBe("In progress");
    expect(taskPriorityLabel("high")).toBe("High");
  });

  it("filters by status, priority, due date and search while excluding done overdue tasks", () => {
    const now = new Date(2026, 11, 23, 12, 0, 0).getTime();
    const overdue = item({
      id: "overdue",
      title: "Overdue task",
      dueAt: new Date(now - 60 * 60 * 1000).toISOString(),
      status: "todo",
      priority: "high",
    });
    const dueToday = item({
      id: "today",
      title: "Today task",
      dueAt: new Date(now + 3 * 60 * 60 * 1000).toISOString(),
      status: "in_progress",
    });
    const upcoming = item({
      id: "upcoming",
      title: "Upcoming task",
      dueAt: new Date(now + 3 * 24 * 60 * 60 * 1000).toISOString(),
      status: "todo",
    });
    const completed = item({
      id: "completed",
      title: "Completed overdue",
      dueAt: new Date(now - 60 * 60 * 1000).toISOString(),
      status: "done",
    });
    const noDue = item({ id: "nodue", title: "No due" });
    const all = [overdue, dueToday, upcoming, completed, noDue];

    expect(isOverdue(overdue, now)).toBe(true);
    expect(isOverdue(completed, now)).toBe(false);
    expect(filterChecklistItems(all, { status: "all", priority: "all", due: "overdue" }, now)).toEqual([
      overdue,
    ]);
    expect(
      filterChecklistItems(all, { status: "all", priority: "all", due: "today" }, now).map(
        (entry) => entry.id,
      ),
    ).toEqual(["overdue", "today", "completed"]);
    expect(
      filterChecklistItems(all, { status: "all", priority: "all", due: "next7" }, now).map(
        (entry) => entry.id,
      ),
    ).toEqual(["today", "upcoming"]);
    expect(
      filterChecklistItems(all, { status: "all", priority: "all", due: "none" }, now).map(
        (entry) => entry.id,
      ),
    ).toEqual(["nodue"]);
    expect(
      filterChecklistItems(all, { status: "done", priority: "all", due: "all", search: "completed" }, now).map(
        (entry) => entry.id,
      ),
    ).toEqual(["completed"]);
    expect(
      filterChecklistItems(all, { status: "all", priority: "high", due: "all" }, now).map(
        (entry) => entry.id,
      ),
    ).toEqual(["overdue"]);
    expect(matchesDueFilter(noDue, "all", now)).toBe(true);
    expect(matchesDueFilter(noDue, "overdue", now)).toBe(false);
  });

  it("reorders deterministically without duplicating or losing items", () => {
    const order = ["a", "b", "c"];
    expect(moveItemInOrder(order, "b", "up")).toEqual(["b", "a", "c"]);
    expect(moveItemInOrder(order, "b", "down")).toEqual(["a", "c", "b"]);
    expect(moveItemInOrder(order, "a", "up")).toEqual(order);
    expect(moveItemInOrder(order, "c", "down")).toEqual(order);
    expect(moveItemInOrder(order, "missing", "up")).toEqual(order);
    expect(checklistItemTitleValid("  ")).toBe(false);
    expect(checklistItemTitleValid("Valid task")).toBe(true);
  });
});
