import { afterAll, beforeAll } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import {
  runRepositoryContractTests,
  type ContractSession,
} from "@/tests/contracts/repository-contract";

const database = new DemoDatabase(`symposium-contract-${crypto.randomUUID()}`);

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

runRepositoryContractTests({
  name: "IndexedDB mock",
  fixture: {
    primary: { workspaceId: demoIds.workspaceA, userId: demoIds.userA },
    secondary: { workspaceId: demoIds.workspaceB, userId: demoIds.userB },
    sameWorkspaceUser: {
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    },
    expectedNodes: 14,
    expectedRelationships: 13,
    lockedRef: { type: "observation", id: demoIds.observations.light },
    canary: STAGE2_CANARY,
  },
  graph: (session: ContractSession) =>
    new MockGraphRepository({
      database,
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  learning: (session: ContractSession) =>
    new MockLearningRepository({
      database,
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  research: (session: ContractSession) =>
    new MockResearchRepository({
      database,
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
});
