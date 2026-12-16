"use client";

import React, { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

// Dialogs shared by the purchase order stages of procurements and recurring
// payments. The caller owns the mutation and closes the dialog with `done`.

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const SUBMIT =
  "inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50";

// "2 PVs with PO 1506260014 were added."
export const linkedPvsNote = (count: number, po: string) =>
  count > 0 ? `${count} PV${count === 1 ? "" : "s"} with PO ${po} ${count === 1 ? "was" : "were"} added.` : undefined;

/** Sets, changes or (left blank) removes a PO number. */
export function PoNumberDialog({
  poNum,
  trigger,
  description,
  pending,
  onSave,
}: {
  poNum: string | null;
  trigger: React.ReactNode;
  /** What the number does, e.g. "PVs with this PO number are added to the procurement." */
  description: string;
  pending: boolean;
  onSave: (poNum: string | null, done: () => void) => void;
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState("");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setValue(poNum ?? "");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onSave(value.trim() || null, () => setOpen(false));
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>Purchase order</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">{poNum ? "Change PO number" : "Set PO number"}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {description}
              {poNum ? " Leave it blank to remove it." : ""}
            </DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>PO number</span>
              <Input
                value={value}
                onChange={(e) => setValue(e.target.value)}
                placeholder="e.g. 1506260014"
                maxLength={50}
                autoComplete="off"
                autoFocus
                className="h-9 font-mono"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button type="submit" disabled={pending || (!value.trim() && !poNum)} className={SUBMIT}>
              {pending ? "Saving…" : value.trim() ? "Save PO number" : "Remove PO number"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Asks for a reason before an action (undo a receipt, close a request). */
export function ReasonDialog({
  eyebrow,
  title,
  description,
  placeholder,
  confirmLabel,
  busyLabel,
  pending,
  trigger,
  onConfirm,
}: {
  eyebrow: string;
  title: string;
  description: React.ReactNode;
  placeholder: string;
  confirmLabel: string;
  busyLabel: string;
  pending: boolean;
  trigger: React.ReactNode;
  onConfirm: (reason: string, done: () => void) => void;
}) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (next) setReason("");
        setOpen(next);
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-w-md gap-0 p-0 sm:rounded-md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!reason.trim()) return toast({ title: "Give a reason" });
            onConfirm(reason.trim(), () => setOpen(false));
          }}
        >
          <div className="border-b px-6 py-5">
            <div className={LABEL}>{eyebrow}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">{title}</DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">{description}</DialogDescription>
          </div>
          <div className="px-6 py-5">
            <label className="grid gap-1.5">
              <span className={LABEL}>Reason</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                maxLength={500}
                placeholder={placeholder}
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </label>
          </div>
          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button type="submit" disabled={pending} className={SUBMIT}>
              {pending ? busyLabel : confirmLabel}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
