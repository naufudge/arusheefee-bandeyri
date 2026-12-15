import type { QueryClient } from "@tanstack/react-query";
import type { inferRouterOutputs } from "@trpc/server";
import type { useTRPC } from "@/lib/trpc";
import type { BundleResult } from "@/lib/pdf-bundle";
import type { AppRouter } from "@/server/routers/_app";

/** One of a PV's procurement documents, in print order (server/lib/procurement.ts pvBundleDocs). */
export type ProcurementDoc = NonNullable<inferRouterOutputs<AppRouter>["pv"]["referenceDocs"]>["docs"][number];
export type ProcurementFormDoc = Exclude<ProcurementDoc, { kind: "files" }>;

/**
 * A procurement form's PDF, exactly as its own download builds it (the price
 * evaluation with its quotations). Shared by the PV's bundled download and its
 * document viewer.
 */
export async function buildProcurementDocPdf(
  queryClient: QueryClient,
  trpc: ReturnType<typeof useTRPC>,
  doc: Pick<ProcurementFormDoc, "kind" | "num">,
): Promise<BundleResult> {
  const plain = (blob: Blob): BundleResult => ({ blob, errors: [], skipped: [] });
  switch (doc.kind) {
    case "cea": {
      const { buildCeaPdf } = await import("@/components/cea/DownloadCeaPdf");
      return plain(await buildCeaPdf(queryClient, trpc, doc.num));
    }
    case "assetCreation": {
      const { buildAssetCreationPdf } = await import("@/components/asset-creation/DownloadAssetCreationPdf");
      return plain((await buildAssetCreationPdf(queryClient, trpc, doc.num)).blob);
    }
    case "priceEval": {
      const { buildPriceEvalPdf } = await import("@/components/price-evaluation/DownloadPriceEvalPdf");
      return buildPriceEvalPdf(queryClient, trpc, doc.num);
    }
    case "gsr": {
      const { buildGsrPdf } = await import("@/components/gsr/DownloadGsrPdf");
      return plain(await buildGsrPdf(queryClient, trpc, doc.num));
    }
  }
}

/** The form's own page. */
export function procurementDocHref(doc: Pick<ProcurementFormDoc, "kind" | "num">): string {
  const num = encodeURIComponent(doc.num);
  switch (doc.kind) {
    case "cea":
      return `/cea/${num}`;
    case "assetCreation":
      return `/asset-creation/${num}`;
    case "priceEval":
      return `/price-evaluation/${num}`;
    case "gsr":
      return `/gsr/${num}`;
  }
}
