"use client";

import { z } from "zod";

import { parseContract, uuidSchema, type MutationOptions, type UUID } from "@/domain/contracts";
import {
  archiveNoteInputSchema,
  createNoteInputSchema,
  noteListQuerySchema,
  noteListSchema,
  noteSchema,
  updateNoteInputSchema,
  type ArchiveNoteInput,
  type CreateNoteInput,
  type Note,
  type NoteList,
  type UpdateNoteInput,
} from "@/domain/notes";
import {
  checklistItemSchema,
  checklistListQuerySchema,
  checklistListSchema,
  checklistSchema,
  checklistSummarySchema,
  createChecklistInputSchema,
  createChecklistItemInputSchema,
  reorderChecklistItemsInputSchema,
  updateChecklistInputSchema,
  updateChecklistItemInputSchema,
  type Checklist,
  type ChecklistItem,
  type ChecklistList,
  type CreateChecklistInput,
  type CreateChecklistItemInput,
  type ReorderChecklistItemsInput,
  type UpdateChecklistInput,
  type UpdateChecklistItemInput,
} from "@/domain/checklist";
import {
  activityListQuerySchema,
  activityListSchema,
  collectionListQuerySchema,
  collectionListSchema,
  collectionSchema,
  createCollectionInputSchema,
  setCollectionMembersInputSchema,
  updateCollectionInputSchema,
  type ActivityList,
  type Collection,
  type CollectionList,
  type CreateCollectionInput,
  type SetCollectionMembersInput,
  type UpdateCollectionInput,
} from "@/domain/collections";
import type {
  ActivityRepository,
  ChecklistListQuery,
  ChecklistRepository,
  CollectionListQuery,
  CollectionRepository,
  NoteListOptions,
  NotesRepository,
} from "@/application/ports/workspace-repositories";
import type { HttpClient, HttpQueryValue } from "@/adapters/http/http-client";

const expectedVersionBodySchema = z
  .object({ expectedVersion: z.number().int().positive() })
  .strict();

function pathId(id: string, label: string): string {
  return encodeURIComponent(parseContract(uuidSchema, id, label));
}

function compactQuery(
  query: Record<string, unknown>,
): Record<string, HttpQueryValue> {
  const result: Record<string, HttpQueryValue> = {};
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    if (
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      result[key] = value;
    }
  }
  return result;
}

export class HttpNotesRepository implements NotesRepository {
  constructor(private readonly client: HttpClient) {}

  async list(
    query: NoteListOptions = {},
    signal?: AbortSignal,
  ): Promise<NoteList> {
    const parsed = parseContract(
      noteListQuerySchema,
      {
        ...(query.q !== undefined ? { q: query.q } : {}),
        ...(query.tag !== undefined ? { tag: query.tag } : {}),
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.entityType !== undefined
          ? { entityType: query.entityType }
          : {}),
        ...(query.entityId !== undefined ? { entityId: query.entityId } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      },
      "note list query",
    );
    return this.client.get("/notes", noteListSchema, {
      query: compactQuery(parsed),
      signal,
    });
  }

  async get(id: string, signal?: AbortSignal): Promise<Note> {
    return this.client.get(`/notes/${pathId(id, "note id")}`, noteSchema, {
      signal,
    });
  }

