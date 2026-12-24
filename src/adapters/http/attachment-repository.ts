"use client";

import { z } from "zod";

import {
  entityRefSchema,
  parseContract,
  SymposiumError,
  uuidSchema,
  type EntityRef,
} from "@/domain/contracts";
import {
  attachmentDtoSchema,
  attachmentUploadIntentInputSchema,
  type AttachmentDTO,
  type AttachmentUploadIntentInput,
} from "@/domain/attachments";
import {
  attachmentContentTicketSchema,
  attachmentParentSchema,
  attachmentServerSchema,
  attachmentUploadIntentRequestSchema,
  attachmentUploadTicketSchema,
  type AttachmentCleanupItem,
  type AttachmentContentTicket,
  type AttachmentParent,
  type AttachmentServerDTO,
  type AttachmentUploadIntentRequest,
  type AttachmentUploadTicket,
} from "@/domain/workspace-attachments";
import type {
  AttachmentContent,
  AttachmentRepository,
} from "@/application/ports/attachment-repository";
import type { AttachmentService } from "@/application/ports/workspace-repositories";
import type { HttpClient } from "@/adapters/http/http-client";
import {
  backendCleanupResultSchema,
  backendDeleteResultSchema,
} from "@/adapters/http/contracts";
import { unsupportedOperation } from "@/adapters/http/mappers";

interface PendingKnowledgeUpload {
  readonly ticket: AttachmentUploadTicket;
  readonly entityRef: EntityRef;
}

function toAttachmentDto(server: AttachmentServerDTO, entityRef: EntityRef): AttachmentDTO {
  if (server.state === "deleting") {
    throw new SymposiumError(
      "conflict",
      "The attachment is being removed and is no longer available.",
    );
  }
  return attachmentDtoSchema.parse({
    id: server.id,
    entityRef,
    filename: server.filename,
    mime: server.mime,
    bytes: server.bytes,
    state: server.state,
    createdAt: server.createdAt,
    updatedAt: server.updatedAt,
  });
}

function assertParentMatches(
  server: AttachmentServerDTO,
  entity: EntityRef,
): void {
  if (server.parent.type !== entity.type || server.parent.id !== entity.id) {
    throw new SymposiumError(
      "forbidden",
      "The attachment does not belong to the requested entity.",
    );
  }
}

export interface HttpMediaOptions {
  readonly fetchImpl?: typeof fetch;
  readonly apiBaseUrl?: string;
}

function resolveMediaUrl(url: string, apiBaseUrl?: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (typeof window !== "undefined") {
    return new URL(url, window.location.origin).toString();
  }
  if (apiBaseUrl && /^https?:\/\//i.test(apiBaseUrl)) {
    return new URL(url, apiBaseUrl).toString();
  }
  throw new SymposiumError(
    "unsupported",
    "The storage URL is not absolute and cannot be resolved in this environment.",
  );
}

async function fetchRequiredBlob(
  fetchImpl: typeof fetch,
  url: string,
  signal?: AbortSignal,
): Promise<Blob> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "GET",
      credentials: "omit",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new SymposiumError("transient", "The request was cancelled.");
    }
    throw new SymposiumError(
      "transient",
      "The attachment content could not be downloaded. Please try again.",
      { cause: error },
    );
  }
  if (!response.ok) {
    throw new SymposiumError(
      response.status === 401 || response.status === 403
        ? "forbidden"
        : "transient",
      "The attachment content could not be downloaded.",
    );
  }
  return response.blob();
}

async function putRequiredBlob(
  fetchImpl: typeof fetch,
  url: string,
  blob: Blob,
  mime: string,
  signal?: AbortSignal,
): Promise<void> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "PUT",
      body: blob,
      headers: { "content-type": mime },
      credentials: "omit",
      signal,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new SymposiumError("transient", "The request was cancelled.");
    }
    throw new SymposiumError(
      "transient",
      "The attachment upload could not be completed. Please try again.",
      { cause: error },
    );
  }
  if (!response.ok) {
    throw new SymposiumError(
      "transient",
      "The attachment upload could not be completed. Please try again.",
    );
  }
}

/**
 * Knowledge-entity attachment adapter (FE-04 contract) backed by BE-05's
 * generic attachment endpoints. The accepted FE-04 port splits intent and
 * finalize while the backend stores a signed ticket server-issued once; the
 * adapter therefore retains the ticket in memory between those two calls and
 * nothing secret is persisted or logged.
 */
