/**
 * Idempotent account provisioning and safe session-context mapping.
 *
 * The authenticated server client calls the BE-01/BE-02 `api` RPCs with the
 * user's own JWT; the database derives the actor from auth.uid() and commits
 * profile + private workspace + owner membership in one transaction. This
 * module only decides safe fallback names and maps the allowlisted response.
 */
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { z } from "zod";

import {
  parseContract,
  SymposiumError,
  uuidSchema,
  versionSchema,
  isoDateSchema,
} from "@/domain/contracts";
import {
  appSessionSchema,
  emailSchema,
  profileSchema,
  sessionContextSchema,
  usernameSchema,
  workspaceRoleSchema,
  type SessionContext,
} from "@/domain/identity";
import { toSymposiumError, type DatabaseErrorLike } from "@/server/database/errors";

const rawSessionContextSchema = z
  .object({
    userId: uuidSchema,
    username: usernameSchema,
    bio: z.string().max(2_000),
    avatarPath: z.string().min(1).max(512).nullable(),
    profileVersion: versionSchema,
    profileCreatedAt: isoDateSchema,
    profileUpdatedAt: isoDateSchema,
    workspaceId: uuidSchema,
    workspaceName: z.string().min(1).max(120),
    role: workspaceRoleSchema,
  })
  .strict();

export function deriveFallbackUsername(userId: string): string {
  const compact = userId.replace(/[^0-9a-f]/gi, "").toLowerCase();
  return `user_${compact.slice(0, 12)}`;
}

export function deriveProvisioningNames(user: User): {
  readonly username: string;
  readonly workspaceName: string;
} {
  const metadata = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawUsername =
    typeof metadata.username === "string"
      ? metadata.username.trim().toLowerCase()
      : "";
  const username = usernameSchema.safeParse(rawUsername).success
    ? rawUsername
    : deriveFallbackUsername(user.id);

  const rawWorkspaceName =
    typeof metadata.workspace_name === "string"
      ? metadata.workspace_name.trim()
      : "";
  const workspaceName =
    rawWorkspaceName.length > 0 && rawWorkspaceName.length <= 120
      ? rawWorkspaceName
      : `${username}'s private workspace`.slice(0, 120);

  return { username, workspaceName };
}

export function mapSessionContext(user: User, raw: unknown): SessionContext {
  const context = parseContract(rawSessionContextSchema, raw, "session context");
  const email = parseContract(emailSchema, user.email ?? "", "email");

  const profile = parseContract(
    profileSchema,
    {
      userId: context.userId,
      email,
      username: context.username,
      bio: context.bio,
      avatarPath: context.avatarPath,
      version: context.profileVersion,
      createdAt: context.profileCreatedAt,
      updatedAt: context.profileUpdatedAt,
    },
    "profile",
  );

  const session = parseContract(
    appSessionSchema,
    {
      userId: context.userId,
      workspaceId: context.workspaceId,
      role: context.role,
      displayName: context.username,
      workspaceName: context.workspaceName,
    },
    "session",
  );

  return parseContract(
    sessionContextSchema,
    { session, profile },
    "session context",
  );
}

function rpcError(error: DatabaseErrorLike): SymposiumError {
  return toSymposiumError(error);
}

export async function fetchSessionContext(
  supabase: SupabaseClient,
  user: User,
): Promise<SessionContext | null> {
  const { data, error } = await supabase
    .schema("auth_api")
    .rpc("get_session_context");

  if (error) throw rpcError(error);
  if (data === null || data === undefined) return null;
  return mapSessionContext(user, data);
}

async function bootstrapAccount(
  supabase: SupabaseClient,
  username: string,
  workspaceName: string,
): Promise<string> {
  const { data, error } = await supabase.schema("auth_api").rpc("bootstrap_account", {
    p_username: username,
    p_workspace_name: workspaceName,
  });
  if (error) throw rpcError(error);
  return parseContract(uuidSchema, data, "workspace id");
}

/**
 * Read the session context, repairing an unprovisioned verified account through
 * the idempotent bootstrap RPC. If metadata username collides with an existing
 * profile, retry once with a deterministic UUID-derived fallback username.
 */
export async function ensureAccountProvisioned(
  supabase: SupabaseClient,
  user: User,
): Promise<SessionContext> {
  const existing = await fetchSessionContext(supabase, user);
  if (existing) return existing;

  const preferred = deriveProvisioningNames(user);
  const candidates = [
    preferred.username,
    deriveFallbackUsername(user.id),
  ].filter((value, index, all) => all.indexOf(value) === index);

  let lastError: unknown = null;
  for (const username of candidates) {
    try {
      const workspaceName =
        username === preferred.username
          ? preferred.workspaceName
          : `${username}'s private workspace`;
      await bootstrapAccount(supabase, username, workspaceName.slice(0, 120));
      const context = await fetchSessionContext(supabase, user);
      if (context) return context;
      lastError = new SymposiumError(
        "internal",
        "Account provisioning did not complete.",
      );
    } catch (error) {
      lastError = error;
      const recoverable =
        error instanceof SymposiumError &&
        (error.code === "conflict" || error.code === "validation");
      if (!recoverable) throw error;
    }
  }

  if (lastError instanceof SymposiumError) throw lastError;
  throw new SymposiumError("internal", "Account provisioning did not complete.");
}