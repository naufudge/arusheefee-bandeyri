"use client";

import React, { useEffect, useState } from "react";
import { Loader2, Search as SearchIcon, X } from "lucide-react";
import { Highlight } from "@/components/search/result-row";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { useMutation } from "@tanstack/react-query";
import {
  PERMISSION_GROUPS,
  type Permission,
} from "@/lib/permissions";

const wordsOf = (text: string) => text.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

const ALL_KEYS = PERMISSION_GROUPS.flatMap((g) => g.permissions.map((p) => p.key));

// What a search looks through: the module, the name, what it allows and its key.
const SEARCH_WORDS = new Map(
  PERMISSION_GROUPS.flatMap((g) =>
    g.permissions.map((p) => [p.key, wordsOf(`${g.label} ${p.label} ${p.description} ${p.key}`)] as const),
  ),
);

/**
 * Permissions matching every word typed. Words match from their start, so
 * "PO" finds purchase orders but not "export" or "report".
 */
const searchGroups = (words: string[]) =>
  PERMISSION_GROUPS.map((g) => ({
    ...g,
    permissions: g.permissions.filter((p) => words.every((w) => SEARCH_WORDS.get(p.key)!.some((x) => x.startsWith(w)))),
  })).filter((g) => g.permissions.length > 0);

interface RoleDialogProps {
  trigger: React.ReactNode;
  /**
   * Pass an existing role to edit it. Omit (or pass null) to create a new
   * role.
   */
  role?: {
    id: string;
    name: string;
    description: string | null;
    permissions: string[];
    isSystem: boolean;
  } | null;
  onSaved?: () => void;
}