export class HttpAttachmentRepository implements AttachmentRepository {
  private readonly pending = new Map<string, PendingKnowledgeUpload>();
  private readonly fetchImpl: typeof fetch;
  private readonly apiBaseUrl?: string;

  constructor(
    private readonly client: HttpClient,
    options: HttpMediaOptions = {},
  ) {
    this.fetchImpl =
      options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.apiBaseUrl = options.apiBaseUrl;
  }

  private entityPathId(id: string): string {
    return encodeURIComponent(parseContract(uuidSchema, id, "attachment id"));
  }

  async listAttachments(
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<AttachmentDTO[]> {
    const ref = parseContract(entityRefSchema, entityRef, "entity ref");
    const attachments = await this.client.get(
      "/attachments",
      z.array(attachmentServerSchema),
      {
        query: { type: ref.type, id: ref.id },
        signal,
      },
    );
    return attachments
      .filter(
        (attachment) =>
          attachment.parent.type === ref.type &&
          attachment.parent.id === ref.id &&
          attachment.state !== "deleting",
      )
      .map((attachment) => toAttachmentDto(attachment, ref));
  }

  async createUploadIntent(
    input: AttachmentUploadIntentInput,
  ): Promise<AttachmentDTO> {
    const parsed = parseContract(
      attachmentUploadIntentInputSchema,
      input,
      "attachment upload",
    );
    const body = parseContract(
      attachmentUploadIntentRequestSchema,
      {
        parent: { type: parsed.entityRef.type, id: parsed.entityRef.id },
        filename: parsed.filename,
        mime: parsed.mime,
        bytes: parsed.bytes,
      },
      "attachment upload intent",
    );
    const ticket = await this.client.request("/attachments", {
      method: "POST",
      body,
      bodySchema: attachmentUploadIntentRequestSchema,
      responseSchema: attachmentUploadTicketSchema,
    });
    assertParentMatches(ticket.attachment, parsed.entityRef);
    this.pending.set(ticket.attachment.id, {
      ticket,
      entityRef: parsed.entityRef,
    });
    return toAttachmentDto(ticket.attachment, parsed.entityRef);
  }

  async finalizeUpload(
    id: string,
    entityRef: EntityRef,
    blob: Blob,
  ): Promise<AttachmentDTO> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    const ref = parseContract(entityRefSchema, entityRef, "entity ref");
    const pending = this.pending.get(attachmentId);
    if (!pending) {
      throw new SymposiumError(
        "conflict",
        "The pending upload ticket is no longer available. Start the upload again.",
      );
    }
    if (
      pending.entityRef.type !== ref.type ||
      pending.entityRef.id !== ref.id
    ) {
      throw new SymposiumError(
        "forbidden",
        "The attachment upload does not belong to the requested entity.",
      );
    }
    try {
      await putRequiredBlob(
        this.fetchImpl,
        resolveMediaUrl(pending.ticket.signedUrl, this.apiBaseUrl),
        blob,
        pending.ticket.attachment.mime,
      );
      const finalized = await this.client.request(
        `/attachments/${this.entityPathId(attachmentId)}/finalize`,
        {
          method: "POST",
          responseSchema: attachmentServerSchema,
        },
      );
      assertParentMatches(finalized, ref);
      return toAttachmentDto(finalized, ref);
    } finally {
      this.pending.delete(attachmentId);
    }
  }

  async failUpload(id: string, entityRef: EntityRef): Promise<void> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    const ref = parseContract(entityRefSchema, entityRef, "entity ref");
    const pending = this.pending.get(attachmentId);
    if (
      pending &&
      (pending.entityRef.type !== ref.type || pending.entityRef.id !== ref.id)
    ) {
      throw new SymposiumError(
        "forbidden",
        "The attachment upload does not belong to the requested entity.",
      );
    }
    try {
      await this.client.request(
        `/attachments/${this.entityPathId(attachmentId)}/fail`,
        {
          method: "POST",
          responseSchema: attachmentServerSchema,
        },
      );
    } finally {
      this.pending.delete(attachmentId);
    }
  }

  async readAttachment(
    id: string,
    entityRef: EntityRef,
    signal?: AbortSignal,
  ): Promise<AttachmentContent> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    const ref = parseContract(entityRefSchema, entityRef, "entity ref");
    const ticket = await this.client.get(
      `/attachments/${this.entityPathId(attachmentId)}`,
      attachmentContentTicketSchema,
      { signal },
    );
    assertParentMatches(ticket.attachment, ref);
    const blob = await fetchRequiredBlob(
      this.fetchImpl,
      resolveMediaUrl(ticket.url, this.apiBaseUrl),
      signal,
    );
    return { metadata: toAttachmentDto(ticket.attachment, ref), blob };
  }

  async removeAttachment(id: string, entityRef: EntityRef): Promise<void> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    parseContract(entityRefSchema, entityRef, "entity ref");
    const result = await this.client.request(
      `/attachments/${this.entityPathId(attachmentId)}`,
      {
        method: "DELETE",
        responseSchema: backendDeleteResultSchema,
      },
    );
    if (result.id !== attachmentId) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected attachment removal response.",
      );
    }
    this.pending.delete(attachmentId);
  }
}

