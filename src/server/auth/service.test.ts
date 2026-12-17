import type { SupabaseClient, User } from "@supabase/supabase-js";
import { describe, expect, it } from "vitest";

import { AuthService } from "./service";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const APP_ORIGIN = "http://127.0.0.1:3000";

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

function fakeUser(): User {
  return {
    id: USER_ID,
    email: "skye@symposium.local",
    user_metadata: { username: "skye", workspace_name: "Skye workspace" },
  } as unknown as User;
}

interface FakeOptions {
  readonly auth?: Record<string, unknown>;
  readonly rpc?: (name: string) => Promise<{ data: unknown; error: unknown }>;
  readonly from?: (table: string) => unknown;
}

function makeSupabase(options: FakeOptions = {}): SupabaseClient {
  const auth = {
    getUser: async () => ({ data: { user: fakeUser() }, error: null }),
    signUp: async () => ({ data: { user: null, session: null }, error: null }),
    signInWithPassword: async () => ({
      data: { user: null, session: null },
      error: null,
    }),
    signOut: async () => ({ error: null }),
    resetPasswordForEmail: async () => ({ error: null }),
    resend: async () => ({ error: null }),
    verifyOtp: async () => ({ data: { user: null, session: null }, error: null }),
    exchangeCodeForSession: async () => ({
      data: { user: null, session: null },
      error: null,
    }),
    refreshSession: async () => ({ data: { user: null, session: null }, error: null }),
    updateUser: async () => ({ data: { user: fakeUser() }, error: null }),
    ...(options.auth ?? {}),
  };
  return {
    auth,
    schema: () => ({
      rpc: async (name: string) =>
        options.rpc
          ? options.rpc(name)
          : name === "get_session_context"
            ? { data: rawContext, error: null }
            : { data: WORKSPACE_ID, error: null },
    }),
    from: (table: string) => {
      if (!options.from) throw new Error("unexpected from");
      return options.from(table);
    },
  } as unknown as SupabaseClient;
}

function service(supabase: SupabaseClient): AuthService {
  return new AuthService({ supabase, appOrigin: APP_ORIGIN });
}

