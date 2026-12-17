import type { SupabaseClient, User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { SymposiumError } from "@/domain/contracts";

import {
  deriveFallbackUsername,
  deriveProvisioningNames,
  ensureAccountProvisioned,
  mapSessionContext,
} from "./provisioning";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

const rawContext = {
  userId: USER_ID,
  username: "skye",
  bio: "",
  avatarPath: null,
  profileVersion: 1,
  profileCreatedAt: "2026-12-16T00:00:00.000Z",
  profileUpdatedAt: "2026-12-16T00:00:00.000Z",
  workspaceId: WORKSPACE_ID,
  workspaceName: "Skye workspace",
  role: "owner",
};

function fakeUser(metadata: Record<string, unknown> = {}): User {
  return {
    id: USER_ID,
    email: "skye@symposium.local",
    user_metadata: metadata,
  } as unknown as User;
}

function fakeSupabase(
  rpc: (name: string, args?: Record<string, unknown>) => Promise<{
    data: unknown;
    error: unknown;
  }>,
  schemas: string[] = [],
): SupabaseClient {
  return {
    schema: (schema: string) => {
      schemas.push(schema);
      return {
        rpc: (name: string, args?: Record<string, unknown>) => rpc(name, args),
      };
    },
  } as unknown as SupabaseClient;
}

describe("account provisioning helpers", () => {
  it("derives valid deterministic fallback usernames", () => {
    const fallback = deriveFallbackUsername(USER_ID);
    expect(fallback).toBe("user_111111111111");
    expect(fallback).toMatch(/^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$/);
  });

  it("uses valid signup metadata and falls back for invalid metadata", () => {
    expect(
      deriveProvisioningNames(
        fakeUser({ username: "skye", workspace_name: "Skye workspace" }),
      ),
    ).toEqual({ username: "skye", workspaceName: "Skye workspace" });

    expect(
      deriveProvisioningNames(fakeUser({ username: "Bad User", workspace_name: "" })),
    ).toEqual({
      username: "user_111111111111",
      workspaceName: "user_111111111111's private workspace",
    });
  });

  it("maps the allowlisted session context into validated session + profile DTOs", () => {
    const context = mapSessionContext(fakeUser(), rawContext);
    expect(context.session).toEqual({
      userId: USER_ID,
      workspaceId: WORKSPACE_ID,
      role: "owner",
      displayName: "skye",
      workspaceName: "Skye workspace",
    });
    expect(context.profile).toMatchObject({
      userId: USER_ID,
      email: "skye@symposium.local",
      username: "skye",
      version: 1,
    });
  });

  it("rejects unexpected or secret fields in the RPC response", () => {
    expect(() =>
      mapSessionContext(fakeUser(), { ...rawContext, password: "leak" }),
    ).toThrowError();
  });

  it("returns an existing context without calling bootstrap", async () => {
    const calls: string[] = [];
    const supabase = fakeSupabase(async (name) => {
      calls.push(name);
      return { data: rawContext, error: null };
    });
    const context = await ensureAccountProvisioned(supabase, fakeUser());
    expect(context.session.workspaceId).toBe(WORKSPACE_ID);
    expect(calls).toEqual(["get_session_context"]);
  });

  it("bootstraps an unprovisioned account and reloads the context", async () => {
    let provisioned = false;
    const bootstrapArgs: Record<string, unknown>[] = [];
    const supabase = fakeSupabase(async (name, args) => {
      if (name === "get_session_context") {
        return { data: provisioned ? rawContext : null, error: null };
      }
      if (name === "bootstrap_account") {
        bootstrapArgs.push(args ?? {});
        provisioned = true;
        return { data: WORKSPACE_ID, error: null };
      }
      throw new Error(`unexpected RPC ${name}`);
    });

    const context = await ensureAccountProvisioned(
      supabase,
      fakeUser({ username: "skye", workspace_name: "Skye workspace" }),
    );
    expect(context.session.workspaceId).toBe(WORKSPACE_ID);
    expect(bootstrapArgs).toEqual([
      { p_username: "skye", p_workspace_name: "Skye workspace" },
    ]);
  });

  it("retries once with the UUID fallback when the preferred username conflicts", async () => {
    let attempts = 0;
    const usernames: unknown[] = [];
    const fallbackContext = { ...rawContext, username: "user_111111111111" };
    const supabase = fakeSupabase(async (name, args) => {
      if (name === "get_session_context") {
        return { data: attempts >= 2 ? fallbackContext : null, error: null };
      }
      if (name === "bootstrap_account") {
        usernames.push(args?.p_username);
        attempts += 1;
        if (attempts === 1) {
          return { data: null, error: { code: "23505", message: "duplicate" } };
        }
        return { data: WORKSPACE_ID, error: null };
      }
      throw new Error(`unexpected RPC ${name}`);
    });

    const context = await ensureAccountProvisioned(
      supabase,
      fakeUser({ username: "skye", workspace_name: "Skye workspace" }),
    );
    expect(usernames).toEqual(["skye", "user_111111111111"]);
    expect(context.session.displayName).toBe("user_111111111111");
  });

  it("does not retry non-recoverable provisioning failures", async () => {
    let bootstrapCalls = 0;
    const supabase = fakeSupabase(async (name) => {
      if (name === "get_session_context") return { data: null, error: null };
      bootstrapCalls += 1;
      return {
        data: null,
        error: { code: "SY001", message: "unauthenticated" },
      };
    });

    await expect(ensureAccountProvisioned(supabase, fakeUser())).rejects.toMatchObject({
      code: "unauthenticated",
    });
    expect(bootstrapCalls).toBe(1);
  });

  it("fails closed when the context is still missing after bootstrap", async () => {
    const supabase = fakeSupabase(async (name) => {
      if (name === "get_session_context") return { data: null, error: null };
      return { data: WORKSPACE_ID, error: null };
    });
    await expect(ensureAccountProvisioned(supabase, fakeUser())).rejects.toBeInstanceOf(
      SymposiumError,
    );
  });

  it("calls only the narrow auth_api schema, never the broad api schema", async () => {
    const schemas: string[] = [];
    let provisioned = false;
    const supabase = fakeSupabase(async (name) => {
      if (name === "get_session_context") {
        return { data: provisioned ? rawContext : null, error: null };
      }
      provisioned = true;
      return { data: WORKSPACE_ID, error: null };
    }, schemas);

    await ensureAccountProvisioned(supabase, fakeUser());

    expect(schemas.length).toBeGreaterThan(0);
    expect(schemas.every((schema) => schema === "auth_api")).toBe(true);
  });
});