const RoleDialog: React.FC<RoleDialogProps> = ({
  trigger,
  role,
  onSaved,
}) => {
  const trpc = useTRPC();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);

  const isEdit = Boolean(role);

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");

  // Reset form whenever the dialog opens (or the underlying role changes).
  // Synchronous setState here is intentional — we sync local form state to
  // incoming props on the open event; not a re-render cascade.
  useEffect(() => {
    if (open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setName(role?.name ?? "");
      setDescription(role?.description ?? "");
      setSelected(new Set(role?.permissions ?? []));
      setQuery("");
    }
  }, [open, role]);

  const createMutation = useMutation(
    trpc.role.create.mutationOptions({
      onSuccess: () => {
        toast({ title: "Role created", description: `Created "${name}".` });
        onSaved?.();
        setOpen(false);
      },
      onError: (err) =>
        toast({
          title: "Could not create role",
          description: err.message,
        }),
    }),
  );

  const updateMutation = useMutation(
    trpc.role.update.mutationOptions({
      onSuccess: () => {
        toast({ title: "Role updated", description: `Saved "${name}".` });
        onSaved?.();
        setOpen(false);
      },
      onError: (err) =>
        toast({
          title: "Could not save role",
          description: err.message,
        }),
    }),
  );

  const isSubmitting =
    createMutation.isPending || updateMutation.isPending;

  const togglePermission = (key: Permission) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const words = wordsOf(query);
  const searching = words.length > 0;
  const groups = searching ? searchGroups(words) : PERMISSION_GROUPS;
  const shownKeys = groups.flatMap((g) => g.permissions.map((p) => p.key));

  // Both act on what's listed, so a search never changes permissions it hides.
  const setShown = (on: boolean) =>
    setSelected((prev) => {
      const next = new Set(searching ? prev : []);
      for (const key of shownKeys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });

  const handleSubmit = () => {
    if (!name.trim()) {
      toast({
        title: "Name required",
        description: "Please give the role a name.",
      });
      return;
    }
    const permissions = Array.from(selected) as Permission[];
    if (isEdit && role) {
      updateMutation.mutate({
        id: role.id,
        name: name.trim(),
        description: description.trim() || null,
        permissions,
      });
    } else {
      createMutation.mutate({
        name: name.trim(),
        description: description.trim() || null,
        permissions,
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !isSubmitting && setOpen(o)}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent
        className="max-w-2xl gap-0 p-0 sm:rounded-md"
        // Escape clears a search first, so it can't throw away ticked changes.
        onEscapeKeyDown={(e) => {
          if (!query) return;
          e.preventDefault();
          setQuery("");
        }}
      >
        {/* Header */}
        <div className="border-b px-6 py-5">
          <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            {isEdit ? "Edit role" : "New role"}
          </div>
          <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
            {isEdit ? `Edit "${role?.name}"` : "Create a role"}
          </DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            Bundle permissions into a role. Assign the role to staff from
            the Staff settings page.
          </DialogDescription>
        </div>

        {/* Body */}
        <div className="h-[60vh] overflow-auto px-6 py-6">
          <div className="grid gap-5">
            <div className="grid gap-1.5">
              <label className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Name
              </label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Accounts Officer"
                className="h-9 text-sm"
                autoFocus
                maxLength={60}
              />
            </div>

            <div className="grid gap-1.5">
              <label className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Description{" "}
                <span className="font-normal normal-case tracking-normal text-muted-foreground/70">
                  (optional)
                </span>
              </label>
              <Input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What this role is for"
                className="h-9 text-sm"
                maxLength={280}
              />
            </div>

            {/* As tall as the scroll area, so a short result list doesn't
                move the search box while typing. */}
            <div className="min-h-[calc(60vh-1.5rem)]">
              <div className="sticky -top-6 z-10 -mx-6 bg-background px-6 pb-3 pt-2">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    Permissions{" "}
                    <span className="ml-1 font-mono normal-case tracking-normal">
                      ({selected.size}/{ALL_KEYS.length})
                    </span>
                  </div>
                  {shownKeys.length > 1 && (
                    <div className="flex items-center gap-3 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setShown(true)}
                        className="font-medium text-muted-foreground transition hover:text-foreground"
                      >
                        {searching ? `Select these ${shownKeys.length}` : "Select all"}
                      </button>
                      <span className="text-muted-foreground/40">·</span>
                      <button
                        type="button"
                        onClick={() => setShown(false)}
                        className="font-medium text-muted-foreground transition hover:text-foreground"
                      >
                        {searching ? "Clear these" : "Clear"}
                      </button>
                    </div>
                  )}
                </div>
                <div className="relative mt-2">
                  <SearchIcon className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search permissions, e.g. delete voucher"
                    aria-label="Search permissions"
                    autoComplete="off"
                    className="h-9 px-9 text-sm"
                  />
                  {query && (
                    <button
                      type="button"
                      onClick={() => setQuery("")}
                      aria-label="Clear search"
                      // Escape does the same; Tab goes straight to the results.
                      tabIndex={-1}
                      className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted-foreground transition hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  )}
                </div>
                <p className="sr-only" aria-live="polite">
                  {searching ? `${shownKeys.length} permissions found` : ""}
                </p>
              </div>

              {groups.length === 0 && (
                <p className="rounded-md border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
                  No permission matches &ldquo;{query.trim()}&rdquo;. Try a module name, or a word like edit, export or
                  lock.
                </p>
              )}

              <div className="grid gap-4">
                {groups.map((group) => (
                  <div
                    key={group.label}
                    className="rounded-md border bg-background"
                  >
                    <div className="border-b px-4 py-2 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      <Highlight text={group.label} query={words} />
                    </div>
                    <ul className="divide-y">
                      {group.permissions.map((perm) => {
                        const checked = selected.has(perm.key);
                        return (
                          <li key={perm.key}>
                            <label className="flex cursor-pointer items-start gap-3 px-4 py-3 transition hover:bg-muted/40">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => togglePermission(perm.key)}
                                className="mt-0.5 size-3.5 rounded border-input accent-foreground"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-medium leading-tight">
                                  <Highlight text={perm.label} query={words} />
                                </div>
                                <div className="mt-0.5 text-xs text-muted-foreground">
                                  <Highlight text={perm.description} query={words} />
                                </div>
                              </div>
                              <code className="font-mono text-[10px] text-muted-foreground/60">
                                {perm.key}
                              </code>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t bg-muted/30 px-6 py-4">
          <button
            type="button"
            onClick={() => setOpen(false)}
            disabled={isSubmitting}
            className="text-sm font-medium text-muted-foreground transition hover:text-foreground disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSubmit}
            disabled={isSubmitting}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isSubmitting && <Loader2 className="size-4 animate-spin" />}
            {isEdit ? "Save changes" : "Create role"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default RoleDialog;
