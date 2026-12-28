"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import type { PVStatus } from "@prisma/client";
import { StatusPill } from "@/components/approval/StatusPill";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { hasDocumentNum, maldivesDay } from "@/lib/pv-tracking";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";

interface TrackedPv {
  pvNum: string;
  id: string;
  status: PVStatus;
  vendor: string;
  currency: string;
  parkedDate: Date | string | null;
  postedAt: Date | string | null;
  clearingDocNum: string | null;
  clearingDocDate: Date | string | null;
  transferNum: string | null;
  updatedAt: Date | string;
  invoices: { id: string; invoiceNumber: string | null; comments: string; documentNum: string | null; invoiceTotal: number }[];
}

interface FormProps {
  pv: TrackedPv;
  onClose: () => void;
  /** PVs left in the register's list after this one, with a way to the next. */
  remaining: number;
  onNext?: () => void;
}

const money = (n: number) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dayOf = (d: Date | string | null) => (d ? maldivesDay(d) : "");
const toDate = (day: string) => (day ? new Date(`${day}T00:00:00Z`) : null);
const readable = (d: Date | string) =>
  new Date(maldivesDay(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

/** A stage on the rail: its dot fills once the stage is done. */
function Stage({
  title,
  note,
  done,
  last,
  children,
}: {
  title: string;
  note?: React.ReactNode;
  done: boolean;
  last?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <section className="grid grid-cols-[0.75rem_minmax(0,1fr)] gap-x-4">
      <div className="flex flex-col items-center" aria-hidden>
        <span
          className={cn(
            "mt-[3px] size-2.5 shrink-0 rounded-full border transition-colors duration-300",
            done ? "border-foreground bg-foreground" : "border-muted-foreground/40 bg-background",
          )}
        />
        {!last && <span className={cn("mt-1.5 w-px flex-1 transition-colors duration-300", done ? "bg-foreground/60" : "bg-border")} />}
      </div>
      <div className={cn("min-w-0", !last && "pb-7")}>
        <div className="flex items-baseline justify-between gap-3">
          <h3 className={cn(LABEL, "text-foreground")}>{title}</h3>
          {note && <span className="text-xs tabular-nums text-muted-foreground">{note}</span>}
        </div>
        {children}
      </div>
    </section>
  );
}

function ParkingForm({ pv: current, onClose, remaining, onNext }: FormProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // As it was when opened: the list behind can refresh, and a newer change
  // must be refused, not overwritten.
  const [pv] = useState(current);
  const [today] = useState(() => maldivesDay(new Date()));
  const [nums, setNums] = useState<Record<string, string>>(() =>
    Object.fromEntries(pv.invoices.map((i) => [i.id, i.documentNum ?? ""])),
  );
  // Null until the switch is used: parks by itself once every number is in.
  const [choice, setChoice] = useState<boolean | null>(null);
  const [parkDay, setParkDay] = useState(dayOf(pv.parkedDate) || today);
  const [clearingNum, setClearingNum] = useState(pv.clearingDocNum ?? "");
  const [clearingDay, setClearingDay] = useState(dayOf(pv.clearingDocDate));
  const [transferNum, setTransferNum] = useState(pv.transferNum ?? "");

  const wasParked = pv.parkedDate !== null;
  const posted = pv.status === "POSTED";
  const blank = pv.invoices.filter((i) => !nums[i.id].trim());
  const entered = pv.invoices.length - blank.length;
  // An older PV may have been parked without its numbers, and stays parked.
  const canPark = blank.length === 0 || (wasParked && !blank.some(hasDocumentNum));
  const parked = canPark && (choice ?? true);
  // A posted PV stays parked.
  const switchLocked = !canPark || (posted && wasParked);
  // Opens on the first number still needed, or on clearing once they're all in.
  const [focusOn] = useState(blank[0]?.id ?? "clearing");

  const changed =
    pv.invoices.some((i) => nums[i.id].trim() !== (i.documentNum ?? "")) ||
    (parked ? parkDay : "") !== dayOf(pv.parkedDate) ||
    clearingNum.trim() !== (pv.clearingDocNum ?? "") ||
    clearingDay !== dayOf(pv.clearingDocDate) ||
    transferNum.trim() !== (pv.transferNum ?? "");

  const save = useMutation(
    trpc.pv.updateTracking.mutationOptions({
      onSuccess: () => {
        toast({
          title: `PV ${pv.pvNum} saved`,
          description: parked && !wasParked ? `Parked on ${readable(parkDay)}.` : wasParked && !parked ? "No longer parked." : undefined,
        });
        queryClient.invalidateQueries({ queryKey: trpc.pv.pathKey() });
      },
      onError: (err) => toast({ title: "Could not save", description: err.message }),
    }),
  );

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const clicked = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const then = onNext && clicked?.value !== "close" ? onNext : onClose;
    if (!changed) return then();
    save.mutate(
      {
        pvNum: pv.pvNum,
        loadedAt: pv.updatedAt,
        invoices: pv.invoices.map((i) => ({ id: i.id, documentNum: nums[i.id] })),
        parkedDate: parked ? toDate(parkDay) : null,
        clearingDocNum: clearingNum,
        clearingDocDate: toDate(clearingDay),
        transferNum,
      },
      { onSuccess: then },
    );
  }

  // Enter steps through the numbers; on the last one it saves.
  function onNumberKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    const all = [...(e.currentTarget.form?.querySelectorAll<HTMLInputElement>("[data-document-num]") ?? [])];
    const following = all[all.indexOf(e.currentTarget) + 1];
    if (!following) return;
    e.preventDefault();
    following.focus();
    following.select();
  }

  const total = pv.invoices.reduce((sum, i) => sum + i.invoiceTotal, 0);
  const parkText = !canPark
    ? wasParked
      ? posted
        ? "This PV is posted, so its document numbers can be changed but not removed."
        : "Saving will unpark this PV, because a document number was removed."
      : `Needs ${blank.length === 1 ? "one more document number" : `${blank.length} more document numbers`}.`
    : posted && wasParked
      ? "Posted, so it stays parked."
      : wasParked && !parked
        ? "Saving will unpark this PV."
        : blank.length > 0
          ? "Parked before document numbers were needed. Add them before posting."
          : "Every invoice is parked on the same date.";

  return (
    <form onSubmit={submit} className="flex max-h-[90dvh] flex-col">
      <header className="border-b px-5 py-5 sm:px-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pr-8">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">PV {pv.pvNum}</span>
          <StatusPill status={pv.status} parked={wasParked} />
        </div>
        <DialogTitle className="mt-2 text-xl font-semibold tracking-tight">Parking &amp; clearing</DialogTitle>
        <DialogDescription className="mt-1 flex flex-wrap items-baseline justify-between gap-x-4 text-sm text-muted-foreground">
          <span className="min-w-0 truncate">{pv.vendor}</span>
          <span className="font-mono tabular-nums text-foreground">
            {pv.currency} {money(total)}
          </span>
        </DialogDescription>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-6 sm:px-6">
        <Stage
          title="Parking"
          done={parked}
          note={`${entered} of ${pv.invoices.length} document ${pv.invoices.length === 1 ? "number" : "numbers"}`}
        >
          <ul className="mt-3 divide-y rounded-md border">
            {pv.invoices.map((inv, i) => (
              <li
                key={inv.id}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto_11rem]"
              >
                <div className="min-w-0">
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                    <span className="truncate text-sm font-medium">{inv.invoiceNumber || "No invoice number"}</span>
                  </div>
                  <div className="truncate text-xs text-muted-foreground" title={inv.comments}>
                    {inv.comments}
                  </div>
                </div>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">{money(inv.invoiceTotal)}</span>
                <Input
                  data-document-num
                  autoFocus={inv.id === focusOn}
                  value={nums[inv.id]}
                  onChange={(e) => setNums((n) => ({ ...n, [inv.id]: e.target.value }))}
                  onKeyDown={onNumberKey}
                  placeholder="Document no."
                  aria-label={`Document number for invoice ${i + 1}`}
                  maxLength={50}
                  autoComplete="off"
                  className="col-span-2 h-9 font-mono text-sm tabular-nums sm:col-span-1"
                />
              </li>
            ))}
          </ul>

          <div
            className={cn(
              "mt-3 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-md border px-3 py-3 transition-colors",
              parked ? "border-sky-300 bg-sky-50 dark:border-sky-800 dark:bg-sky-950/30" : "bg-muted/30",
            )}
          >
            <button
              type="button"
              role="switch"
              aria-checked={parked}
              disabled={switchLocked}
              onClick={() => setChoice(!parked)}
              className="group flex min-w-0 flex-1 basis-60 items-start gap-3 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed"
            >
              <span
                aria-hidden
                className={cn(
                  "mt-0.5 flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition group-disabled:opacity-60",
                  parked ? "bg-sky-600" : "bg-muted-foreground/30",
                )}
              >
                <span className={cn("size-4 rounded-full bg-white shadow-sm transition", parked && "translate-x-4")} />
              </span>
              <span className="min-w-0">
                <span className={cn("block text-sm font-medium", !canPark && "text-muted-foreground")}>Mark as parked</span>
                <span className="mt-0.5 block text-xs text-muted-foreground" aria-live="polite">
                  {parkText}
                </span>
              </span>
            </button>
            {parked && (
              <Input
                type="date"
                value={parkDay}
                max={today}
                onChange={(e) => setParkDay(e.target.value)}
                aria-label="Parking date"
                required
                className="h-9 w-full bg-background sm:w-40"
              />
            )}
          </div>
        </Stage>

        {posted && <Stage title="Posted" done note={pv.postedAt ? readable(pv.postedAt) : undefined} />}

        <Stage title="Clearing" done={clearingNum.trim() !== ""} last>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5">
              <span className="text-xs text-muted-foreground">Clearing document no.</span>
              <Input
                autoFocus={focusOn === "clearing"}
                value={clearingNum}
                onChange={(e) => setClearingNum(e.target.value)}
                maxLength={50}
                autoComplete="off"
                className="h-9 font-mono text-sm tabular-nums"
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs text-muted-foreground">Clearing document date</span>
              <Input type="date" value={clearingDay} max={today} onChange={(e) => setClearingDay(e.target.value)} className="h-9" />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs text-muted-foreground">Transfer no.</span>
              <Input value={transferNum} onChange={(e) => setTransferNum(e.target.value)} maxLength={50} autoComplete="off" className="h-9 font-mono text-sm tabular-nums" />
            </label>
          </div>
        </Stage>
      </div>

      <footer className="flex flex-wrap items-center justify-end gap-3 border-t bg-muted/30 px-5 py-4 sm:px-6">
        {onNext && (
          <span className="mr-auto text-xs tabular-nums text-muted-foreground">
            {remaining} more after this
          </span>
        )}
        <button type="button" onClick={onClose} className="h-9 px-1 text-sm font-medium text-muted-foreground transition hover:text-foreground">
          Cancel
        </button>
        {/* Pressing Enter uses the first submit button, so the main one comes first. */}
        <div className="flex flex-row-reverse gap-3">
          <button
            type="submit"
            disabled={save.isPending}
            className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : onNext ? "Save & next" : "Save"}
            {onNext && !save.isPending && <ArrowRight className="size-4" />}
          </button>
          {onNext && (
            <button
              type="submit"
              value="close"
              disabled={save.isPending}
              className="inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              Save
            </button>
          )}
        </div>
      </footer>
    </form>
  );
}

/**
 * What's recorded on a PV after it's approved: each invoice's document number,
 * the parking date, the clearing document and the transfer number. The
 * register passes `onNext` to work down its list without closing.
 */
export function ParkingDialog({
  pv,
  open,
  onOpenChange,
  remaining = 0,
  onNext,
}: {
  pv: TrackedPv;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  remaining?: number;
  onNext?: () => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl gap-0 overflow-hidden p-0 font-poppins sm:rounded-md">
        <ParkingForm
          key={pv.id}
          pv={pv}
          onClose={() => onOpenChange(false)}
          remaining={remaining}
          onNext={remaining > 0 ? onNext : undefined}
        />
      </DialogContent>
    </Dialog>
  );
}
