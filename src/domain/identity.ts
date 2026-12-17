/**
 * Browser-safe identity/session contracts.
 *
 * FE-03A models two simulated sessions. BE-02 adds additive authentication and
 * profile schemas for the Supabase Auth foundation; the existing `AppSession`
 * shape is unchanged so the demo runtime and FE-03B contracts keep compiling.
 */
import { z } from "zod";

import {
  isoDateSchema,
  uuidSchema,
  versionSchema,
} from "@/domain/contracts";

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

/* ---------------------------------------------------------------------------
   BE-02 additive authentication and profile contracts
   ------------------------------------------------------------------------- */

/** Matches the database `profiles_username_format` constraint. */
export const usernameSchema = z
  .string()
  .regex(
    /^[a-z0-9][a-z0-9_.-]{1,30}[a-z0-9]$/,
    "Username must be 2–32 lowercase letters, numbers, dots, underscores or hyphens, starting and ending with a letter or number.",
  );

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email("Enter a valid email address.");

/** Mirrors the local Supabase Auth policy (8+ chars, letters and digits). */
export const passwordSchema = z
  .string()
  .min(8, "Password must be at least 8 characters.")
  .max(72, "Password must be at most 72 characters.")
  .regex(/[A-Za-z]/, "Password must include a letter.")
  .regex(/[0-9]/, "Password must include a number.");

export const bioSchema = z.string().max(2_000, "Bio must be at most 2000 characters.");

export const avatarPathSchema = z
  .string()
  .min(1)
  .max(512)
  .nullable();

/**
 * Safe profile DTO. `email` comes from the verified Supabase Auth user and is
 * returned only to that same user; it is never stored in `public.profiles`.
 */
export const profileSchema = z
  .object({
    userId: uuidSchema,
    email: emailSchema,
    username: usernameSchema,
    bio: bioSchema,
    avatarPath: avatarPathSchema,
    version: versionSchema,
    createdAt: isoDateSchema,
    updatedAt: isoDateSchema,
  })
  .strict();

export type Profile = z.infer<typeof profileSchema>;

/** Response of `/api/v1/auth/session` and authenticated auth operations. */
export const sessionContextSchema = z
  .object({
    session: appSessionSchema,
    profile: profileSchema,
  })
  .strict();

export type SessionContext = z.infer<typeof sessionContextSchema>;

export const registerInputSchema = z
  .object({
    email: emailSchema,
    password: passwordSchema,
    username: usernameSchema,
    workspaceName: z.string().trim().min(1).max(120).optional(),
  })
  .strict();

export type RegisterInput = z.infer<typeof registerInputSchema>;

export const loginInputSchema = z
  .object({
    email: emailSchema,
    // Login accepts any non-empty password so legacy/seed accounts are not
    // rejected before Supabase Auth validates the credential.
    password: z.string().min(1).max(200),
  })
  .strict();

export type LoginInput = z.infer<typeof loginInputSchema>;

export const verifyEmailInputSchema = z
  .object({
    email: emailSchema,
    token: z.string().trim().min(6, "Enter the 6-digit code.").max(64),
  })
  .strict();

export type VerifyEmailInput = z.infer<typeof verifyEmailInputSchema>;

export const resendVerificationInputSchema = z
  .object({ email: emailSchema })
  .strict();

export const passwordResetInputSchema = z
  .object({ email: emailSchema })
  .strict();

export const passwordUpdateInputSchema = z
  .object({ password: passwordSchema })
  .strict();

export type PasswordUpdateInput = z.infer<typeof passwordUpdateInputSchema>;

export const updateProfileInputSchema = z
  .object({
    expectedVersion: versionSchema,
    username: usernameSchema.optional(),
    bio: bioSchema.optional(),
    avatarPath: avatarPathSchema.optional(),
  })
  .strict()
  .refine(
    (value) =>
      value.username !== undefined ||
      value.bio !== undefined ||
      value.avatarPath !== undefined,
    { message: "At least one editable profile field is required." },
  );

export type UpdateProfileInput = z.infer<typeof updateProfileInputSchema>;
