import type { AppSession, DemoSession } from "@/domain/identity";
import { toAppSession } from "@/domain/identity";

/**
 * Two simulated identities. This is demo composition only; it is not an auth
 * boundary and never stores a password or token.
 */
export const demoSessionList: readonly DemoSession[] = [
  {
    sessionId: "demo-session-a",
    userId: "11111111-1111-4111-8111-111111111111",
    workspaceId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    role: "owner",
    displayName: "Avery Chen",
    workspaceName: "Avery's private workspace",
  },
  {
    sessionId: "demo-session-b",
    userId: "22222222-2222-4222-8222-222222222222",
    workspaceId: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    role: "owner",
    displayName: "Rowan Diaz",
    workspaceName: "Rowan's private workspace",
  },
];

export const defaultDemoSession = demoSessionList[0];

export function findDemoSession(sessionId: string): DemoSession | undefined {
  return demoSessionList.find((session) => session.sessionId === sessionId);
}

export function asAppSession(session: DemoSession): AppSession {
  return toAppSession(session);
}