  async create(input: CreateNoteInput, options: MutationOptions): Promise<Note> {
    return this.client.request("/notes", {
      method: "POST",
      body: input,
      bodySchema: createNoteInputSchema,
      responseSchema: noteSchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async update(id: string, input: UpdateNoteInput): Promise<Note> {
    return this.client.request(`/notes/${pathId(id, "note id")}`, {
      method: "PATCH",
      body: input,
      bodySchema: updateNoteInputSchema,
      responseSchema: noteSchema,
    });
  }

  async archive(id: string, input: ArchiveNoteInput): Promise<Note> {
    return this.client.request(`/notes/${pathId(id, "note id")}`, {
      method: "DELETE",
      body: input,
      bodySchema: archiveNoteInputSchema,
      responseSchema: noteSchema,
    });
  }
}

export class HttpChecklistRepository implements ChecklistRepository {
  constructor(private readonly client: HttpClient) {}

  async list(
    query: ChecklistListQuery = {},
    signal?: AbortSignal,
  ): Promise<ChecklistList> {
    const parsed = parseContract(
      checklistListQuerySchema,
      {
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      },
      "checklist list query",
    );
    return this.client.get("/checklists", checklistListSchema, {
      query: compactQuery(parsed),
      signal,
    });
  }

  async get(id: string, signal?: AbortSignal): Promise<Checklist> {
    return this.client.get(
      `/checklists/${pathId(id, "checklist id")}`,
      checklistSchema,
      { signal },
    );
  }

  async create(
    input: CreateChecklistInput,
    options: MutationOptions,
  ): Promise<ChecklistList["items"][number]> {
    return this.client.request("/checklists", {
      method: "POST",
      body: input,
      bodySchema: createChecklistInputSchema,
      responseSchema: checklistSummarySchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async update(
    id: string,
    input: UpdateChecklistInput,
  ): Promise<ChecklistList["items"][number]> {
    return this.client.request(`/checklists/${pathId(id, "checklist id")}`, {
      method: "PATCH",
      body: input,
      bodySchema: updateChecklistInputSchema,
      responseSchema: checklistSummarySchema,
    });
  }

  async archive(
    id: string,
    expectedVersion: number,
  ): Promise<ChecklistList["items"][number]> {
    return this.client.request(`/checklists/${pathId(id, "checklist id")}`, {
      method: "DELETE",
      body: { expectedVersion },
      bodySchema: expectedVersionBodySchema,
      responseSchema: checklistSummarySchema,
    });
  }

  async createItem(
    checklistId: string,
    input: CreateChecklistItemInput,
    options: MutationOptions,
  ): Promise<ChecklistItem> {
    return this.client.request(
      `/checklists/${pathId(checklistId, "checklist id")}/items`,
      {
        method: "POST",
        body: input,
        bodySchema: createChecklistItemInputSchema,
        responseSchema: checklistItemSchema,
        idempotencyKey: options.idempotencyKey,
        signal: options.signal,
      },
    );
  }

  async updateItem(
    id: string,
    input: UpdateChecklistItemInput,
  ): Promise<ChecklistItem> {
    return this.client.request(`/checklist-items/${pathId(id, "task id")}`, {
      method: "PATCH",
      body: input,
      bodySchema: updateChecklistItemInputSchema,
      responseSchema: checklistItemSchema,
    });
  }

  async archiveItem(id: string, expectedVersion: number): Promise<ChecklistItem> {
    return this.client.request(`/checklist-items/${pathId(id, "task id")}`, {
      method: "DELETE",
      body: { expectedVersion },
      bodySchema: expectedVersionBodySchema,
      responseSchema: checklistItemSchema,
    });
  }

  async reorder(
    checklistId: string,
    input: ReorderChecklistItemsInput,
  ): Promise<Checklist> {
    return this.client.request(
      `/checklists/${pathId(checklistId, "checklist id")}/reorder`,
      {
        method: "POST",
        body: input,
        bodySchema: reorderChecklistItemsInputSchema,
        responseSchema: checklistSchema,
      },
    );
  }
}

export class HttpCollectionRepository implements CollectionRepository {
  constructor(private readonly client: HttpClient) {}

  async list(
    query: CollectionListQuery = {},
    signal?: AbortSignal,
  ): Promise<CollectionList> {
    const parsed = parseContract(
      collectionListQuerySchema,
      {
        ...(query.status !== undefined ? { status: query.status } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      },
      "collection list query",
    );
    return this.client.get("/collections", collectionListSchema, {
      query: compactQuery(parsed),
      signal,
    });
  }

  async get(id: string, signal?: AbortSignal): Promise<Collection> {
    return this.client.get(
      `/collections/${pathId(id, "collection id")}`,
      collectionSchema,
      { signal },
    );
  }

  async create(
    input: CreateCollectionInput,
    options: MutationOptions,
  ): Promise<Collection> {
    return this.client.request("/collections", {
      method: "POST",
      body: input,
      bodySchema: createCollectionInputSchema,
      responseSchema: collectionSchema,
      idempotencyKey: options.idempotencyKey,
      signal: options.signal,
    });
  }

  async update(
    id: string,
    input: UpdateCollectionInput,
  ): Promise<Collection> {
    return this.client.request(`/collections/${pathId(id, "collection id")}`, {
      method: "PATCH",
      body: input,
      bodySchema: updateCollectionInputSchema,
      responseSchema: collectionSchema,
    });
  }

  async setMembers(
    id: string,
    input: SetCollectionMembersInput,
  ): Promise<Collection> {
    return this.client.request(
      `/collections/${pathId(id, "collection id")}/members`,
      {
        method: "PUT",
        body: input,
        bodySchema: setCollectionMembersInputSchema,
        responseSchema: collectionSchema,
      },
    );
  }

  async archive(id: string, expectedVersion: number): Promise<Collection> {
    return this.client.request(`/collections/${pathId(id, "collection id")}`, {
      method: "DELETE",
      body: { expectedVersion },
      bodySchema: expectedVersionBodySchema,
      responseSchema: collectionSchema,
    });
  }
}

export class HttpActivityRepository implements ActivityRepository {
  constructor(private readonly client: HttpClient) {}

  async list(
    query: {
      readonly entityType?: string;
      readonly entityId?: UUID;
      readonly limit?: number;
      readonly offset?: number;
    } = {},
    signal?: AbortSignal,
  ): Promise<ActivityList> {
    const parsed = parseContract(
      activityListQuerySchema,
      {
        ...(query.entityType !== undefined
          ? { entityType: query.entityType }
          : {}),
        ...(query.entityId !== undefined ? { entityId: query.entityId } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
        ...(query.offset !== undefined ? { offset: query.offset } : {}),
      },
      "activity query",
    );
    return this.client.get("/activity", activityListSchema, {
      query: compactQuery(parsed),
      signal,
    });
  }
}