/**
 * Workspace attachment service backed by BE-05 `/api/v1/attachments/*`.
 */
export class HttpAttachmentService implements AttachmentService {
  private readonly fetchImpl: typeof fetch;
  private readonly apiBaseUrl?: string;

  constructor(
    private readonly client: HttpClient,
    options: HttpMediaOptions = {},
  ) {
    this.fetchImpl =
      options.fetchImpl ?? ((...args) => globalThis.fetch(...args));
    this.apiBaseUrl = options.apiBaseUrl;
  }

  private idPath(id: string): string {
    return encodeURIComponent(parseContract(uuidSchema, id, "attachment id"));
  }

  async list(
    parent: AttachmentParent,
    signal?: AbortSignal,
  ): Promise<AttachmentServerDTO[]> {
    const parsed = parseContract(attachmentParentSchema, parent, "attachment parent");
    return this.client.get("/attachments", z.array(attachmentServerSchema), {
      query: { type: parsed.type, id: parsed.id },
      signal,
    });
  }

  async createUploadTicket(
    input: AttachmentUploadIntentRequest,
  ): Promise<AttachmentUploadTicket> {
    const parsed = parseContract(
      attachmentUploadIntentRequestSchema,
      input,
      "attachment upload intent",
    );
    return this.client.request("/attachments", {
      method: "POST",
      body: parsed,
      bodySchema: attachmentUploadIntentRequestSchema,
      responseSchema: attachmentUploadTicketSchema,
    });
  }

  async upload(ticket: AttachmentUploadTicket, blob: Blob): Promise<void> {
    const parsed = parseContract(
      attachmentUploadTicketSchema,
      ticket,
      "attachment upload ticket",
    );
    await putRequiredBlob(
      this.fetchImpl,
      resolveMediaUrl(parsed.signedUrl, this.apiBaseUrl),
      blob,
      parsed.attachment.mime,
    );
  }

  async finalize(id: string): Promise<AttachmentServerDTO> {
    return this.client.request(
      `/attachments/${this.idPath(id)}/finalize`,
      {
        method: "POST",
        responseSchema: attachmentServerSchema,
      },
    );
  }

  async fail(id: string): Promise<AttachmentServerDTO> {
    return this.client.request(`/attachments/${this.idPath(id)}/fail`, {
      method: "POST",
      responseSchema: attachmentServerSchema,
    });
  }

  async content(id: string): Promise<AttachmentContentTicket> {
    return this.client.get(
      `/attachments/${this.idPath(id)}`,
      attachmentContentTicketSchema,
    );
  }

  async remove(id: string): Promise<void> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    const result = await this.client.request(
      `/attachments/${this.idPath(attachmentId)}`,
      {
        method: "DELETE",
        responseSchema: backendDeleteResultSchema,
      },
    );
    if (result.id !== attachmentId) {
      throw new SymposiumError(
        "internal",
        "The server returned an unexpected attachment removal response.",
      );
    }
  }

  async cleanup(limit?: number): Promise<{
    processed: number;
    completed: number;
    failed: number;
  }> {
    return this.client.request("/attachments/cleanup", {
      method: "POST",
      query: { limit },
      responseSchema: backendCleanupResultSchema,
    });
  }

  async listCleanup(): Promise<AttachmentCleanupItem[]> {
    throw unsupportedOperation(
      "Attachment cleanup queue listing",
      "BE-05 exposes POST /attachments/cleanup to process cleanup but no HTTP endpoint to list cleanup queue rows.",
    );
  }

  async readBytes(id: string): Promise<Blob> {
    const attachmentId = parseContract(uuidSchema, id, "attachment id");
    const ticket = await this.content(attachmentId);
    return fetchRequiredBlob(
      this.fetchImpl,
      resolveMediaUrl(ticket.url, this.apiBaseUrl),
    );
  }
}
