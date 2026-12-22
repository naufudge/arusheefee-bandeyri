"use client";

import React, { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { neelanDateDv } from "@/lib/neelan";
import type { NeelanPdfData, NeelanPdfSigner } from "./NeelanPdf";
import type { NeelanPdfPayload as Payload } from "./types";

type Staff = { name: string; designation: string; dhivehiName: string | null; dhivehiDesignation: string | null } | null;

// Dhivehi names print; the English ones stand in until they're added.
function signer(staff: Staff, at: Date | string | null, signature: string | null): NeelanPdfSigner {
  return {
    nameDv: staff ? staff.dhivehiName || staff.name : "",
    designationDv: staff ? staff.dhivehiDesignation || staff.designation : "",
    date: at ? neelanDateDv(at) : null,
    signature,
  };
}

/** The form as NL01 prints it. */
export function toNeelanPdfData(f: Payload): NeelanPdfData {
  return {
    num: f.num,
    lotNumber: f.lotNumber,
    ministryDv: f.ministryDv,
    businessArea: f.businessArea,
    items: f.items.map((it) => ({
      nameDv: it.nameDv,
      reason: it.reason,
      inventoryNo: it.inventoryNo,
      sapNo: it.sapNo,
      assetCode: it.assetCode,
      value: it.value,
      usageDv: it.usageDv,
    })),
    prepared: signer(f.preparedBy, f.submittedAt, f.signatures.preparedBy),
    checked: signer(f.checkedBy, f.checkedAt, f.signatures.checkedBy),
    sent: signer(f.sentBy, f.sentAt, f.signatures.sentBy),
    fe: { nameDv: f.feNameDv || f.feNameEn || "", designationDv: f.feDesignationDv || f.feDesignationEn || "" },
    stamp: f.stamp,
  };
}

interface Props {
  num: string;
  /** Labelled button (detail page) instead of an icon (register rows). */
  withLabel?: boolean;
}

export function DownloadNeelanPdf({ num, withLabel }: Props) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const payload = await queryClient.fetchQuery({ ...trpc.neelan.pdfPayload.queryOptions({ num }), staleTime: 0 });
      const [{ renderPdfBlob }, { NeelanPdf }] = await Promise.all([import("@/lib/pdf-render"), import("./NeelanPdf")]);
      const blob = await renderPdfBlob(<NeelanPdf data={toNeelanPdfData(payload)} />);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `NL01_${num}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Could not download PDF",
        description: err instanceof Error ? err.message : "An unknown error occurred.",
      });
    } finally {
      setBusy(false);
    }
  };

  if (withLabel) {
    return (
      <button
        type="button"
        onClick={handleDownload}
        disabled={busy}
        className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted disabled:opacity-50"
      >
        {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
        Download NL01
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleDownload}
      disabled={busy}
      aria-label="Download NL01 PDF"
      title="Download NL01 PDF"
      className="transition hover:text-foreground disabled:opacity-50"
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
    </button>
  );
}
