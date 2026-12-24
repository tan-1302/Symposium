import { describe, expect, it } from "vitest";

import { HttpClient } from "@/adapters/http/http-client";
import { HttpGraphRepository } from "@/adapters/http/graph-repository";
import { HttpLearningRepository } from "@/adapters/http/learning-repository";
import { HttpResearchRepository } from "@/adapters/http/research-repository";
import { HttpSourceRepository } from "@/adapters/http/source-repository";
import {
  HttpAttachmentRepository,
  HttpAttachmentService,
} from "@/adapters/http/attachment-repository";
import {
  HttpActivityRepository,
  HttpChecklistRepository,
  HttpCollectionRepository,
  HttpNotesRepository,
} from "@/adapters/http/workspace-repositories";
import {
  UnsupportedClusterRepository,
  UnsupportedGenerationRepository,
  UnsupportedSuggestionRepository,
} from "@/adapters/http/unsupported-repositories";
import {
  ListConsistencyError,
  ListConsistencyUnavailableError,
  fetchConsistentListPage,
} from "@/application/services/list-consistency";
import {
  MINIMAL_RICH_DOC,
  TEST_IDS,
  TEST_NOW,
  createHttpTestBackend,
} from "@/adapters/http/testing/http-test-backend";

function setup() {
  const backend = createHttpTestBackend();
  backend.activeUserId = TEST_IDS.regularUser;
  const client = new HttpClient({
    baseUrl: backend.baseUrl,
    fetchImpl: backend.fetchImpl,
    retryDelayMs: 0,
    timeoutMs: 1_000,
  });
  return { backend, client };
}

const observationRef = {
  type: "observation" as const,
  id: TEST_IDS.observationOne,
};

