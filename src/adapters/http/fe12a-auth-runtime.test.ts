import { describe, expect, it } from "vitest";

import { ApiRuntime } from "@/adapters/http/api-runtime";
import {
  TEST_IDS,
  TEST_NOW,
  createHttpTestBackend,
} from "@/adapters/http/testing/http-test-backend";
import {
  assertApiWiringAllowed,
  assertDemoWiringAllowed,
  resolveRuntimeConfiguration,
} from "@/config/runtime";

function createRuntime(
  backend: ReturnType<typeof createHttpTestBackend>,
): ApiRuntime {
  return new ApiRuntime({
    apiBaseUrl: backend.baseUrl,
    fetchImpl: backend.fetchImpl,
    retryDelayMs: 0,
    timeoutMs: 1_000,
    now: () => TEST_NOW,
  });
}

const validLogin = { email: "avery@symposium.test", password: "Password1234" };
const adminLogin = { email: "admin@symposium.test", password: "Password1234" };

describe("FE-12A API runtime configuration and session lifecycle", () => {
  it("fails closed for invalid API/demo wiring combinations", () => {
    expect(() =>
      resolveRuntimeConfiguration({ mode: "api", deployment: "development" }),
    ).toThrow(/API_BASE_URL/);
    expect(() => assertDemoWiringAllowed({
      mode: "api",
      apiBaseUrl: "https://api.example.test/api/v1",
      deployment: "development",
    })).toThrow(/Demo\/IndexedDB/);
    expect(() => assertDemoWiringAllowed({
      mode: "demo",
      apiBaseUrl: null,
      deployment: "production",
    })).toThrow(/production/);
    expect(() => assertApiWiringAllowed({
      mode: "demo",
      apiBaseUrl: null,
      deployment: "development",
    })).toThrow(/API mode/);
    expect(() => assertApiWiringAllowed({
      mode: "api",
      apiBaseUrl: "http://api.example.test/api/v1",
      deployment: "production",
    })).toThrow(/HTTPS/);
    expect(() =>
      assertApiWiringAllowed({
        mode: "api",
        apiBaseUrl: "https://api.example.test/api/v1",
        deployment: "production",
      }),
    ).not.toThrow();
    expect(() =>
      assertApiWiringAllowed({
        mode: "api",
        apiBaseUrl: "/api/v1",
        deployment: "production",
      }),
    ).not.toThrow();
  });

  it("restores anonymous state, signs in with server-probed roles, and never exposes tokens", async () => {
    const backend = createHttpTestBackend();
    const runtime = createRuntime(backend);

    expect(runtime.auth.getState()).toEqual({ status: "loading", account: null });
    await runtime.initialize();
    expect(runtime.auth.getState()).toEqual({ status: "anonymous", account: null });
    expect(await runtime.auth.listDemoAccounts()).toEqual([]);

    const regular = await runtime.signIn(validLogin);
    expect(runtime.auth.getState().status).toBe("authenticated");
    expect(regular.account).toMatchObject({
      userId: TEST_IDS.regularUser,
      workspaceId: TEST_IDS.regularWorkspace,
      email: "avery@symposium.test",
      username: "avery",
      displayName: "avery",
      platformRole: "user",
      status: "active",
    });
    expect(regular.profile.displayName).toBe("avery");
    // Admin probe returned 403 for the regular user.
    expect(
      backend.requests.some(
        (request) =>
          request.path === "/admin/settings" && request.method === "GET",
      ),
    ).toBe(true);

    await runtime.signOut();
    expect(runtime.auth.getState()).toEqual({ status: "anonymous", account: null });

    const admin = await runtime.signIn(adminLogin);
    expect(admin.account.platformRole).toBe("admin");
    for (const response of backend.responses) {
      expect(response.bodyText).not.toMatch(/access_token|refresh_token|password/i);
    }
  });

  it("handles verification-required registration, verification, recovery and password update", async () => {
    const backend = createHttpTestBackend();
    const runtime = createRuntime(backend);

    const outcome = await runtime.register({
      email: "new@symposium.test",
      password: "Password1234",
      username: "newuser",
      workspaceName: "New workspace",
    });
    expect(outcome).toEqual({ status: "verification_required" });
    expect(backend.registeredEmails).toContain("new@symposium.test");
    expect(runtime.auth.getState().status).toBe("loading");

    const reset = await runtime.auth.requestPasswordReset({
      email: "avery@symposium.test",
    });
    expect(reset).toMatchObject({
      simulated: false,
      delivered: false,
      accepted: true,
    });
    expect(backend.passwordResetEmails).toContain("avery@symposium.test");

    const verified = await runtime.auth.verifyEmail?.({
      email: "avery@symposium.test",
      token: "123456",
    });
    expect(verified?.account.userId).toBe(TEST_IDS.regularUser);
    expect(runtime.auth.getState().status).toBe("authenticated");

    await runtime.auth.updatePassword?.({ password: "NewPassword1234" });
    await runtime.signOut();
    await expect(runtime.signIn(validLogin)).rejects.toMatchObject({
      code: "unauthenticated",
    });
    await expect(
      runtime.signIn({
        email: "avery@symposium.test",
        password: "NewPassword1234",
      }),
    ).resolves.toMatchObject({
      account: { userId: TEST_IDS.regularUser },
    });
  });

  it("restores sessions, refreshes expired access tokens, and transitions to expired on revocation", async () => {
    const backend = createHttpTestBackend();
    backend.activeUserId = TEST_IDS.regularUser;
    const restored = createRuntime(backend);
    await restored.initialize();
    expect(restored.auth.getState().status).toBe("authenticated");

    backend.expireAccessToken();
    const refreshed = await restored.refreshAuthorization();
    expect(refreshed.status).toBe("authenticated");
    expect(backend.requests.some((request) => request.path === "/auth/refresh")).toBe(
      true,
    );

    const runtime = createRuntime(backend);
    await runtime.signIn(validLogin);
    const account = runtime.createAccountService();
    await expect(account.getProfile()).resolves.toMatchObject({ username: "avery" });

    backend.revokeSession();
    await expect(account.getProfile()).rejects.toMatchObject({
      code: "unauthenticated",
    });
    const expired = runtime.auth.getState();
    expect(expired.status).toBe("expired");
    expect(expired.account?.userId).toBe(TEST_IDS.regularUser);
  });

  it("rejects stale bound services after actor switches and denies guest service calls", async () => {
    const backend = createHttpTestBackend();
    const runtime = createRuntime(backend);
    await runtime.initialize();

    const guestAccount = runtime.createAccountService();
    await expect(guestAccount.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });

    await runtime.signIn(validLogin);
    const regularAccount = runtime.createAccountService();
    await expect(regularAccount.getProfile()).resolves.toMatchObject({
      username: "avery",
    });

    await runtime.signIn(adminLogin);
    await expect(regularAccount.getProfile()).rejects.toMatchObject({
      code: "forbidden",
    });
    const adminAccount = runtime.createAccountService();
    await expect(adminAccount.getProfile()).resolves.toMatchObject({
      userId: TEST_IDS.adminUser,
      username: "admin",
    });
    expect(adminAccount.scope?.workspaceId).toBe(TEST_IDS.adminWorkspace);
  });
});
