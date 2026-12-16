/**
 * Whose reference documents are being opened: a saved PV's, or a payment
 * request's while its PV is being created (a received PO's procurement, by
 * id or PO number, or a requested recurring payment period). The server
 * opens a document through it only if it's in that source's list
 * (server/lib/procurement.ts sourceScope).
 */
export type DocsSource =
  | { pvNum: string }
  | { procurementId: string }
  | { poNum: string }
  | { periodId: string };

/** What a group of files in a source's documents is. */
export type BundleFileGroup = "invoice" | "po" | "signedCea" | "bandeyriGsr" | "memo" | "agreement";

/**
 * The files a PV is written from: all a payment request opens, and all the
 * PV create/edit pages show.
 */
export const INVOICE_AND_PO: readonly BundleFileGroup[] = ["invoice", "po"];

/** The query parameter each source travels as on attachment links. */
export const DOCS_SOURCE_PARAM = {
  pvNum: "pv",
  procurementId: "procurement",
  poNum: "po",
  periodId: "period",
} as const;

/** "pv=2026-001" — the source as a query string. */
export function docsSourceQuery(source: DocsSource): string {
  const [key, value] = Object.entries(source)[0] as [keyof typeof DOCS_SOURCE_PARAM, string];
  return `${DOCS_SOURCE_PARAM[key]}=${encodeURIComponent(value)}`;
}

/** An attachment's download URL, opened through a source when given. */
export const attachmentUrl = (id: number, source?: DocsSource) =>
  `/api/attachment/${id}${source ? `?${docsSourceQuery(source)}` : ""}`;
