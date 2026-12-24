"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useApplicationRuntime } from "@/application/runtime/application-provider";
import {
  humanizeToken,
  type EntityRef,
  type UUID,
} from "@/domain/contracts";
import type { Collection } from "@/domain/collections";
import { EntityPicker } from "@/features/workspace/components/entity-picker";
import {
  useCollection,
  useCollectionsList,
  useInvalidateCollections,
} from "@/features/notes/queries/notes-queries";
import {
  isConflictError,
  noteErrorMessage,
} from "@/features/notes/notes-model";

function collectionHref(ref: EntityRef): string {
  return ref.type === "observation"
    ? `/observations/${ref.id}`
    : `/connections/${ref.id}`;
}

function CollectionEditor({
  collection,
  onArchived,
}: {
  collection: Collection;
  onArchived: () => void;
}) {
  const runtime = useApplicationRuntime();
  const invalidate = useInvalidateCollections();
  const [name, setName] = React.useState(collection.name);
  const [description, setDescription] = React.useState(collection.description);
  const [members, setMembers] = React.useState<EntityRef[]>(() =>
    collection.members.map((member) => member.entityRef),
  );
  const [loadedVersion, setLoadedVersion] = React.useState(collection.version);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<
    "save" | "members" | "archive" | "restore" | null
  >(null);
  const [confirmingArchive, setConfirmingArchive] = React.useState(false);

  if (loadedVersion !== collection.version) {
    setLoadedVersion(collection.version);
    setName(collection.name);
    setDescription(collection.description);
    setMembers(collection.members.map((member) => member.entityRef));
  }

  async function saveDetails() {
    setPending("save");
    setError(null);
    setMessage(null);
    try {
      await runtime.workspace.updateCollection(collection.id, {
        expectedVersion: loadedVersion,
        name,
        description,
      });
      await invalidate();
      setMessage("Collection details saved.");
    } catch (cause) {
      setError(
        isConflictError(cause)
          ? "This collection changed elsewhere. Reload the latest version before saving."
          : noteErrorMessage(cause),
      );
    } finally {
      setPending(null);
    }
  }

  async function saveMembers() {
    setPending("members");
    setError(null);
    setMessage(null);
    try {
      await runtime.workspace.setCollectionMembers(collection.id, {
        expectedVersion: loadedVersion,
        members,
      });
      await invalidate();
      setMessage("Collection membership saved.");
    } catch (cause) {
      setError(
        isConflictError(cause)
          ? "This collection changed elsewhere. Reload the latest version before saving members."
          : noteErrorMessage(cause),
      );
    } finally {
      setPending(null);
    }
  }

  async function archiveCollection() {
    setPending("archive");
    setError(null);
    try {
      await runtime.workspace.archiveCollection(collection.id, loadedVersion);
      await invalidate();
      setConfirmingArchive(false);
      onArchived();
    } catch (cause) {
      setError(
        isConflictError(cause)
          ? "This collection changed elsewhere. Reload the latest version before archiving."
          : noteErrorMessage(cause),
      );
      setConfirmingArchive(false);
    } finally {
      setPending(null);
    }
  }

  async function restoreCollection() {
    setPending("restore");
    setError(null);
    setMessage(null);
    try {
      await runtime.workspace.updateCollection(collection.id, {
        expectedVersion: loadedVersion,
        status: "active",
      });
      await invalidate();
      setMessage("Collection restored.");
    } catch (cause) {
      setError(
        isConflictError(cause)
          ? "This collection changed elsewhere. Reload the latest version before restoring."
          : noteErrorMessage(cause),
      );
    } finally {
      setPending(null);
    }
  }

  const archived = collection.status === "archived";

  return (
    <div className="flex flex-col gap-5" data-testid="collection-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h3 className="font-serif text-title-md font-semibold text-foreground">
            {collection.name}
          </h3>
          <Badge tone={archived ? "neutral" : "outline"}>
            {archived ? "Archived" : "Active"}
          </Badge>
        </div>
        <span className="text-caption text-subtle-foreground">
          Version {collection.version} · {collection.members.length} members
        </span>
      </div>

      <div className="grid gap-3">
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">
            Collection name
          </span>
          <Input
            value={name}
            disabled={archived || pending !== null}
            maxLength={120}
            aria-label="Collection name"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="label-mono text-subtle-foreground">
            Description
          </span>
          <Textarea
            value={description}
            disabled={archived || pending !== null}
            maxLength={2000}
            aria-label="Collection description"
            onChange={(event) => setDescription(event.target.value)}
          />
        </label>
        {!archived ? (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              size="sm"
              onClick={() => void saveDetails()}
              disabled={pending !== null || !name.trim()}
            >
              {pending === "save" ? "Saving..." : "Save details"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setConfirmingArchive(true)}
              disabled={pending !== null}
            >
              Archive collection
            </Button>
          </div>
        ) : (
          <div>
            <Button
              type="button"
              size="sm"
              onClick={() => void restoreCollection()}
              disabled={pending !== null}
            >
              {pending === "restore" ? "Restoring..." : "Restore collection"}
            </Button>
          </div>
        )}
      </div>

      {message ? (
        <p role="status" className="text-caption text-foreground">
          {message}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-caption text-foreground">
          {error}
        </p>
      ) : null}

      <div className="border-t border-hairline pt-4">
        <EntityPicker
          idPrefix="collection"
          selected={members}
          onChange={setMembers}
          disabled={archived || pending !== null}
        />
        {!archived ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={() => void saveMembers()}
            disabled={pending !== null}
          >
            {pending === "members" ? "Saving order..." : "Save members"}
          </Button>
        ) : null}
      </div>

      <div>
        <h4 className="label-mono text-subtle-foreground">Ordered members</h4>
        {collection.members.length === 0 ? (
          <p className="mt-2 text-caption text-subtle-foreground">
            No members in this collection yet.
          </p>
        ) : (
          <ol className="mt-2 flex flex-col gap-2">
            {collection.members.map((member, index) => (
              <li
                key={`${member.entityRef.type}:${member.entityRef.id}`}
                className="flex items-center justify-between gap-3 rounded-xl border border-hairline bg-surface px-3 py-2"
              >
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="label-mono text-subtle-foreground">
                      {index + 1}
                    </span>
                    <Link
                      href={collectionHref(member.entityRef)}
                      className="truncate text-ui-sm text-foreground underline-offset-4 hover:underline focus-ring"
                    >
                      {member.title ?? "Untitled"}
                    </Link>
                    <Badge tone="outline">{humanizeToken(member.kind)}</Badge>
                    {member.archived ? (
                      <Badge tone="neutral">Archived</Badge>
                    ) : null}
                  </span>
                  {member.safeSummary ? (
                    <span className="line-clamp-1 block text-caption text-subtle-foreground">
                      {member.safeSummary}
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>

      <Dialog open={confirmingArchive} onOpenChange={setConfirmingArchive}>
        <DialogContent>
          <DialogTitle>Archive this collection?</DialogTitle>
          <DialogDescription>
            {collection.name} has {collection.members.length} linked{" "}
            {collection.members.length === 1 ? "entity" : "entities"}. Archiving
            hides the collection from active lists; member links and entity data
            are preserved and can be restored.
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setConfirmingArchive(false)}
              disabled={pending === "archive"}
            >
              Cancel
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void archiveCollection()}
              disabled={pending === "archive"}
            >
              {pending === "archive" ? "Archiving..." : "Archive collection"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function CollectionDetail({
  collectionId,
  onArchived,
}: {
  collectionId: UUID;
  onArchived: () => void;
}) {
  const detail = useCollection(collectionId);
  if (detail.isPending) {
    return (
      <p className="text-caption text-subtle-foreground" role="status">
        Loading collection...
      </p>
    );
  }
  if (detail.isError || !detail.data) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="alert">
        <p className="text-caption text-foreground">
          Collection could not be loaded.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void detail.refetch()}
        >
          Retry
        </Button>
      </div>
    );
  }
  return (
    <CollectionEditor
      key={detail.data.id}
      collection={detail.data}
      onArchived={onArchived}
    />
  );
}

export function CollectionsPanel() {
  const runtime = useApplicationRuntime();
  const list = useCollectionsList("all");
  const invalidate = useInvalidateCollections();
  const [selectedId, setSelectedId] = React.useState<UUID | null>(null);
  const [creating, setCreating] = React.useState(false);
  const [name, setName] = React.useState("");
  const [description, setDescription] = React.useState("");
  const [pending, setPending] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const idempotencyRef = React.useRef<string | null>(null);

  React.useEffect(() => {
    idempotencyRef.current = null;
  }, [name, description]);

  async function createCollection(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const key =
        idempotencyRef.current ??
        (idempotencyRef.current = crypto.randomUUID());
      const created = await runtime.workspace.createCollection(
        { name, description },
        { idempotencyKey: key },
      );
      idempotencyRef.current = null;
      setName("");
      setDescription("");
      setCreating(false);
      await invalidate();
      setSelectedId(created.id);
    } catch (cause) {
      setError(noteErrorMessage(cause));
    } finally {
      setPending(false);
    }
  }

  const active = list.items.filter((item) => item.status === "active");
  const archived = list.items.filter((item) => item.status === "archived");

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-serif text-title-md font-semibold text-foreground">
            Collections
          </h2>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreating((value) => !value)}
          >
            {creating ? "Close" : "New collection"}
          </Button>
        </div>
        {creating ? (
          <form
            onSubmit={(event) => void createCollection(event)}
            className="surface-card flex flex-col gap-3 rounded-2xl p-4"
          >
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">Name</span>
              <Input
                value={name}
                required
                maxLength={120}
                aria-label="New collection name"
                onChange={(event) => setName(event.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="label-mono text-subtle-foreground">
                Description
              </span>
              <Textarea
                value={description}
                maxLength={2000}
                aria-label="New collection description"
                onChange={(event) => setDescription(event.target.value)}
              />
            </label>
            {error ? (
              <p role="alert" className="text-caption text-foreground">
                {error}
              </p>
            ) : null}
            <Button type="submit" size="sm" disabled={pending || !name.trim()}>
              {pending ? "Creating..." : "Create collection"}
            </Button>
          </form>
        ) : null}

        {list.isPending && list.items.length === 0 ? (
          <p className="text-caption text-subtle-foreground" role="status">
            Loading collections...
          </p>
        ) : list.isError && list.items.length === 0 ? (
          <div role="alert" className="flex items-center gap-2">
            <p className="text-caption text-foreground">
              Collections could not be loaded.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void list.refetch()}
            >
              Retry
            </Button>
          </div>
        ) : (
          <>
            <CollectionGroup
              title="Active"
              items={active}
              selectedId={selectedId}
              onSelect={setSelectedId}
              empty="No active collections yet."
            />
            {archived.length > 0 ? (
              <CollectionGroup
                title="Archived"
                items={archived}
                selectedId={selectedId}
                onSelect={setSelectedId}
                empty=""
              />
            ) : null}
            {list.isFetchNextPageError ? (
              <div
                role="alert"
                data-testid="collections-continuation-error"
                className="flex flex-wrap items-center gap-2"
              >
                <p className="text-caption text-foreground">
                  {list.isConflict
                    ? "Collections changed while more records were loading. Reload to continue from a consistent view."
                    : "More collections could not be loaded."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (list.isConflict) list.reload();
                    else list.fetchNextPage();
                  }}
                >
                  {list.isConflict ? "Reload collections" : "Retry"}
                </Button>
              </div>
            ) : list.hasNextPage ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={list.isFetchingNextPage}
                  onClick={() => list.fetchNextPage()}
                >
                  Load more collections
                </Button>
                <span className="text-caption text-subtle-foreground">
                  {list.isFetchingNextPage
                    ? "Loading more collections..."
                    : `Showing ${list.items.length} of ${list.total}`}
                </span>
              </div>
            ) : list.total > 0 ? (
              <p
                className="text-caption text-subtle-foreground"
                data-testid="collections-end"
              >
                All {list.total}{" "}
                {list.total === 1 ? "collection" : "collections"} loaded.
              </p>
            ) : null}
          </>
        )}
      </div>
      <div className="surface-card rounded-2xl p-5">
        {selectedId ? (
          <CollectionDetail
            key={selectedId}
            collectionId={selectedId}
            onArchived={() => setSelectedId(null)}
          />
        ) : (
          <p className="text-caption text-subtle-foreground">
            Select a collection to edit its details and ordered members.
          </p>
        )}
      </div>
    </div>
  );
}

