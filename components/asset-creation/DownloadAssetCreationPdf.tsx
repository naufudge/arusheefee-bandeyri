"use client";

import React, { useState } from "react";
import { format } from "date-fns";
import { ChevronDown, Download, FileArchive, FileText, Loader2 } from "lucide-react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { requestTypeLabel } from "@/lib/asset-creation";
import type { AssetCreationPdfData, AssetCreationPdfPerson } from "./AssetCreationPdf";
import type { AssetCreationPdfPayload } from "./types";
import type { DocsSource } from "@/lib/docs-source";

type Staffish = {
  name: string;
  designation: string;
  idCardNo: string | null;
} | null;

const person = (
  s: Staffish,
  signedAt: Date | string | null,
  signature: string | null,
  dateFormat: string,
): AssetCreationPdfPerson => ({
  idCardNo: s?.idCardNo ?? null,
  name: s?.name,
  designation: s?.designation,
  date: signedAt ? format(new Date(signedAt), dateFormat) : undefined,
  signature,
});

/** The set as the PDF prints it. */
export function toAssetCreationPdfData(ac: AssetCreationPdfPayload): AssetCreationPdfData {
  const acquired = ac.acquisitionDate ? new Date(ac.acquisitionDate) : null;
  return {
    requestFor: requestTypeLabel(ac.requestType),
    agencyName: ac.agencyName,
    businessArea: ac.businessArea,
    costCentre: ac.costCentre,
    fund: ac.fund,
    functionalArea: ac.functionalArea,
    description1: ac.description1,
    description2: ac.description2 ?? "",
    useOfAsset: ac.useOfAsset ?? "",
    location: ac.location,
    quantity: ac.quantity,
    requestedAssetClass: ac.requestedAssetClass,
    assetClass: ac.assetClass ?? ac.requestedAssetClass,
    glCode: ac.glAccount.code,
    glName: ac.glAccount.longTextEn,
    vendor: ac.vendor ?? "",
    manufacturer: ac.manufacturer ?? "",
    purchasedNew: ac.purchasedNew,
    // A bare year prints as the year, as on the sheet.
    acquisitionDate: acquired
      ? ac.acquisitionPrecision === "YEAR"
        ? String(acquired.getUTCFullYear())
        : format(acquired, "dd/MM/yyyy")
      : "",
    commenceDate: ac.commenceDate ? format(new Date(ac.commenceDate), "dd/MM/yyyy") : "",
    countryOfOrigin: ac.countryOfOrigin ?? "",
    brand: ac.brand ?? "",
    originalValue: ac.originalValue,
    usefulLife: ac.usefulLifeYears,
    usefulLifeReason: ac.usefulLifeReason ?? "",
    requestedBy: person(ac.requestedBy, ac.sentAt, ac.signatures.requestedBy, "dd/MM/yyyy"),
    authorizedBy: person(ac.authorizedBy, ac.authorizedAt, ac.signatures.authorizedBy, "dd/MM/yyyy"),
    sapUpdatedBy: person(ac.sapUpdatedBy, ac.sapUpdatedAt, ac.signatures.sapUpdatedBy, "dd.MM.yyyy"),
    forms: ac.forms.map((f) => ({ formNum: f.formNum, sapAssetNum: f.sapAssetNum })),
  };
}

/**
 * The set's PDF, from any of its form numbers. A procurement's PV bundles it
 * too (opened through `docsOf`).
 */
export async function buildAssetCreationPdf(
  queryClient: QueryClient,
  trpc: ReturnType<typeof useTRPC>,
  formNum: string,
  { docsOf }: { docsOf?: DocsSource } = {},
): Promise<{ blob: Blob; forms: AssetCreationPdfPayload["forms"] }> {
  const ac = await queryClient.fetchQuery(
    trpc.assetCreation.pdfPayload.queryOptions({ formNum, docsOf }),
  );
  const [{ renderPdfBlob }, { default: AssetCreationPdf }] = await Promise.all([
    import("@/lib/pdf-render"),
    import("./AssetCreationPdf"),
  ]);
  const blob = await renderPdfBlob(<AssetCreationPdf data={toAssetCreationPdfData(ac)} />);
  return { blob, forms: ac.forms };
}

