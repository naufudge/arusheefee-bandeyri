"use client";

import React, { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { useTRPC } from "@/lib/trpc";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import { useToast } from "@/hooks/use-toast";
import type { PvValues } from "@/schemas/PvSchema";
import type { AttachmentMeta, BundlePart } from "@/lib/pdf-bundle";
import type { AppRouter } from "@/server/routers/_app";

interface DownloadPdfProps {
  pvNum: string;
}

// Mirrors the transform in app/(pv)/print/page.tsx — Prisma → PvValues.
// Kept inline (duplicated) so this component is self-contained for v1.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function transformToPv(pv: any): PvValues {
  return {
    pvNum: pv.pvNum,
    businessArea: pv.businessArea,
    agency: pv.agency,
    vendor: pv.vendor,
    date: new Date(pv.date),
    notes: pv.notes,
    currency: pv.currency,
    exchangeRate: pv.exchangeRate,
    paymentMethod: pv.paymentMethod,
    preparedBy: {
      name: pv.preparedBy?.name,
      designation: pv.preparedBy?.designation,
      signature: pv.signatures?.preparedBy ?? undefined,
    },
    verifiedBy: {
      name: pv.verifiedBy?.name,
      designation: pv.verifiedBy?.designation,
      signature: pv.signatures?.verifiedBy ?? undefined,
    },
    authorisedByOne: {
      name: pv.authorisedByOne?.name,
      designation: pv.authorisedByOne?.designation,
      signature: pv.signatures?.authorisedByOne ?? undefined,
    },
    authorisedByTwo: {
      name: pv.authorisedByTwo?.name,
      designation: pv.authorisedByTwo?.designation,
      signature: pv.signatures?.authorisedByTwo ?? undefined,
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    invoiceDetails: pv.invoices.map((invoice: any) => ({
      comments: invoice.comments,
      documentNumber: invoice.documentNum ?? undefined,
      invoiceNumber: invoice.invoiceNumber ?? undefined,
      invoiceDate: invoice.invoiceDate ? new Date(invoice.invoiceDate) : null,
      invoiceTotal: invoice.invoiceTotal,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      glDetails: invoice.glDetails.map((gl: any) => ({
        code: gl.glAccount.code,
        fund: gl.fund,
        amount: gl.amount,
      })),
    })),
    poNum: pv.poNum ?? undefined,
    parkedDate: pv.parkedDate ? new Date(pv.parkedDate) : null,
    postingDate: pv.postingDate ? new Date(pv.postingDate) : null,
    clearingDoc: {
      num: pv.clearingDocNum ?? undefined,
      date: pv.clearingDocDate ? new Date(pv.clearingDocDate) : undefined,
    },
    transferNum: pv.transferNum ?? undefined,
    // Posted stamp — only set once the PV has been posted.
    postedOn: pv.postedAt ? new Date(pv.postedAt) : null,
    postedBy: pv.postedBy
      ? {
          name: pv.postedBy?.name,
          designation: pv.postedBy?.designation,
          signature: pv.signatures?.postedBy ?? undefined,
        }
      : undefined,
  };
}

type BundleDoc = NonNullable<
  inferRouterOutputs<AppRouter>["pv"]["pdfPayload"]["bundle"]
>["docs"][number];

/** One procurement document as bundle parts, built as its own download builds it. */
async function bundlePart(
  queryClient: QueryClient,
  trpc: ReturnType<typeof useTRPC>,
  doc: BundleDoc,
  errors: string[],
  skipped: string[],
): Promise<BundlePart[]> {
  switch (doc.kind) {
    case "files":
      return [{ label: doc.label, attachments: doc.files }];
    case "cea": {
      const { buildCeaPdf } = await import("@/components/cea/DownloadCeaPdf");
      return [{ label: doc.label, blob: await buildCeaPdf(queryClient, trpc, doc.num) }];
    }
    case "assetCreation": {
      const { buildAssetCreationPdf } = await import("@/components/asset-creation/DownloadAssetCreationPdf");
      const { blob } = await buildAssetCreationPdf(queryClient, trpc, doc.num);
      return [{ label: doc.label, blob }];
    }
    case "priceEval": {
      // With its quotations, as its own download has them.
      const { buildPriceEvalPdf } = await import("@/components/price-evaluation/DownloadPriceEvalPdf");
      const result = await buildPriceEvalPdf(queryClient, trpc, doc.num);
      errors.push(...result.errors);
      skipped.push(...result.skipped);
      return [{ label: doc.label, blob: result.blob }];
    }
    case "gsr": {
      const { buildGsrPdf } = await import("@/components/gsr/DownloadGsrPdf");
      return [{ label: doc.label, blob: await buildGsrPdf(queryClient, trpc, doc.num) }];
    }
  }
}

const DownloadPdf: React.FC<DownloadPdfProps> = ({ pvNum }) => {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);

  const handleDownload = async () => {
    if (busy) return;
    setBusy(true);

    try {
      // Fresh: the bundle follows the procurement's documents.
      const data = await queryClient.fetchQuery({
        ...trpc.pv.pdfPayload.queryOptions({ pvNum }),
        staleTime: 0,
      });
      const pv = transformToPv(data);

      const [{ renderPdfBlob }, { default: PrintViewPdf }, bundler] =
        await Promise.all([
          import("@/lib/pdf-render"),
          import("@/components/pv/PrintViewPdf"),
          import("@/lib/pdf-bundle"),
        ]);

      const blob = await renderPdfBlob(<PrintViewPdf pv={pv} />);

      // The PV first, then its own attachments, then (for a procurement's
      // PV) that purchase's documents, latest stage first and the GSR last.
      // Anything that can't be added is named in a toast; the rest still
      // downloads.
      const parts: BundlePart[] = [{ label: `PV ${pvNum}`, blob }];
      const errors: string[] = [];
      const skipped: string[] = [];
      try {
        const listRes = await fetch(
          `/api/attachment?referenceType=pv&referenceId=${data.id}`,
        );
        if (listRes.ok) {
          const { attachments } = (await listRes.json()) as {
            attachments: AttachmentMeta[];
          };
          if (attachments.length > 0) {
            parts.push({ label: "PV attachments", attachments });
          }
        }
      } catch {
        // Listing failed: carry on without the PV's attachments.
      }
      for (const doc of data.bundle?.docs ?? []) {
        try {
          parts.push(...(await bundlePart(queryClient, trpc, doc, errors, skipped)));
        } catch {
          errors.push(doc.label);
        }
      }

      let finalBlob = blob;
      if (parts.length > 1) {
        try {
          const result = await bundler.assemblePdf(parts);
          finalBlob = result.blob;
          errors.push(...result.errors);
          skipped.push(...result.skipped);
        } catch {
          errors.push("the attached documents");
        }
      }

      const notes = [bundler.bundleNotes({ errors, skipped })];
      const withheld = data.bundle?.withheld ?? [];
      if (withheld.length > 0) {
        notes.push(`Your role can't open: ${withheld.join(", ")}`);
      }
      if (notes.some(Boolean)) {
        toast({
          title: "Some documents weren't included",
          description: notes.filter(Boolean).join(" · "),
        });
      }

      const url = URL.createObjectURL(finalBlob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `pv_${pvNum}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      toast({
        title: "Could not download PDF",
        description:
          err instanceof Error ? err.message : "An unknown error occurred.",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      aria-label="Download PDF"
      onClick={handleDownload}
      disabled={busy}
      className="transition hover:text-foreground disabled:opacity-50"
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <Download className="size-4" />
      )}
    </button>
  );
};

export default DownloadPdf;
