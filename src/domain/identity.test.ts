import { describe, expect, it } from "vitest";

import {
  appSessionSchema,
  loginInputSchema,
  passwordSchema,
  profileSchema,
  registerInputSchema,
  sessionContextSchema,
  updateProfileInputSchema,
  usernameSchema,
} from "./identity";

const USER_ID = "11111111-1111-4111-8111-111111111111";
const WORKSPACE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("BE-02 identity contracts", () => {
  it("validates usernames with the database format", () => {
    expect(usernameSchema.safeParse("avery").success).toBe(true);
    expect(usernameSchema.safeParse("a.b-c_1").success).toBe(true);
    expect(usernameSchema.safeParse("Avery").success).toBe(false);
    expect(usernameSchema.safeParse("a").success).toBe(false);
    expect(usernameSchema.safeParse("-avery").success).toBe(false);
    expect(usernameSchema.safeParse("a".repeat(33)).success).toBe(false);
  });

  it("enforces the approved password policy", () => {
    expect(passwordSchema.safeParse("SecurePass123").success).toBe(true);
    expect(passwordSchema.safeParse("short1").success).toBe(false);
    expect(passwordSchema.safeParse("letters-only").success).toBe(false);
    expect(passwordSchema.safeParse("12345678").success).toBe(false);
    expect(passwordSchema.safeParse("a".repeat(73)).success).toBe(false);
  });

  it("normalizes email input and rejects extra registration fields", () => {
    const parsed = registerInputSchema.parse({
      email: "  Avery@Example.COM ",
      password: "SecurePass123",
      username: "avery",
    });
    expect(parsed.email).toBe("avery@example.com");
    expect(
      registerInputSchema.safeParse({
        email: "avery@example.com",
        password: "SecurePass123",
        username: "avery",
        role: "admin",
      }).success,
    ).toBe(false);
  });

  it("keeps login passwords permissive for legacy accounts", () => {
    expect(
      loginInputSchema.safeParse({
        email: "avery@symposium.local",
        password: "symposium-local-seed-only",
      }).success,
    ).toBe(true);
  });

  it("validates profile updates with optimistic concurrency and no user id field", () => {
    expect(
      updateProfileInputSchema.safeParse({
        expectedVersion: 1,
        bio: "Updated bio",
      }).success,
    ).toBe(true);
    expect(
      updateProfileInputSchema.safeParse({ expectedVersion: 1 }).success,
    ).toBe(false);
    expect(
      updateProfileInputSchema.safeParse({
        expectedVersion: 1,
        userId: USER_ID,
        bio: "hijack",
      }).success,
    ).toBe(false);
  });

  it("keeps the AppSession shape strict and unchanged", () => {
    expect(
      appSessionSchema.safeParse({
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
        role: "owner",
        displayName: "avery",
        workspaceName: "Avery workspace",
      }).success,
    ).toBe(true);
    expect(
      appSessionSchema.safeParse({
        userId: USER_ID,
        workspaceId: WORKSPACE_ID,
        role: "owner",
        displayName: "avery",
        workspaceName: "Avery workspace",
        email: "avery@symposium.local",
      }).success,
    ).toBe(false);
  });

  it("validates the additive session context DTO", () => {
    const profile = {
      userId: USER_ID,
      email: "avery@symposium.local",
      username: "avery",
      bio: "",
      avatarPath: null,
      version: 1,
      createdAt: "2026-12-16T00:00:00.000Z",
      updatedAt: "2026-12-16T00:00:00.000Z",
    };
    expect(profileSchema.safeParse(profile).success).toBe(true);
    expect(
      sessionContextSchema.safeParse({
        session: {
          userId: USER_ID,
          workspaceId: WORKSPACE_ID,
          role: "owner",
          displayName: "avery",
          workspaceName: "Avery workspace",
        },
        profile,
      }).success,
    ).toBe(true);
  });
});