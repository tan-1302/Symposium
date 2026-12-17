import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import type { SessionContext } from "@/domain/identity";

import {
  createAuthorizedContext,
  permissionsForRole,
  requireEntityAccess,
  requirePermission,
  resolveAuthorizedWorkspace,
} from "./authorization";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const OTHER_WORKSPACE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const OBSERVATION_ID = "10000000-0000-4000-8000-000000000001";

const session: SessionContext = {
  session: {
    userId: USER_ID,
    workspaceId: WORKSPACE_ID,
    role: "owner",
    displayName: "avery",
    workspaceName: "Avery workspace",
  },
  profile: {
    userId: USER_ID,
    email: "avery@symposium.local",
    username: "avery",
    bio: "",
    avatarPath: null,
    version: 1,
    createdAt: "2026-12-16T00:00:00.000Z",
    updatedAt: "2026-12-16T00:00:00.000Z",
  },
};

describe("authorization helpers", () => {
  it("derives permissions from the stored workspace role", () => {
    expect(permissionsForRole("owner")).toMatchObject({
      canRead: true,
      canWrite: true,
      canManageWorkspace: true,
    });
    expect(permissionsForRole("member").canManageWorkspace).toBe(false);
    expect(permissionsForRole("admin").canRevealOwnResearch).toBe(true);
  });

  it("builds the authorized request context from the derived session", () => {
    const context = createAuthorizedContext(session);
    expect(context.userId).toBe(USER_ID);
    expect(context.workspaceId).toBe(WORKSPACE_ID);
    expect(context.role).toBe("owner");
    expect(() => requirePermission(context, "canWrite")).not.toThrow();
  });

  it("resolves the authorized workspace and rejects another workspace id", () => {
    const context = createAuthorizedContext(session);
    expect(resolveAuthorizedWorkspace(context)).toBe(WORKSPACE_ID);
    expect(resolveAuthorizedWorkspace(context, WORKSPACE_ID)).toBe(WORKSPACE_ID);
    expect(() => resolveAuthorizedWorkspace(context, OTHER_WORKSPACE)).toThrowError(
      /requested record was not found/,
    );
    expect(() => resolveAuthorizedWorkspace(context, "not-a-uuid")).toThrowError();
  });

  it("verifies entity accessibility inside the workspace with RLS client", async () => {
    const lookups: unknown[] = [];
    const supabase = {
      from: (table: string) => ({
        select: () => ({
          eq: (_column: string, id: string) => {
            lookups.push({ table, id });
            return {
              eq: () => ({
                maybeSingle: async () => ({
                  data: { id: OBSERVATION_ID, workspace_id: WORKSPACE_ID },
                  error: null,
                }),
              }),
            };
          },
        }),
      }),
    } as unknown as SupabaseClient;

    const context = createAuthorizedContext(session);
    const row = await requireEntityAccess(
      supabase,
      context,
      "observations",
      OBSERVATION_ID,
    );
    expect(row.workspace_id).toBe(WORKSPACE_ID);
    expect(lookups).toEqual([{ table: "observations", id: OBSERVATION_ID }]);
  });

  it("maps another workspace's or absent entity to not_found", async () => {
    const supabase = {
      from: () => ({
        select: () => ({
          eq: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
          }),
        }),
      }),
    } as unknown as SupabaseClient;

    await expect(
      requireEntityAccess(
        supabase,
        createAuthorizedContext(session),
        "connections",
        OBSERVATION_ID,
      ),
    ).rejects.toMatchObject({ code: "not_found" });
  });
});