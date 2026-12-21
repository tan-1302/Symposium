/**
 * BE-05 attachment service: PostgreSQL metadata RPCs (`workspace_api`) plus
 * private Supabase Storage operations with the server-only secret key.
 *
 * Trust boundary (BE-05-R1): `workspace_api.finalize_attachment` and
 * `workspace_api.complete_attachment_cleanup` are executable only by
 * `service_role`. The Next server performs user-scoped preflight authorization
 * with the user JWT (`prepare_attachment_finalize` / `list_attachment_cleanup`),
 * downloads and inspects the object with the server Storage credential, and
 * then invokes the authoritative transition through the service-role client
 * with the *verified session actor* (never a client-supplied id or boolean).
 *
 * Finalization order is deliberate: preflight metadata read, then external
 * binary inspection (download + size/signature validation), then the single
 * authoritative conditional database transition. Removal during the external
 * window changes/locks the row so the transition fails and never resurrects.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { AttachmentService } from "@/application/ports/workspace-repositories";
import { attachmentMimeSchema, attachmentSignatureMatches } from "@/domain/attachments";
import { isoDateSchema, SymposiumError, uuidSchema } from "@/domain/contracts";
import {
  ATTACHMENT_BUCKET,
  attachmentCleanupItemSchema,
  attachmentParentSchema,
  attachmentServerSchema,
  type AttachmentCleanupItem,
  type AttachmentContentTicket,
  type AttachmentParent,
  type AttachmentServerDTO,
  type AttachmentUploadIntentRequest,
  type AttachmentUploadTicket,
} from "@/domain/workspace-attachments";
import { assertServerOnly, getServerConfiguration } from "@/server/config";

import type { WorkspaceRepositoryOptions } from "./notes-repository";
import { abortIfNeeded, callWorkspaceRpc } from "./rpc";

const intentResultSchema = z
  .object({
    attachment: attachmentServerSchema,
    storagePath: z.string().min(1).max(500),
    expiresAt: isoDateSchema,
  })
  .strict();

const finalizePreflightSchema = z
  .object({
    attachment: attachmentServerSchema,
    parent: attachmentParentSchema,
    storagePath: z.string().min(1).max(500),
    declaredMime: attachmentMimeSchema,
    declaredBytes: z.number().int().positive(),
    expiresAt: isoDateSchema,
    expired: z.boolean(),
  })
  .strict();

const contentResultSchema = z
  .object({
    attachment: attachmentServerSchema,
    bucket: z.literal(ATTACHMENT_BUCKET),
    storagePath: z.string().min(1).max(500),
    mime: attachmentMimeSchema,
    bytes: z.number().int().nonnegative(),
  })
  .strict();

const removeResultSchema = z
  .object({ id: uuidSchema, state: z.literal("deleting"), deleted: z.literal(true) })
  .strict();

const cleanupListSchema = z.object({ items: z.array(attachmentCleanupItemSchema) }).strict();
const cleanupCompleteSchema = z
  .object({ id: uuidSchema, state: z.enum(["pending", "complete"]), attempts: z.number().int() })
  .strict();

const SIGNED_DOWNLOAD_TTL_SECONDS = 60;

function createServiceClient(): SupabaseClient {
  assertServerOnly("createServiceClient");
  const configuration = getServerConfiguration();
  const url = configuration.database?.supabaseUrl ?? configuration.auth?.supabaseUrl ?? null;
  const key = configuration.database?.serviceRoleKey ?? null;
  if (!url || !key) {
    throw new SymposiumError("transient", "Attachment storage is not configured for this deployment.");
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

export class PostgresAttachmentService implements AttachmentService {
  constructor(private readonly options: WorkspaceRepositoryOptions) {}

  private bucket() {
    return createServiceClient().storage.from(ATTACHMENT_BUCKET);
  }

  async list(parent: AttachmentParent, signal?: AbortSignal): Promise<AttachmentServerDTO[]> {
    abortIfNeeded(signal);
    return callWorkspaceRpc(
      this.options.supabase,
      "list_attachments",
      { p_parent: parent },
      attachmentServerSchema.array(),
      "attachments",
    );
  }

  async createUploadTicket(input: AttachmentUploadIntentRequest): Promise<AttachmentUploadTicket> {
    const intent = await callWorkspaceRpc(
      this.options.supabase,
      "create_attachment_intent",
      {
        p_workspace_id: this.options.workspaceId,
        p_parent: input.parent,
        p_input: { filename: input.filename, mime: input.mime, bytes: input.bytes },
      },
      intentResultSchema,
      "attachment intent",
    );
    const { data, error } = await this.bucket().createSignedUploadUrl(intent.storagePath);
    if (error || !data) {
      throw new SymposiumError("transient", "Could not authorize the attachment upload.");
    }
    return {
      attachment: intent.attachment,
      bucket: ATTACHMENT_BUCKET,
      path: intent.storagePath,
      token: data.token,
      signedUrl: data.signedUrl,
      expiresAt: intent.expiresAt,
    };
  }

  async finalize(id: string): Promise<AttachmentServerDTO> {
    const preflight = await callWorkspaceRpc(
      this.options.supabase,
      "prepare_attachment_finalize",
      { p_attachment_id: id },
      finalizePreflightSchema,
      "attachment",
    );
    if (preflight.attachment.state === "ready") return preflight.attachment;
    if (preflight.attachment.state === "failed") {
      throw new SymposiumError("validation", "This attachment upload already failed. Remove it and try again.");
    }
    if (preflight.expired) {
      throw new SymposiumError("conflict", "The attachment upload intent has expired. Start a new upload.");
    }
    // External binary inspection happens BEFORE the authoritative DB transition.
    const { data, error } = await this.bucket().download(preflight.storagePath);
    if (error || !data) {
      throw new SymposiumError("validation", "The uploaded file was not found in storage.");
    }
    const bytes = new Uint8Array(await data.arrayBuffer());
    const mimeOk = attachmentSignatureMatches(preflight.declaredMime, bytes);
    // The authoritative transition is service-role only: the verification
    // result is measured here and the actor id comes from the verified session
    // context, never from the browser request.
    return callWorkspaceRpc(
      createServiceClient(),
      "finalize_attachment",
      {
        p_attachment_id: id,
        p_actor_id: this.options.userId,
        p_actual_bytes: bytes.byteLength,
        p_mime_ok: mimeOk,
        p_checksum: null,
      },
      attachmentServerSchema,
      "attachment",
    );
  }

  async fail(id: string): Promise<AttachmentServerDTO> {
    return callWorkspaceRpc(
      this.options.supabase,
      "fail_attachment",
      { p_attachment_id: id },
      attachmentServerSchema,
      "attachment",
    );
  }

  async content(id: string): Promise<AttachmentContentTicket> {
    const result = await callWorkspaceRpc(
      this.options.supabase,
      "get_attachment_content",
      { p_attachment_id: id },
      contentResultSchema,
      "attachment content",
    );
    const { data, error } = await this.bucket().createSignedUrl(
      result.storagePath,
      SIGNED_DOWNLOAD_TTL_SECONDS,
    );
    if (error || !data) {
      throw new SymposiumError("transient", "Could not authorize the attachment download.");
    }
    return {
      attachment: result.attachment,
      bucket: ATTACHMENT_BUCKET,
      url: data.signedUrl,
      expiresInSeconds: SIGNED_DOWNLOAD_TTL_SECONDS,
    };
  }

  async remove(id: string): Promise<void> {
    await callWorkspaceRpc(
      this.options.supabase,
      "remove_attachment",
      { p_attachment_id: id },
      removeResultSchema,
      "attachment removal",
    );
  }

  async listCleanup(limit = 20): Promise<AttachmentCleanupItem[]> {
    const result = await callWorkspaceRpc(
      this.options.supabase,
      "list_attachment_cleanup",
      { p_workspace_id: this.options.workspaceId, p_limit: limit },
      cleanupListSchema,
      "attachment cleanup",
    );
    return result.items;
  }

  async cleanup(limit = 20): Promise<{ processed: number; completed: number; failed: number }> {
    const items = await this.listCleanup(limit);
    let completed = 0;
    let failed = 0;
    const service = createServiceClient();
    const bucket = service.storage.from(ATTACHMENT_BUCKET);
    for (const item of items) {
      try {
        const { error } = await bucket.remove([item.storagePath]);
        if (error) throw error;
        // Completion is reported only after the Storage deletion call above
        // succeeded, through the service-role-only cleanup RPC.
        await callWorkspaceRpc(
          service,
          "complete_attachment_cleanup",
          {
            p_cleanup_id: item.id,
            p_actor_id: this.options.userId,
            p_succeeded: true,
            p_error: null,
          },
          cleanupCompleteSchema,
          "attachment cleanup",
        );
        completed += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : "cleanup failed";
        await callWorkspaceRpc(
          service,
          "complete_attachment_cleanup",
          {
            p_cleanup_id: item.id,
            p_actor_id: this.options.userId,
            p_succeeded: false,
            p_error: message.slice(0, 200),
          },
          cleanupCompleteSchema,
          "attachment cleanup",
        );
        failed += 1;
      }
    }
    return { processed: items.length, completed, failed };
  }
}

