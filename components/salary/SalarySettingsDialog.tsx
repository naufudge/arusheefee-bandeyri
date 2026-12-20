"use client";

import React, { useState } from "react";
import { Settings } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { SalaryGlCodesEditor } from "./SalaryGlCodesEditor";

/** The Salary page's settings: the GL codes new months start with. */
export function SalarySettingsDialog() {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button
          type="button"
          aria-label="Salary settings"
          title="Salary settings"
          className="inline-flex size-9 items-center justify-center rounded-md border bg-background text-muted-foreground transition hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Settings className="size-4" />
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-xl bg-card">
        <DialogHeader>
          <DialogTitle>Salary GL codes</DialogTitle>
          <DialogDescription>
            New months start with these GL codes, in this order, so they don&apos;t have to be picked
            each time. You can still add or remove codes on any month. Also in Settings → General.
          </DialogDescription>
        </DialogHeader>
        <SalaryGlCodesEditor inDialog onSaved={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}
