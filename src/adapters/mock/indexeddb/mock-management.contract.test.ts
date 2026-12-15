import { afterAll, beforeAll } from "vitest";

import { demoIds } from "@/adapters/mock/fixtures/demo-ids";
import { STAGE2_CANARY } from "@/adapters/mock/fixtures/demo-seed";
import { DemoDatabase } from "@/adapters/mock/indexeddb/demo-database";
import { initializeDemoData } from "@/adapters/mock/indexeddb/seed";
import { MockGraphRepository } from "@/adapters/mock/indexeddb/mock-graph-repository";
import { MockLearningRepository } from "@/adapters/mock/indexeddb/mock-learning-repository";
import { MockResearchRepository } from "@/adapters/mock/indexeddb/mock-research-repository";
import {
  inspectHistory,
  seedResearchedObservation,
  seedResearchedRelationship,
} from "@/adapters/mock/indexeddb/researched-history-fixture";
import {
  runKnowledgeManagementContractTests,
  type ManagementContractSession,
} from "@/tests/contracts/knowledge-management-contract";

const database = new DemoDatabase(
  `symposium-management-contract-${crypto.randomUUID()}`,
);

beforeAll(async () => {
  await initializeDemoData(await database.open());
});

afterAll(async () => {
  await database.delete();
});

const repositories = (session: ManagementContractSession) => ({
  database,
  workspaceId: session.workspaceId,
  userId: session.userId,
});

runKnowledgeManagementContractTests({
  name: "IndexedDB mock",
  fixture: {
    primary: { workspaceId: demoIds.workspaceA, userId: demoIds.userA },
    secondary: { workspaceId: demoIds.workspaceB, userId: demoIds.userB },
    sameWorkspaceUser: {
      workspaceId: demoIds.workspaceA,
      userId: demoIds.userB,
    },
    canary: STAGE2_CANARY,
  },
  graph: (session) => new MockGraphRepository(repositories(session)),
  research: (session) => new MockResearchRepository(repositories(session)),
  learning: (session) => new MockLearningRepository(repositories(session)),
  seedResearchedRelationship: (session) =>
    seedResearchedRelationship(database, {
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  seedResearchedObservation: (session) =>
    seedResearchedObservation(database, {
      workspaceId: session.workspaceId,
      userId: session.userId,
    }),
  inspectHistory: (session, entityRef) =>
    inspectHistory(
      database,
      { workspaceId: session.workspaceId, userId: session.userId },
      entityRef,
    ),
});
