"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { AGREEMENT_WARN_DAYS } from "@/lib/recurring-payment";
import { LABEL } from "./bits";

/** Sets, changes or clears the date the agreement ends. */
export function AgreementEndDialog({
  recurringPaymentId,
  endsOn,
  trigger,
}: {
  recurringPaymentId: string;
  endsOn: Date | string | null;
  trigger: React.ReactNode;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  const mutation = useMutation(
    trpc.recurringPayment.setAgreementEnd.mutationOptions({
      onSuccess: (_, vars) => {
        toast({ title: vars.endsOn ? "Agreement end date saved" : "Agreement end date removed" });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        setOpen(false);
      },
      onError: (err) => toast({ title: "Could not save the end date", description: err.message }),
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        // The stored day, as yyyy-mm-dd for the date input.
        if (next) setValue(endsOn ? new Date(endsOn).toISOString().slice(0, 10) : "");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({ id: recurringPaymentId, endsOn: value ? new Date(`${value}T00:00:00Z`) : null });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Agreement</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
              {endsOn ? "Change end date" : "Add end date"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              It&apos;s flagged as ending {AGREEMENT_WARN_DAYS} days before this date, and as ended after it.
              {endsOn ? " Leave it blank to remove it." : ""}
            </DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>Ends on</span>
              <Input type="date" value={value} onChange={(e) => setValue(e.target.value)} className="h-9 w-[180px]" />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || (!value && !endsOn)}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "Saving…" : value ? "Save end date" : "Remove end date"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
