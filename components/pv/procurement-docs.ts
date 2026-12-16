import type { QueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { useTRPC } from "@/lib/trpc";
import type { BundlePart, BundleResult } from "@/lib/pdf-bundle";
import type { DocsSource } from "@/lib/docs-source";
import type { AppRouter } from "@/server/routers/_app";

/** One of a PV's procurement documents, in print order (server/lib/procurement.ts pvBundleDocs). */
export type ProcurementDoc = NonNullable<inferRouterOutputs<AppRouter>["pv"]["referenceDocs"]>["docs"][number];
export type ProcurementFormDoc = Exclude<ProcurementDoc, { kind: "files" }>;

/**
 * A procurement form's PDF, exactly as its own download builds it (the price
 * evaluation with its quotations). Shared by the PV's bundled download and its
 * document viewer, which open it through the PV or payment request
 * (`docsOf`), so their reader gets it without the form's own permission. The
 * CEA comes as its uploaded signed copy, a file.
 */
export async function buildProcurementDocPdf(
  queryClient: QueryClient,
  trpc: ReturnType<typeof useTRPC>,
  doc: Pick<ProcurementFormDoc, "kind" | "num">,
  docsOf: DocsSource,
): Promise<BundleResult> {
  const plain = (blob: Blob): BundleResult => ({ blob, errors: [], skipped: [] });
  const opts = { docsOf };
  switch (doc.kind) {
    case "assetCreation": {
      const { buildAssetCreationPdf } = await import("@/components/asset-creation/DownloadAssetCreationPdf");
      return plain((await buildAssetCreationPdf(queryClient, trpc, doc.num, opts)).blob);
    }
    case "priceEval": {
      const { buildPriceEvalPdf } = await import("@/components/price-evaluation/DownloadPriceEvalPdf");
      return buildPriceEvalPdf(queryClient, trpc, doc.num, opts);
    }
    case "gsr": {
      const { buildGsrPdf } = await import("@/components/gsr/DownloadGsrPdf");
      return plain(await buildGsrPdf(queryClient, trpc, doc.num, opts));
    }
  }
}

/** One of a PV's documents as bundle parts, built as its own download builds it. */
export async function bundlePart(
  queryClient: QueryClient,
  trpc: ReturnType<typeof useTRPC>,
  doc: ProcurementDoc,
  docsOf: DocsSource,
  errors: string[],
  skipped: string[],
): Promise<BundlePart[]> {
  if (doc.kind === "files") return [{ label: doc.label, attachments: doc.files }];
  const result = await buildProcurementDocPdf(queryClient, trpc, doc, docsOf);
  errors.push(...result.errors);
  skipped.push(...result.skipped);
  return [{ label: doc.label, blob: result.blob }];
}

/** The form's own page. */
export function procurementDocHref(doc: Pick<ProcurementFormDoc, "kind" | "num">): string {
  const num = encodeURIComponent(doc.num);
  switch (doc.kind) {
    case "assetCreation":
      return `/asset-creation/${num}`;
    case "priceEval":
      return `/price-evaluation/${num}`;
    case "gsr":
      return `/gsr/${num}`;
  }
}
