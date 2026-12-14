import type { IDBPDatabase } from "idb";

import { observationSchema, connectionSchema } from "@/domain/graph";
import { stage1Schema, stage2Schema } from "@/domain/research";
import { parseRichDoc } from "@/domain/content";

import { createDemoSeed, type DemoSeedData } from "@/adapters/mock/fixtures/demo-seed";
import type {
  ConnectionRecord,
  DemoDB,
  ObservationRecord,
} from "@/adapters/mock/indexeddb/schema";

function entityWithoutStorageFields(
  record: ObservationRecord | ConnectionRecord,
) {
  const { workspaceId, createdBy, ...entity } = record;
  // Storage-only fields are intentionally excluded from domain validation.
  void workspaceId;
  void createdBy;
  return entity;
}

function validateSeed(seed: DemoSeedData): void {
  for (const observation of seed.observations) {
    observationSchema.parse(entityWithoutStorageFields(observation));
  }
  for (const connection of seed.connections) {
    connectionSchema.parse(entityWithoutStorageFields(connection));
  }
  for (const revision of seed.revisions) {
    if (revision.stage1) stage1Schema.parse(revision.stage1);
    if (revision.stage2) stage2Schema.parse(revision.stage2);
  }
  for (const entry of seed.researchEntries) {
    parseRichDoc(entry.content);
  }
}

/**
 * First-run demo seeding. Explicitly called by the mock runtime; repositories
 * never auto-seed an empty workspace. The marker is written last in the same
 * transaction, so a crash cannot half-mark a seed.
 */
export async function initializeDemoData(
  db: IDBPDatabase<DemoDB>,
): Promise<boolean> {
  const seed = createDemoSeed();
  validateSeed(seed);

  const tx = db.transaction(
    [
      "meta",
      "workspaces",
      "observations",
      "connections",
      "connectionMembers",
      "layouts",
      "layoutPositions",
      "revisions",
      "reveals",
      "sources",
      "sourceLinks",
      "researchEntries",
    ],
    "readwrite",
  );

  const existing = await tx.objectStore("meta").get("fixture");
  if (existing) {
    await tx.done;
    return false;
  }

  for (const workspace of seed.workspaces) {
    await tx.objectStore("workspaces").put(workspace);
  }
  for (const observation of seed.observations) {
    await tx.objectStore("observations").put(observation);
  }
  for (const connection of seed.connections) {
    await tx.objectStore("connections").put(connection);
  }
  for (const member of seed.members) {
    await tx.objectStore("connectionMembers").put(member);
  }
  for (const layout of seed.layouts) {
    await tx.objectStore("layouts").put(layout);
  }
  for (const position of seed.layoutPositions) {
    await tx.objectStore("layoutPositions").put(position);
  }
  for (const revision of seed.revisions) {
    await tx.objectStore("revisions").put(revision);
  }
  for (const reveal of seed.reveals) {
    await tx.objectStore("reveals").put(reveal);
  }
  for (const source of seed.sources) {
    await tx.objectStore("sources").put(source);
  }
  for (const link of seed.sourceLinks) {
    await tx.objectStore("sourceLinks").put(link);
  }
  for (const entry of seed.researchEntries) {
    await tx.objectStore("researchEntries").put(entry);
  }

  await tx.objectStore("meta").put(seed.meta);
  await tx.done;
  return true;
}