function CollectionGroup({
  title,
  items,
  selectedId,
  onSelect,
  empty,
}: {
  title: string;
  items: readonly {
    readonly id: UUID;
    readonly name: string;
    readonly description: string;
    readonly version: number;
    readonly memberCount: number;
    readonly updatedAt: string;
  }[];
  selectedId: UUID | null;
  onSelect: (id: UUID) => void;
  empty: string;
}) {
  return (
    <div>
      <h3 className="label-mono text-subtle-foreground">{title}</h3>
      {items.length === 0 ? (
        empty ? (
          <p className="mt-2 text-caption text-subtle-foreground">{empty}</p>
        ) : null
      ) : (
        <ul className="mt-2 flex flex-col gap-2">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => onSelect(item.id)}
                aria-pressed={selectedId === item.id}
                className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors focus-ring ${
                  selectedId === item.id
                    ? "border-hairline-strong bg-surface-active"
                    : "border-hairline bg-surface hover:bg-surface-hover"
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-ui-sm text-foreground">
                    {item.name}
                  </span>
                  <span className="text-caption text-subtle-foreground">
                    {item.memberCount}
                  </span>
                </span>
                {item.description ? (
                  <span className="line-clamp-1 block text-caption text-subtle-foreground">
                    {item.description}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
