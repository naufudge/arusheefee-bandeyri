// Procurements — shared by the server, the register and the detail page.
//
// A procurement groups one purchase's documents. Each document type is a
// stage below, in the order the purchase goes through them; a future module
// (capital expenditure authorization, …) joins by adding a `procurementId`
// to its table and an entry here.

export const PROCUREMENT_STAGES = [
  {
    key: "gsr",
    label: "Requisition",
    doc: "GSR form",
    multiple: false,
    assetOnly: false,
    stockOnly: false,
  },
  {
    key: "priceEvaluation",
    label: "Price evaluation",
    doc: "Price evaluation",
    multiple: false,
    assetOnly: false,
    stockOnly: false,
  },
  {
    key: "assetCreation",
    label: "Asset creation",
    doc: "Asset creation form",
    multiple: true,
    // Only when the purchase is an asset.
    assetOnly: true,
    stockOnly: false,
  },
  {
    key: "cea",
    label: "Capital expenditure",
    doc: "CEA form",
    multiple: false,
    assetOnly: true,
    stockOnly: false,
  },
  {
    key: "asset",
    label: "Asset registration",
    doc: "Asset",
    multiple: true,
    assetOnly: true,
    stockOnly: false,
  },
  {
    // Only for a purchase for stock. Receipts are recorded on the
    // procurement, not linked like the other documents.
    key: "stockReceipt",
    label: "Stock receipt",
    doc: "Stock receipt",
    multiple: true,
    assetOnly: false,
    stockOnly: true,
  },
  {
    key: "pv",
    label: "Payment",
    doc: "Payment voucher",
    multiple: true,
    assetOnly: false,
    stockOnly: false,
  },
] as const;

export type ProcurementStageKey = (typeof PROCUREMENT_STAGES)[number]["key"];
export type ProcurementStage = (typeof PROCUREMENT_STAGES)[number];

/** Document types that can be linked to a procurement (every stage but stock receipts). */
export type ProcurementDocType = Exclude<ProcurementStageKey, "stockReceipt">;
export const PROCUREMENT_DOC_TYPES = PROCUREMENT_STAGES.map((s) => s.key).filter(
  (k): k is ProcurementDocType => k !== "stockReceipt",
) as [ProcurementDocType, ...ProcurementDocType[]];

/** The stages a procurement goes through: asset or stock ones only for that kind of purchase. */
export const visibleStages = (isAsset: boolean, isStock = false): ProcurementStage[] =>
  PROCUREMENT_STAGES.filter((s) => (isAsset || !s.assetOnly) && (isStock || !s.stockOnly));

export const isAssetOnlyStage = (key: ProcurementStageKey) =>
  PROCUREMENT_STAGES.some((s) => s.key === key && s.assetOnly);

export type StageState = "empty" | "in-progress" | "done";

/** A GSR line of a stock purchase, and what's been received into stock for it. */
export type StockLineLike = { stockItemId: string | null; requestedQty: number };
export type StockReceiptLike = { stockItemId: string; quantity: number };

/**
 * Received per GSR line: receipts are by stock item, so each item's total
 * is shared out across the lines mapped to it, in order.
 */
export function receivedPerLine(lines: StockLineLike[], receipts: StockReceiptLike[]): number[] {
  const left = new Map<string, number>();
  for (const r of receipts) left.set(r.stockItemId, (left.get(r.stockItemId) ?? 0) + r.quantity);
  return lines.map((l) => {
    if (!l.stockItemId) return 0;
    const avail = left.get(l.stockItemId) ?? 0;
    const take = Math.min(avail, l.requestedQty);
    left.set(l.stockItemId, avail - take);
    return take;
  });
}

/** Every GSR line received in full: done; some received: in progress. */
export function stockReceiptState(lines: StockLineLike[], receipts: StockReceiptLike[]): StageState {
  if (receipts.length === 0) return "empty";
  const got = receivedPerLine(lines, receipts);
  return lines.length > 0 && lines.every((l, i) => got[i] >= l.requestedQty) ? "done" : "in-progress";
}

/** The bits of each linked document that progress depends on. */
export interface ProcurementDocsLike {
  isAsset: boolean;
  isStock: boolean;
  gsrForm: { status: string; items: StockLineLike[] } | null;
  priceEvaluation: { status: string } | null;
  assetCreations: { status: string }[];
  capitalExpenditure: { status: string } | null;
  assets: unknown[];
  stockReceipts: StockReceiptLike[];
  pvs: { status: string }[];
}

export interface ProcurementProgress {
  stages: Record<ProcurementStageKey, StageState>;
  /** The stages shown for this procurement, in order. */
  stageKeys: ProcurementStageKey[];
  /** Fully completed once a linked PV is posted. */
  completed: boolean;
  /** The furthest shown stage that has a document, or null if none yet. */
  currentStage: ProcurementStageKey | null;
}

export function procurementProgress(p: ProcurementDocsLike): ProcurementProgress {
  const gsr: StageState = !p.gsrForm
    ? "empty"
    : // Authorised (receipt pending) or completed counts as done.
      p.gsrForm.status === "PENDING_RECEIPT" || p.gsrForm.status === "COMPLETED"
      ? "done"
      : "in-progress";
  const priceEvaluation: StageState = !p.priceEvaluation
    ? "empty"
    : p.priceEvaluation.status === "APPROVED"
      ? "done"
      : "in-progress";
  const assetCreation: StageState =
    p.assetCreations.length === 0
      ? "empty"
      : p.assetCreations.every((x) => x.status === "COMPLETED")
        ? "done"
        : "in-progress";
  const cea: StageState = !p.capitalExpenditure
    ? "empty"
    : p.capitalExpenditure.status === "SIGNED"
      ? "done"
      : "in-progress";
  const asset: StageState = p.assets.length > 0 ? "done" : "empty";
  const stockReceipt: StageState = stockReceiptState(p.gsrForm?.items ?? [], p.stockReceipts);
  const pv: StageState =
    p.pvs.length === 0 ? "empty" : p.pvs.some((x) => x.status === "POSTED") ? "done" : "in-progress";

  const stages = { gsr, priceEvaluation, assetCreation, cea, asset, stockReceipt, pv };
  const stageKeys = visibleStages(p.isAsset, p.isStock).map((s) => s.key);
  const currentStage = [...stageKeys].reverse().find((k) => stages[k] !== "empty") ?? null;

  return { stages, stageKeys, completed: pv === "done", currentStage };
}

/** "Completed", "Ongoing · Price evaluation" or "Not started". */
export function procurementStatusLabel(progress: ProcurementProgress): string {
  if (progress.completed) return "Completed";
  if (!progress.currentStage) return "Not started";
  const stage = PROCUREMENT_STAGES.find((s) => s.key === progress.currentStage);
  return `Ongoing · ${stage?.label ?? ""}`;
}
