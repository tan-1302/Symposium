import { describe, expect, it } from "vitest";

import { DemoRuntime } from "@/adapters/mock/demo-runtime";
import { demoSessionList } from "@/adapters/mock/demo-sessions";
import { graphQueryKey } from "@/features/playground/queries/use-playground-graph";

describe("reactive session isolation", () => {
  it("scopes graph cache keys by workspace and actor", () => {
    const [a, b] = demoSessionList;
    expect(graphQueryKey(a.workspaceId, a.userId)).not.toEqual(
      graphQueryKey(b.workspaceId, b.userId),
    );
  });

  it("captures the session that started a request", async () => {
    const runtime = new DemoRuntime();
    const [a, b] = demoSessionList;
    const serviceA = runtime.createKnowledgeService(a);

    await runtime.switchDemoSession(b.sessionId);

    // A late response from the request started under A still writes the A
    // cache entry and can never populate B's workspace.
    expect(serviceA.session.workspaceId).toBe(a.workspaceId);
    expect(serviceA.session.userId).toBe(a.userId);
    expect(runtime.getSnapshot().workspaceId).toBe(b.workspaceId);
  });
});
