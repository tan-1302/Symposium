import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import {
  ApplicationProvider,
  useApplicationRuntime,
} from "@/application/runtime/application-provider";
import type {
  ApplicationRuntime,
} from "@/application/runtime/application-runtime";
import type { KnowledgeServiceApi } from "@/application/services/knowledge-service";
import type { AccountServiceApi } from "@/application/services/account-service";
import type { AdminServiceApi } from "@/application/services/admin-service";
import type { AuthServiceApi } from "@/application/services/auth-service";

function Consumer() {
  const runtime = useApplicationRuntime();
  return (
    <span>
      {runtime.mode}:{runtime.knowledge.session.displayName}:
      {runtime.capabilities.demo ? "demo" : "no-demo-controls"}
    </span>
  );
}

describe("adapter-neutral application composition", () => {
  it("provides alternative service implementations through the context", () => {
    const session = {
      userId: "11111111-1111-4111-8111-111111111111",
      workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      role: "owner" as const,
      displayName: "Alternative Actor",
      workspaceName: "API workspace",
    };
    const fakeKnowledge = {
      session,
      getPlaygroundData: async () => {
        throw new Error("not used");
      },
    } as unknown as KnowledgeServiceApi;

    const runtime: ApplicationRuntime = {
      mode: "api",
      session,
      authState: { status: "anonymous", account: null },
      auth: {} as AuthServiceApi,
      knowledge: fakeKnowledge,
      workspace: {
        session,
      } as unknown as ApplicationRuntime["workspace"],
      account: {} as AccountServiceApi,
      admin: {} as AdminServiceApi,
      relationshipAliases: {},
      initialize: async () => {},
      capabilities: {},
    };

    const html = renderToStaticMarkup(
      <ApplicationProvider runtime={runtime}>
        <Consumer />
      </ApplicationProvider>,
    );

    expect(html).toContain("api:Alternative Actor:no-demo-controls");
  });
});
