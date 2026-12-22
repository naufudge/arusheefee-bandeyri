"use client";

import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { LABEL } from "./bits";

/**
 * Link an existing PV to a period's payment, as a procurement's "Link
 * existing" does. Only PVs in no procurement and no recurring payment are listed.
 */
export function LinkPvDialog({ periodId, trigger }: { periodId: string; trigger: React.ReactNode }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [pvId, setPvId] = useState("");

  const { data: candidates, isLoading } = useQuery({
    ...trpc.recurringPayment.pvLinkCandidates.queryOptions(),
    enabled: open,
  });

  const linkMutation = useMutation(
    trpc.recurringPayment.linkPv.mutationOptions({
      onSuccess: () => {
        toast({ title: "PV linked" });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.pv.pathKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not link", description: err.message }),
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setPvId("");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <div className="border-b px-6 py-5">
          <div className={LABEL}>Link existing</div>
          <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">Add a PV</DialogTitle>
          <DialogDescription className="mt-1 text-sm text-muted-foreground">
            Only PVs that aren&apos;t part of a procurement or another recurring payment are listed.
          </DialogDescription>
        </div>
        <div className="px-6 py-6">
          <SearchableSelect
            value={pvId}
            onValueChange={setPvId}
            options={(candidates ?? []).map((c) => ({ value: c.id, label: c.label, hint: c.hint || undefined }))}
            loading={isLoading}
            placeholder={isLoading ? "Loading…" : "Choose a PV"}
            searchPlaceholder="Search number or vendor…"
            emptyMessage="No unlinked PVs"
            contentClassName="w-[min(28rem,90vw)]"
            modal
          />
        </div>
        <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="text-sm font-medium text-muted-foreground transition hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!pvId || linkMutation.isPending}
            onClick={() => linkMutation.mutate({ periodId, pvId })}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Link2 className="size-4" />
            {linkMutation.isPending ? "Linking…" : "Link"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