describe("FE-12A HTTP graph, learning and research adapters", () => {
  it("maps graph snapshots, entity edits, layouts, archives, search and idempotent creation", async () => {
    const { backend, client } = setup();
    const graph = new HttpGraphRepository(client);

    const snapshot = await graph.getGraph({ viewKey: "focus" });
    expect(snapshot.nodes).toHaveLength(2);
    expect(snapshot.layout.viewKey).toBe("focus");
    expect(snapshot.counts).toEqual({ nodes: 2, relationships: 1 });
    expect(
      backend.requests.some(
        (request) => request.path === "/graph" && request.search.get("view") === "focus",
      ),
    ).toBe(true);

    await expect(graph.getGraph({ cursor: "next-page" })).rejects.toMatchObject({
      code: "unsupported",
    });
    await expect(
      graph.getGraph({ focusId: TEST_IDS.observationOne }),
    ).rejects.toMatchObject({ code: "unsupported" });

    const observation = await graph.getObservation(TEST_IDS.observationOne);
    expect(observation.title).toBe("Observation one");
    const updated = await graph.updateObservation(TEST_IDS.observationOne, {
      expectedVersion: 1,
      title: "Updated observation",
      safeSummary: "Updated summary",
    });
    expect(updated).toMatchObject({ version: 2, title: "Updated observation" });
    await expect(
      graph.updateObservation(TEST_IDS.observationOne, {
        expectedVersion: 1,
        title: "Stale",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const connection = await graph.getConnection(TEST_IDS.connectionOne);
    expect(connection.memberIds).toEqual([
      TEST_IDS.observationOne,
      TEST_IDS.observationTwo,
    ]);
    const updatedConnection = await graph.updateConnection(
      TEST_IDS.connectionOne,
      { expectedVersion: 1, title: "Updated connection" },
    );
    expect(updatedConnection.version).toBe(2);

    const createdObservation = await graph.createObservation(
      { kind: "observation", title: "Created observation" },
      { idempotencyKey: "create:observation:0001" },
    );
    expect(createdObservation.id).toBe(TEST_IDS.observationCreated);
    const duplicateObservation = await graph.createObservation(
      { kind: "observation", title: "Created observation" },
      { idempotencyKey: "create:observation:0001" },
    );
    expect(duplicateObservation.id).toBe(createdObservation.id);
    expect(
      backend.requests.find((request) => request.path === "/graph/observations" && request.method === "POST")
        ?.headers["idempotency-key"],
    ).toBe("create:observation:0001");

    const createdConnection = await graph.createConnection(
      {
        kind: "connection",
        title: "Created connection",
        memberIds: [TEST_IDS.observationOne, TEST_IDS.observationTwo],
      },
      { idempotencyKey: "create:connection:0001" },
    );
    expect(createdConnection.id).toBe(TEST_IDS.connectionCreated);

    const layout = await graph.getLayout("cluster");
    expect(layout.viewKey).toBe("cluster");
    const patchedLayout = await graph.patchLayout("cluster", {
      expectedVersion: layout.version,
      positions: [{ observationId: TEST_IDS.observationOne, x: 1, y: 2 }],
    });
    expect(patchedLayout.version).toBe(layout.version + 1);
    await expect(
      graph.patchLayout("cluster", {
        expectedVersion: layout.version,
        positions: [],
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    const preview = await graph.previewObservationArchive(TEST_IDS.observationOne);
    expect(preview.entityType).toBe("observation");
    const archived = await graph.archiveObservation(TEST_IDS.observationOne, {
      expectedVersion: 1,
      idempotencyKey: "archive:observation:0001",
    });
    expect(archived.version).toBe(2);
    const connectionPreview = await graph.previewConnectionArchive(
      TEST_IDS.connectionOne,
    );
    expect(connectionPreview.entityType).toBe("connection");
    await graph.archiveConnection(TEST_IDS.connectionOne, { expectedVersion: 1 });

    const results = await graph.search({ text: "Observation" });
    expect(results[0]).toMatchObject({
      id: TEST_IDS.observationOne,
      matchedFields: ["title"],
    });
  });

  it("keeps locked Stage 2 content private until an explicit reveal", async () => {
    const { client } = setup();
    const learning = new HttpLearningRepository(client);

    const locked = await learning.getLearning(observationRef);
    expect(locked.stage2).toEqual({
      state: "locked",
      revisionId: TEST_IDS.revision,
    });
    expect(JSON.stringify(locked)).not.toContain("coreSolution");

    const revisions = await learning.listRevisions(observationRef);
    expect(revisions).toHaveLength(1);
    expect(revisions[0].stage2State).toBe("locked");

    const revision = await learning.getRevisionLearning(
      observationRef,
      TEST_IDS.revision,
    );
    expect(revision.stage2.state).toBe("locked");

    const revealed = await learning.reveal(
      observationRef,
      TEST_IDS.revision,
    );
    expect(revealed.stage2.state).toBe("revealed");
  });

  it("maps research list/status/CAS CRUD and fails explicit recovery lookup", async () => {
    const { backend, client } = setup();
    const research = new HttpResearchRepository(client);

    const entries = await research.listEntries(observationRef);
    expect(entries).toHaveLength(1);
    expect(entries[0].id).toBe(TEST_IDS.researchEntry);

    backend.researchEntries.push({
      id: "99999999-9999-4999-8999-999999999993",
      entityRef: observationRef,
      type: "hypothesis",
      content: { invalid: true },
      version: 1,
      createdAt: TEST_NOW,
      updatedAt: TEST_NOW,
    } as never);
    const statusList = await research.listEntriesWithStatus(observationRef);
    expect(statusList.entries).toHaveLength(1);
    expect(statusList.unavailable).toHaveLength(1);
    expect(statusList.unavailable[0]).toMatchObject({
      id: "99999999-9999-4999-8999-999999999993",
      entityRef: observationRef,
      type: "hypothesis",
      version: 1,
      reason: "invalid_record",
    });
    backend.researchEntries.pop();

    const created = await research.createEntry(
      {
        entityRef: observationRef,
        type: "hypothesis",
        content: MINIMAL_RICH_DOC,
        title: "Created hypothesis",
      },
      { idempotencyKey: "create:research:0001" },
    );
    expect(created.id).toBe(TEST_IDS.researchEntryCreated);
    const updated = await research.updateEntry(TEST_IDS.researchEntry, {
      expectedVersion: 1,
      content: MINIMAL_RICH_DOC,
      title: "Updated hypothesis",
    });
    expect(updated.version).toBe(2);
    await research.deleteEntry(TEST_IDS.researchEntryCreated, {
      expectedVersion: 1,
      idempotencyKey: "delete:research:0001",
    });
    expect(backend.researchEntries.map((entry) => entry.id)).toEqual([
      TEST_IDS.researchEntry,
    ]);
    await expect(research.resolveCreateEntry()).rejects.toMatchObject({
      code: "unsupported",
    });
  });

  it("creates and unlinks manual sources, while unsupported list/update fail explicitly", async () => {
    const { client } = setup();
    const sources = new HttpSourceRepository(client);

    const manual = await sources.createManualSource(observationRef, {
      title: "Manual source",
      url: "https://example.test/source",
      authors: ["A. Author"],
      publisher: null,
      publishedAt: null,
      retrievedAt: null,
      sourceType: "manual",
      snippet: "Snippet",
      citationKey: null,
    });
    expect(manual).toMatchObject({
      id: TEST_IDS.source,
      entityRef: observationRef,
      citationKey: "manual-eeeeeeee",
      visibility: "pre_reveal",
      manual: true,
    });
    expect(manual.linkKey).toContain(TEST_IDS.sourceLink);

    await sources.unlinkManualSource(manual.linkKey);
    await expect(sources.listManualSources(observationRef)).rejects.toMatchObject({
      code: "unsupported",
    });
    await expect(
      sources.updateManualSource("external-link", {
        title: "Updated",
        url: "https://example.test/updated",
        authors: [],
        publisher: null,
        publishedAt: null,
        retrievedAt: null,
        sourceType: "manual",
        snippet: null,
        citationKey: null,
      }),
    ).rejects.toMatchObject({ code: "unsupported" });
  });
});

describe("FE-12A HTTP workspace and attachment adapters", () => {
  it("preserves R3 revisions for consistent pagination and fails legacy multi-page explicitly", async () => {
    const { backend, client } = setup();
    const notes = new HttpNotesRepository(client);
    backend.notes.unshift({
      ...backend.notes[0],
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3",
      title: "Second note",
    });

    await expect(
      fetchConsistentListPage({
        pageSize: 1,
        offset: 0,
        expectedRevision: null,
        expectedTotal: null,
        fetchPage: (offset, limit, signal) =>
          notes.list({ limit, offset }, signal),
      }),
    ).rejects.toBeInstanceOf(ListConsistencyUnavailableError);

    backend.includeDatasetRevision = true;
    const first = await fetchConsistentListPage({
      pageSize: 1,
      offset: 0,
      expectedRevision: null,
      expectedTotal: null,
      fetchPage: (offset, limit, signal) => notes.list({ limit, offset }, signal),
    });
    expect(first.revision).toBe(7);
    expect(first.consistencyRevision).toBe(7);
    expect(first.total).toBe(2);

    backend.datasetRevision = 8;
    await expect(
      fetchConsistentListPage({
        pageSize: 1,
        offset: 1,
        expectedRevision: first.consistencyRevision,
        expectedTotal: first.total,
        fetchPage: (offset, limit, signal) =>
          notes.list({ limit, offset }, signal),
      }),
    ).rejects.toBeInstanceOf(ListConsistencyError);

    backend.datasetRevision = 7;
    const second = await fetchConsistentListPage({
      pageSize: 1,
      offset: 1,
      expectedRevision: first.consistencyRevision,
      expectedTotal: first.total,
      fetchPage: (offset, limit, signal) => notes.list({ limit, offset }, signal),
    });
    expect(second.items).toHaveLength(1);
    expect(second.items[0].id).not.toBe(first.items[0].id);
  });

  it("maps note CRUD with idempotency, CAS conflicts and archival", async () => {
    const { backend, client } = setup();
    const notes = new HttpNotesRepository(client);
    const options = { idempotencyKey: "create:note:000001" };

    const created = await notes.create(
      {
        title: "New note",
        content: MINIMAL_RICH_DOC,
        entities: [observationRef],
      },
      options,
    );
    expect(created.id).toBe(TEST_IDS.noteCreated);
    const duplicate = await notes.create(
      {
        title: "New note",
        content: MINIMAL_RICH_DOC,
        entities: [observationRef],
      },
      options,
    );
    expect(duplicate.id).toBe(created.id);
    expect(backend.notes.filter((note) => note.id === created.id)).toHaveLength(1);
    expect(
      backend.requests.find(
        (request) => request.path === "/notes" && request.method === "POST",
      )?.headers["idempotency-key"],
    ).toBe(options.idempotencyKey);

    const fetched = await notes.get(created.id);
    expect(fetched.title).toBe("New note");
    const updated = await notes.update(created.id, {
      expectedVersion: 1,
      title: "Updated note",
    });
    expect(updated).toMatchObject({ version: 2, title: "Updated note" });
    await expect(
      notes.update(created.id, { expectedVersion: 1, title: "Stale" }),
    ).rejects.toMatchObject({ code: "conflict" });
    const archived = await notes.archive(created.id, { expectedVersion: 2 });
    expect(archived).toMatchObject({ status: "archived", version: 3 });
  });

  it("maps checklist, collection and activity CRUD", async () => {
    const { client } = setup();
    const checklists = new HttpChecklistRepository(client);
    const collections = new HttpCollectionRepository(client);
    const activity = new HttpActivityRepository(client);

    const list = await checklists.list({ status: "active", limit: 10, offset: 0 });
    expect(list.total).toBe(1);
    const checklist = await checklists.get(TEST_IDS.checklist);
    expect(checklist.items).toHaveLength(1);
    const created = await checklists.create(
      { title: "Created checklist" },
      { idempotencyKey: "create:checklist:0001" },
    );
    expect(created.id).toBe(TEST_IDS.checklist);
    const updated = await checklists.update(TEST_IDS.checklist, {
      expectedVersion: 1,
      title: "Updated checklist",
    });
    expect(updated.title).toBe("Updated checklist");
    const item = await checklists.createItem(
      TEST_IDS.checklist,
      { title: "Created task" },
      { idempotencyKey: "create:task:00000001" },
    );
    expect(item.checklistId).toBe(TEST_IDS.checklist);
    const updatedItem = await checklists.updateItem(TEST_IDS.checklistItem, {
      expectedVersion: 1,
      status: "done",
    });
    expect(updatedItem.status).toBe("done");
    const archivedItem = await checklists.archiveItem(TEST_IDS.checklistItem, 2);
    expect(archivedItem.archivedAt).toBe(TEST_NOW);
    const reordered = await checklists.reorder(TEST_IDS.checklist, {
      expectedVersion: 2,
      itemIds: [TEST_IDS.checklistItem],
    });
    expect(reordered.version).toBe(3);
    const archived = await checklists.archive(TEST_IDS.checklist, 3);
    expect(archived.status).toBe("archived");

    const collectionList = await collections.list({ status: "active" });
    expect(collectionList.total).toBe(1);
    const collection = await collections.get(TEST_IDS.collection);
    expect(collection.members).toEqual([]);
    const createdCollection = await collections.create(
      { name: "Created collection" },
      { idempotencyKey: "create:collection:0001" },
    );
    expect(createdCollection.id).toBe(TEST_IDS.collection);
    const updatedCollection = await collections.update(TEST_IDS.collection, {
      expectedVersion: 1,
      name: "Updated collection",
    });
    expect(updatedCollection.name).toBe("Updated collection");
    const withMembers = await collections.setMembers(TEST_IDS.collection, {
      expectedVersion: 2,
      members: [observationRef],
    });
    expect(withMembers.members).toHaveLength(1);
    expect(withMembers.members[0].entityRef).toEqual(observationRef);
    const archivedCollection = await collections.archive(TEST_IDS.collection, 3);
    expect(archivedCollection.status).toBe("archived");

    const events = await activity.list({ entityType: "note", limit: 10 });
    expect(events.total).toBe(1);
    expect(events.items[0]).toMatchObject({
      actorId: TEST_IDS.regularUser,
      entityType: "note",
    });
  });

  it("completes attachment intent/upload/finalize/read/remove and reports cleanup without listing queue", async () => {
    const { backend, client } = setup();
    const attachments = new HttpAttachmentRepository(client, {
      fetchImpl: backend.fetchImpl,
      apiBaseUrl: backend.baseUrl,
    });

    const intent = await attachments.createUploadIntent({
      entityRef: observationRef,
      filename: "diagram.png",
      mime: "image/png",
      bytes: 8,
    });
    expect(intent).toMatchObject({
      id: TEST_IDS.attachment,
      entityRef: observationRef,
      state: "pending",
    });
    const blob = new Blob(
      [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      { type: "image/png" },
    );
    const finalized = await attachments.finalizeUpload(
      intent.id,
      observationRef,
      blob,
    );
    expect(finalized.state).toBe("ready");
    const listed = await attachments.listAttachments(observationRef);
    expect(listed).toHaveLength(1);
    const content = await attachments.readAttachment(intent.id, observationRef);
    expect(content.metadata.id).toBe(intent.id);
    expect(content.blob.size).toBe(8);
    await expect(
      attachments.readAttachment(intent.id, {
        type: "observation",
        id: TEST_IDS.observationTwo,
      }),
    ).rejects.toMatchObject({ code: "forbidden" });
    await attachments.removeAttachment(intent.id, observationRef);
    expect(await attachments.listAttachments(observationRef)).toEqual([]);

    const workspaceAttachments = new HttpAttachmentService(client, {
      fetchImpl: backend.fetchImpl,
      apiBaseUrl: backend.baseUrl,
    });
    const parent = { type: "note" as const, id: TEST_IDS.note };
    const ticket = await workspaceAttachments.createUploadTicket({
      parent,
      filename: "note.png",
      mime: "image/png",
      bytes: 8,
    });
    expect(ticket.bucket).toBe("attachments");
    await workspaceAttachments.upload(ticket, blob);
    const ready = await workspaceAttachments.finalize(TEST_IDS.attachment);
    expect(ready.state).toBe("ready");
    expect(await workspaceAttachments.list(parent)).toHaveLength(1);
    const ticketContent = await workspaceAttachments.content(TEST_IDS.attachment);
    expect(ticketContent.attachment.id).toBe(TEST_IDS.attachment);
    expect((await workspaceAttachments.readBytes(TEST_IDS.attachment)).size).toBe(8);
    await workspaceAttachments.remove(TEST_IDS.attachment);
    expect(await workspaceAttachments.cleanup(5)).toEqual({
      processed: 1,
      completed: 1,
      failed: 0,
    });
    await expect(workspaceAttachments.listCleanup()).rejects.toMatchObject({
      code: "unsupported",
    });
  });

  it("fails closed for generation, cluster and suggestion operations with no backend contract", async () => {
    const generation = new UnsupportedGenerationRepository();
    const clusters = new UnsupportedClusterRepository();
    const suggestions = new UnsupportedSuggestionRepository();
    for (const call of [
      () => generation.createJob(),
      () => generation.getQuota(),
      () => clusters.listClusters(),
      () => clusters.createCluster(),
      () => suggestions.listSuggestions(),
      () => suggestions.generateSuggestions(),
    ]) {
      await expect(call()).rejects.toMatchObject({ code: "unsupported" });
    }
  });
});
