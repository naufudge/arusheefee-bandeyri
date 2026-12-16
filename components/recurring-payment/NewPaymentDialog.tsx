"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import {
  MONTH_NAMES,
  parsePeriodKey,
  periodKey,
  periodLabel,
  periodStartFor,
  type BillingFrequency,
} from "@/lib/recurring-payment";
import { LABEL } from "./bits";

/**
 * Creates the payment for one month (or year), then opens it. One payment
 * per period: periods that already have one can't be picked.
 */
export function NewPaymentDialog({
  recurring,
  existingKeys,
  defaultKey,
  defaultOpen = false,
  trigger,
}: {
  recurring: { id: string; name: string; frequency: BillingFrequency };
  existingKeys: string[];
  /** The period to suggest, e.g. the oldest missing one. */
  defaultKey: string;
  defaultOpen?: boolean;
  trigger: React.ReactNode;
}) {
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const monthly = recurring.frequency === "MONTHLY";
  const start = (key: string) => parsePeriodKey(recurring.frequency, key) ?? new Date(0);
  const [open, setOpen] = useState(defaultOpen);
  const [year, setYear] = useState(() => String(start(defaultKey).getUTCFullYear()));
  const [month, setMonth] = useState(() => String(start(defaultKey).getUTCMonth() + 1));

  const thisYear = new Date().getUTCFullYear();
  const years = Array.from({ length: 7 }, (_, i) => thisYear + 1 - i);
  const picked = periodStartFor(recurring.frequency, Number(year), Number(month));
  const pickedKey = periodKey(recurring.frequency, picked);
  const taken = existingKeys.includes(pickedKey);

  const mutation = useMutation(
    trpc.recurringPayment.createPeriod.mutationOptions({
      onSuccess: ({ key, requested }) => {
        toast({
          title: `${periodLabel(recurring.frequency, picked)} payment created`,
          description: requested ? "It needs no documents, so it's been sent for payment." : undefined,
        });
        queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
        if (requested) {
          queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
          queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
        }
        setOpen(false);
        router.push(`/recurring-payment/${encodeURIComponent(recurring.id)}/${key}`);
      },
      onError: (err) => toast({ title: "Could not create the payment", description: err.message }),
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setYear(String(start(defaultKey).getUTCFullYear()));
          setMonth(String(start(defaultKey).getUTCMonth() + 1));
        }
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            mutation.mutate({ id: recurring.id, year: Number(year), month: monthly ? Number(month) : null });
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>{recurring.name}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">New payment</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              Pick the {monthly ? "month" : "year"} it pays for. Each {monthly ? "month" : "year"} has one payment.
            </DialogDescription>
          </div>
          <div className="grid gap-2 px-6 py-5">
            <span className={LABEL}>{monthly ? "Month" : "Year"}</span>
            <div className="flex gap-2">
              {monthly && (
                <Select value={month} onValueChange={setMonth}>
                  <SelectTrigger className="h-9 w-[160px]" aria-label="Month">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {MONTH_NAMES.map((m, i) => (
                      <SelectItem key={m} value={String(i + 1)}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
              <Select value={year} onValueChange={setYear}>
                <SelectTrigger className="h-9 w-[110px] font-mono tabular-nums" aria-label="Year">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y) => (
                    <SelectItem key={y} value={String(y)} className="font-mono tabular-nums">
                      {y}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {taken && (
              <span className="text-xs text-amber-700 dark:text-amber-400">
                {periodLabel(recurring.frequency, picked)} already has a payment.
              </span>
            )}
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || taken}
              className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "Creating…" : `Create ${periodLabel(recurring.frequency, picked)}`}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