/** A set's file: asset_creation_form_1506-2026-050.pdf, with _x3 for three forms. */
const setPdfName = (forms: { formNum: string }[], fallback = "") => {
  const first = forms[0]?.formNum ?? fallback;
  return `asset_creation_form_${first.replace(/\//g, "-")}${forms.length > 1 ? `_x${forms.length}` : ""}.pdf`;
};

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** A procurement title as part of a file name. */
const fileTitle = (title: string) => title.replace(/[\\/:*?"<>|]+/g, "-").trim().slice(0, 80) || "Procurement";

const MENU_ITEM =
  "flex w-full items-start gap-3 rounded-md px-3 py-2.5 text-left transition hover:bg-muted focus-visible:bg-muted focus-visible:outline-none";

/**
 * Every asset creation form on a procurement, from its page: compiled into
 * one PDF in form-number order, or one PDF per set in a .zip. Signed sets
 * carry their signatures, as each set's own download does.
 */
export function DownloadProcurementForms({
  procurementId,
  setCount,
  formCount,
}: {
  procurementId: string;
  setCount: number;
  formCount: number;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  // What's happening, while a download is being prepared.
  const [progress, setProgress] = useState<string | null>(null);

  const download = async (kind: "pdf" | "zip") => {
    if (progress) return;
    setOpen(false);
    setProgress("Preparing…");
    try {
      const { procurement, sets } = await queryClient.fetchQuery({
        ...trpc.assetCreation.procurementPdfPayloads.queryOptions({ procurementId }),
        staleTime: 0,
      });
      if (sets.length === 0) throw new Error("This procurement has no asset creation forms.");
      const [{ renderPdfBlob }, pdf] = await Promise.all([import("@/lib/pdf-render"), import("./AssetCreationPdf")]);
      const data = sets.map(toAssetCreationPdfData);
      const name = `${fileTitle(procurement.title)} - asset creation forms`;
      if (kind === "pdf") {
        const forms = data.reduce((n, d) => n + d.forms.length, 0);
        setProgress(`Compiling ${forms} ${forms === 1 ? "form" : "forms"}…`);
        saveBlob(await renderPdfBlob(<pdf.AssetCreationPdfBook sets={data} title={name} />), `${name}.pdf`);
      } else {
        const { default: JSZip } = await import("jszip");
        const zip = new JSZip();
        // One at a time, so a long list doesn't hold every PDF in memory at once.
        for (const [i, set] of data.entries()) {
          setProgress(`Preparing ${i + 1} of ${data.length}…`);
          zip.file(setPdfName(set.forms), await renderPdfBlob(<pdf.default data={set} />));
        }
        setProgress("Zipping…");
        saveBlob(await zip.generateAsync({ type: "blob" }), `${name}.zip`);
      }
    } catch (err) {
      toast({
        title: "Could not download the forms",
        description: err instanceof Error ? err.message : "An unknown error occurred.",
      });
    } finally {
      setProgress(null);
    }
  };

  const trigger = (
    <button
      type="button"
      disabled={progress !== null}
      onClick={setCount === 1 ? () => download("pdf") : undefined}
      className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted disabled:opacity-60"
    >
      {progress ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
      {progress ?? (setCount === 1 ? "Download PDF" : "Download forms")}
      {!progress && setCount > 1 && <ChevronDown className="size-3.5 opacity-60" />}
    </button>
  );
  // One set: nothing to choose between.
  if (setCount === 1) return trigger;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{trigger}</PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-1.5">
        <button type="button" className={MENU_ITEM} onClick={() => download("pdf")}>
          <FileText className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            <span className="block text-sm font-medium">One PDF</span>
            <span className="block text-xs text-muted-foreground">
              All {formCount} forms compiled into one file, in form-number order
            </span>
          </span>
        </button>
        <button type="button" className={MENU_ITEM} onClick={() => download("zip")}>
          <FileArchive className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span>
            <span className="block text-sm font-medium">Separate PDFs (.zip)</span>
            <span className="block text-xs text-muted-foreground">
              One PDF for each of the {setCount} sets, zipped together
            </span>
          </span>
        </button>
      </PopoverContent>
    </Popover>
  );
}

interface Props {
  /** Any of the set's form numbers. */
  formNum: string;
  /** Labelled button (detail page) instead of an icon (register rows). */
  withLabel?: boolean;
}

export function DownloadAssetCreationPdf({ formNum, withLabel }: Props) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const { blob, forms } = await buildAssetCreationPdf(queryClient, trpc, formNum);
      saveBlob(blob, setPdfName(forms, formNum));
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
        Download PDF
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleDownload}
      disabled={busy}
      aria-label="Download PDF"
      title="Download PDF"
      className="transition hover:text-foreground disabled:opacity-50"
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
    </button>
  );
}
