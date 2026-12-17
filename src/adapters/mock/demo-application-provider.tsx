"use client";

import * as React from "react";

import { asAppSession } from "@/adapters/mock/demo-sessions";
import { demoRuntime } from "@/adapters/mock/demo-runtime";
import { ApplicationProvider } from "@/application/runtime/application-provider";
import type {
  ApplicationRuntime,
  DemoSessionOption,
} from "@/application/runtime/application-runtime";
import { assertDemoWiringAllowed } from "@/config/runtime";

/**
 * Demo composition root. This is the only browser module that imports the
 * IndexedDB runtime. It is guarded against API/production mode.
 */
export function DemoApplicationProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  assertDemoWiringAllowed();

  const session = React.useSyncExternalStore(
    demoRuntime.subscribe,
    demoRuntime.getSnapshot,
    demoRuntime.getServerSnapshot,
  );

  const runtime = React.useMemo<ApplicationRuntime>(() => {
    const sessions: DemoSessionOption[] = demoRuntime
      .getDemoSessionOptions()
      .map((option) => ({
        sessionId: option.sessionId,
        userId: option.userId,
        workspaceId: option.workspaceId,
        displayName: option.displayName,
        workspaceName: option.workspaceName,
      }));

    return {
      mode: "demo",
      session: asAppSession(session),
      knowledge: demoRuntime.createKnowledgeService(session),
      relationshipAliases: demoRuntime.getRelationshipAliases(),
      initialize: () => demoRuntime.initialize(),
      capabilities: {
        demo: {
          sessions,
          switchSession: async (sessionId) => {
            await demoRuntime.switchDemoSession(sessionId);
          },
          resetDemoData: () => demoRuntime.resetDemoData(),
          simulateReadFailure: () => demoRuntime.failNextRead(),
          simulateLayoutWriteFailure: () =>
            demoRuntime.failNextLayoutWriteOnce(),
          simulateResearchWriteFailure: () =>
            demoRuntime.failNextResearchWriteOnce(),
        },
      },
    };
  }, [session]);

  return (
    <ApplicationProvider runtime={runtime}>{children}</ApplicationProvider>
  );
}
