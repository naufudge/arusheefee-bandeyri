"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { glAccountOptions, useGlAccounts } from "@/hooks/use-gl-accounts";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";

const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((c, i) => c === b[i]);

/**
 * The GL codes a new month's salary starts with, in order. Used in Settings
 * → General and in the Salary page's settings dialog.
 */
export function SalaryGlCodesEditor({
  inDialog,
  onSaved,
}: {
  /** Set inside a Radix Dialog, so the code pickers stay clickable. */
  inDialog?: boolean;
  onSaved?: () => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data: saved, isLoading } = useQuery(trpc.settings.salaryGlCodes.queryOptions());
  const { data: glAccounts, isLoading: glLoading } = useGlAccounts();
  const allOptions = useMemo(() => glAccountOptions(glAccounts ?? []), [glAccounts]);

  // Edited rows (0 = no code picked yet); null until edited, so the saved list shows first.
  const [draft, setDraft] = useState<number[] | null>(null);
  const rows = draft ?? saved ?? [];
  const picked = rows.filter(Boolean);
  const changed = saved !== undefined && !sameList(picked, saved);

  const saveMutation = useMutation(
    trpc.settings.setSalaryGlCodes.mutationOptions({
      onSuccess: (codes) => {
        toast({
          title: "Salary GL codes saved",
          description:
            codes.length === 0
              ? "New months start from last month's GL codes."
              : `New months start with ${codes.length} GL ${codes.length === 1 ? "code" : "codes"}.`,
        });
        setDraft(null);
        queryClient.invalidateQueries({ queryKey: trpc.settings.salaryGlCodes.queryKey() });
        onSaved?.();
      },
      onError: (err) => toast({ title: "Could not save", description: err.message }),
    }),
  );

  const update = (next: number[]) => setDraft(next);
  const focusRow = (index: number) =>
    requestAnimationFrame(() => document.getElementById(`salary-setting-${index}`)?.focus());
  const move = (index: number, by: -1 | 1) => {
    const next = [...rows];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    update(next);
  };

  if (isLoading) {
    return (
      <div className="space-y-2">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  }

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        // Rows left without a code are simply skipped.
        if (changed) saveMutation.mutate({ codes: picked });
      }}
    >
      {rows.length === 0 ? (
        <p className="rounded-md border border-dashed px-4 py-5 text-center text-sm text-muted-foreground">
          No salary GL codes yet. New months start from last month&apos;s codes until you add some.
        </p>
      ) : (
        <ol className="space-y-2" aria-label="Salary GL codes, in order">
          {rows.map((code, index) => {
            // Codes listed on other rows aren't offered again.
            const usedElsewhere = new Set(rows.filter((_, i) => i !== index).map(String));
            const options = allOptions.filter((o) => !usedElsewhere.has(o.value));
            const name = code ? `GL ${code}` : `row ${index + 1}`;
            return (
              <li key={index} className="flex items-center gap-1.5">
                <SearchableSelect
                  id={`salary-setting-${index}`}
                  aria-label={`Salary GL code ${index + 1}`}
                  modal={inDialog}
                  value={code ? String(code) : ""}
                  onValueChange={(v) => update(rows.map((c, i) => (i === index ? Number(v) : c)))}
                  options={options}
                  disabled={glLoading}
                  placeholder={glLoading ? "Loading GL accounts…" : "Pick a GL code"}
                  searchPlaceholder="Search code or name…"
                  emptyMessage="No GL accounts yet. Add them in Settings → GL Accounts."
                  contentClassName="w-[min(32rem,90vw)]"
                  className="min-w-0 flex-1"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={`Move ${name} up`}
                  className="shrink-0 text-muted-foreground"
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  disabled={index === rows.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={`Move ${name} down`}
                  className="shrink-0 text-muted-foreground"
                >
                  <ArrowDown className="size-4" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={() => update(rows.filter((_, i) => i !== index))}
                  aria-label={`Remove ${name}`}
                  className="shrink-0 text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            );
          })}
        </ol>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => {
            update([...rows, 0]);
            focusRow(rows.length);
          }}
        >
          <Plus className="size-4" />
          Add GL code
        </Button>
        <div className="flex items-center gap-2">
          {draft !== null && (
            <Button type="button" variant="ghost" size="sm" onClick={() => setDraft(null)} disabled={saveMutation.isPending}>
              Undo changes
            </Button>
          )}
          <Button type="submit" size="sm" disabled={!changed || saveMutation.isPending}>
            {saveMutation.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </div>
    </form>
  );
}