describe("AuthService authentication flows", () => {
  it("registers with verification metadata and no session", async () => {
    const calls: unknown[] = [];
    const supabase = makeSupabase({
      auth: {
        signUp: async (args: unknown) => {
          calls.push(args);
          return { data: { user: { id: USER_ID }, session: null }, error: null };
        },
      },
    });
    const outcome = await service(supabase).register({
      email: "skye@symposium.local",
      password: "SecurePass123",
      username: "skye",
      workspaceName: "Skye workspace",
    });
    expect(outcome).toEqual({ status: "verification_required" });
    expect(calls).toHaveLength(1);
    const args = calls[0] as {
      email: string;
      options: { data: Record<string, string>; emailRedirectTo: string };
    };
    expect(args.email).toBe("skye@symposium.local");
    expect(args.options.data).toEqual({
      username: "skye",
      workspace_name: "Skye workspace",
    });
    expect(args.options.emailRedirectTo).toBe(
      `${APP_ORIGIN}/api/v1/auth/callback?next=%2Fplayground`,
    );
  });

  it("does not reveal an existing email during registration", async () => {
    const supabase = makeSupabase({
      auth: {
        signUp: async () => ({
          data: { user: null, session: null },
          error: { code: "email_exists", status: 400, message: "exists" },
        }),
      },
    });
    await expect(
      service(supabase).register({
        email: "taken@symposium.local",
        password: "SecurePass123",
        username: "taken",
      }),
    ).resolves.toEqual({ status: "verification_required" });
  });

  it("maps login and OTP errors to typed errors", async () => {
    const unconfirmed = makeSupabase({
      auth: {
        signInWithPassword: async () => ({
          data: { user: null, session: null },
          error: { code: "email_not_confirmed", message: "raw provider text" },
        }),
      },
    });
    await expect(
      service(unconfirmed).login({ email: "a@symposium.local", password: "x" }),
    ).rejects.toMatchObject({ code: "forbidden" });

    const badOtp = makeSupabase({
      auth: {
        verifyOtp: async () => ({
          data: { user: null, session: null },
          error: { code: "otp_expired", message: "raw otp detail" },
        }),
      },
    });
    await expect(
      service(badOtp).verifyEmailOtp({
        email: "a@symposium.local",
        token: "000000",
      }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("logs in, provisions idempotently and returns the validated context", async () => {
    let signInArgs: unknown = null;
    const supabase = makeSupabase({
      auth: {
        signInWithPassword: async (args: unknown) => {
          signInArgs = args;
          return { data: { user: fakeUser(), session: {} }, error: null };
        },
      },
    });
    const context = await service(supabase).login({
      email: "skye@symposium.local",
      password: "SecurePass123",
    });
    expect(signInArgs).toEqual({
      email: "skye@symposium.local",
      password: "SecurePass123",
    });
    expect(context.session.workspaceId).toBe(WORKSPACE_ID);
    expect(context.profile.email).toBe("skye@symposium.local");
  });

  it("logs out locally and treats an already-missing session as signed out", async () => {
    const calls: unknown[] = [];
    const supabase = makeSupabase({
      auth: {
        signOut: async (args: unknown) => {
          calls.push(args);
          return { error: null };
        },
      },
    });
    await service(supabase).logout();
    expect(calls).toEqual([{ scope: "local" }]);

    const missing = makeSupabase({
      auth: { signOut: async () => ({ error: { code: "session_not_found" } }) },
    });
    await expect(service(missing).logout()).resolves.toBeUndefined();
  });

  it("requests password reset without confirming whether the email exists", async () => {
    const calls: unknown[] = [];
    const supabase = makeSupabase({
      auth: {
        resetPasswordForEmail: async (email: string, options: unknown) => {
          calls.push({ email, options });
          return { error: { code: "user_not_found" } };
        },
      },
    });
    await service(supabase).requestPasswordReset("skye@symposium.local");
    expect(calls).toEqual([
      {
        email: "skye@symposium.local",
        options: {
          redirectTo: `${APP_ORIGIN}/api/v1/auth/callback?next=%2Freset-password`,
        },
      },
    ]);

    const limited = makeSupabase({
      auth: {
        resetPasswordForEmail: async () => ({
          error: { code: "over_email_send_rate_limit" },
        }),
      },
    });
    await expect(
      service(limited).requestPasswordReset("skye@symposium.local"),
    ).rejects.toMatchObject({ code: "rate_limited" });
  });

  it("changes the password only through the authenticated Supabase Auth user", async () => {
    const updates: unknown[] = [];
    const supabase = makeSupabase({
      auth: {
        updateUser: async (args: unknown) => {
          updates.push(args);
          return { data: { user: fakeUser() }, error: null };
        },
      },
    });
    await service(supabase).changePassword({ password: "NewSecure456" });
    expect(updates).toEqual([{ password: "NewSecure456" }]);

    const rejected = makeSupabase({
      auth: { updateUser: async () => ({ error: { code: "weak_password" } }) },
    });
    await expect(
      service(rejected).changePassword({ password: "NewSecure456" }),
    ).rejects.toMatchObject({ code: "validation" });
  });

  it("refreshes a session and rejects an invalid refresh token", async () => {
    const refreshed = makeSupabase({
      auth: {
        refreshSession: async () => ({
          data: { user: fakeUser(), session: { user: fakeUser() } },
          error: null,
        }),
      },
    });
    const context = await service(refreshed).refresh();
    expect(context.session.userId).toBe(USER_ID);

    const expired = makeSupabase({
      auth: {
        refreshSession: async () => ({
          data: { user: null, session: null },
          error: { code: "refresh_token_not_found" },
        }),
      },
    });
    await expect(service(expired).refresh()).rejects.toMatchObject({
      code: "unauthenticated",
    });
  });

  it("updates only editable profile columns with expected-version concurrency", async () => {
    const calls: unknown[] = [];
    const updatedRow = {
      user_id: USER_ID,
      username: "skye",
      bio: "Updated bio",
      avatar_path: "avatars/skye.png",
      version: 2,
      created_at: "2026-12-16T00:00:00+00:00",
      updated_at: "2026-12-16T00:01:00+00:00",
    };
    const supabase = makeSupabase({
      from: () => ({
        update: (patch: unknown) => {
          calls.push(patch);
          return {
            eq: (column: string, value: unknown) => {
              calls.push({ column, value });
              return {
                eq: (column2: string, value2: unknown) => {
                  calls.push({ column2, value2 });
                  return {
                    select: () => ({
                      maybeSingle: async () => ({ data: updatedRow, error: null }),
                    }),
                  };
                },
              };
            },
          };
        },
      }),
    });

    const profile = await service(supabase).updateProfile({
      expectedVersion: 1,
      bio: "Updated bio",
      avatarPath: "avatars/skye.png",
    });
    expect(calls[0]).toEqual({
      bio: "Updated bio",
      avatar_path: "avatars/skye.png",
    });
    expect(calls).toContainEqual({ column: "user_id", value: USER_ID });
    expect(calls).toContainEqual({ column2: "version", value2: 1 });
    expect(profile.version).toBe(2);
    expect(profile.createdAt).toBe("2026-12-16T00:00:00.000Z");
  });

  it("returns conflict for a stale profile version and not_found when absent", async () => {
    const makeProfileClient = (current: unknown) =>
      makeSupabase({
        from: () => ({
          update: () => ({
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({ data: null, error: null }),
                }),
              }),
            }),
          }),
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: current, error: null }),
            }),
          }),
        }),
      });

    await expect(
      service(makeProfileClient({ version: 3 })).updateProfile({
        expectedVersion: 1,
        bio: "stale",
      }),
    ).rejects.toMatchObject({ code: "conflict" });

    await expect(
      service(makeProfileClient(null)).updateProfile({
        expectedVersion: 1,
        bio: "missing",
      }),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("returns the session profile through getProfile", async () => {
    const profile = await service(makeSupabase()).getProfile();
    expect(profile.userId).toBe(USER_ID);
    expect(profile.username).toBe("skye");
    expect(profile.email).toBe("skye@symposium.local");
  });
});