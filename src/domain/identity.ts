/**
 * Browser-safe identity/session contracts. Real authentication is BE-02; this
 * milestone models two simulated sessions only.
 */
import { z } from "zod";

import { uuidSchema } from "@/domain/contracts";

export const workspaceRoleSchema = z.enum(["owner", "member", "admin"]);
export type WorkspaceRole = z.infer<typeof workspaceRoleSchema>;

export const appSessionSchema = z
  .object({
    userId: uuidSchema,
    workspaceId: uuidSchema,
    role: workspaceRoleSchema,
    displayName: z.string().min(1).max(120),
    workspaceName: z.string().min(1).max(120),
  })
  .strict();

export type AppSession = z.infer<typeof appSessionSchema>;

export const demoSessionSchema = appSessionSchema
  .extend({
    /** Mock-only selector; never treated as a credential. */
    sessionId: z.string().min(1).max(80),
  })
  .strict();

export type DemoSession = z.infer<typeof demoSessionSchema>;

export function toAppSession(session: DemoSession): AppSession {
  return {
    userId: session.userId,
    workspaceId: session.workspaceId,
    role: session.role,
    displayName: session.displayName,
    workspaceName: session.workspaceName,
  };
}
