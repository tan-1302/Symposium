import { describe, expect, it } from "vitest";

import { HttpChecklistRepository } from "@/adapters/http/workspace-repositories";
import { HttpNotesRepository } from "@/adapters/http/workspace-repositories";
import type {
  ActivityRepository,
  AttachmentService,
  ChecklistRepository,
  CollectionRepository,
  NotesRepository,
} from "@/application/ports/workspace-repositories";
import {
  createWorkspaceService,
  type WorkspaceServicePorts,
} from "@/application/services/workspace-service";
import type { HttpClient } from "@/adapters/http/http-client";
import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { SymposiumError, type UUID } from "@/domain/contracts";

const SESSION = {
  userId: demoIds.userA,
  workspaceId: demoIds.workspaceA,
  role: "owner" as const,
  displayName: "Avery Chen",
  workspaceName: "Avery's workspace",
};

function httpLikePorts(): WorkspaceServicePorts {
  return {
    session: SESSION,
    notes: {} as NotesRepository,
    checklists: {} as ChecklistRepository,
    collections: {} as CollectionRepository,
    activity: {} as ActivityRepository,
    attachments: {} as AttachmentService,
  };
}

describe("permanent deletion API-mode contract", () => {
  it("reports no permanent deletion when the adapter does not implement it", () => {
    const service = createWorkspaceService(httpLikePorts());
    expect(service.permanentDeletion).toEqual({
      notes: false,
      checklists: false,
    });
  });

  it("fails closed instead of simulating archive or an invented endpoint", async () => {
    const service = createWorkspaceService(httpLikePorts());
    const noteId = "90000000-0000-4000-8000-000000000001" as UUID;
    const checklistId = "90000000-0000-4000-8000-000000000002" as UUID;

    const noteError = await service
      .deleteNote(noteId, { expectedVersion: 1 })
      .catch((error: unknown) => error);
    expect(noteError).toBeInstanceOf(SymposiumError);
    expect(noteError).toMatchObject({ code: "unsupported" });
    expect((noteError as Error).message).toContain(
      "Permanent note deletion is not supported",
    );

    const checklistError = await service
      .deleteChecklist(checklistId, 1)
      .catch((error: unknown) => error);
    expect(checklistError).toBeInstanceOf(SymposiumError);
    expect(checklistError).toMatchObject({ code: "unsupported" });
    expect((checklistError as Error).message).toContain(
      "Permanent checklist deletion is not supported",
    );
  });

  it("exposes permanent deletion only when an adapter genuinely implements it", async () => {
    const calls: string[] = [];
    const ports = httpLikePorts();
    const service = createWorkspaceService({
      ...ports,
      notes: {
        ...(ports.notes as object),
        delete: async (id: UUID, input: { expectedVersion: number }) => {
          calls.push(`note:${id}:${input.expectedVersion}`);
        },
      } as NotesRepository,
      checklists: {
        ...(ports.checklists as object),
        delete: async (id: UUID, version: number) => {
          calls.push(`checklist:${id}:${version}`);
        },
      } as ChecklistRepository,
    });

    expect(service.permanentDeletion).toEqual({
      notes: true,
      checklists: true,
    });
    const noteId = "90000000-0000-4000-8000-000000000003" as UUID;
    const checklistId = "90000000-0000-4000-8000-000000000004" as UUID;
    await service.deleteNote(noteId, { expectedVersion: 2 });
    await service.deleteChecklist(checklistId, 3);
    expect(calls).toEqual([`note:${noteId}:2`, `checklist:${checklistId}:3`]);
  });

  it("keeps the accepted HTTP adapters archive-only (no invented DELETE contract)", () => {
    const unusedClient = {} as HttpClient;
    const notes = new HttpNotesRepository(unusedClient);
    const checklists = new HttpChecklistRepository(unusedClient);
    expect("delete" in notes).toBe(false);
    expect("delete" in checklists).toBe(false);
    expect(typeof (notes as unknown as Record<string, unknown>).delete).toBe(
      "undefined",
    );
    expect(
      typeof (checklists as unknown as Record<string, unknown>).delete,
    ).toBe("undefined");
  });
});
