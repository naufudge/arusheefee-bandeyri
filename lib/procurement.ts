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
  },
  {
    key: "priceEvaluation",
    label: "Price evaluation",
    doc: "Price evaluation",
    multiple: false,
    assetOnly: false,
  },
  {
    // Recorded on the procurement: the approval document from the Finance
    // Ministry's Bandeyri system (not this app). Done once it's uploaded.
    key: "bandeyriGsr",
    label: "Bandeyri GSR approval",
    doc: "Bandeyri GSR approval",
    multiple: false,
    assetOnly: false,
  },
  {
    key: "assetCreation",
    label: "Asset creation",
    doc: "Asset creation form",
    multiple: true,
    // Only when the purchase is an asset.
    assetOnly: true,
  },
  {
    key: "cea",
    label: "Capital expenditure",
    doc: "CEA form",
    multiple: false,
    assetOnly: true,
  },
  {
    // Recorded on the procurement, not linked like the other documents:
    // the PO number, the PO and invoice files, and the receipt.
    key: "purchaseOrder",
    label: "Purchase order",
    doc: "Purchase order",
    multiple: false,
    assetOnly: false,
  },
  {
    key: "asset",
    label: "Asset registration",
    doc: "Asset",
    multiple: true,
    assetOnly: true,
  },
  {
    key: "pv",
    label: "Payment",
    doc: "Payment voucher",
    multiple: true,
    assetOnly: false,
  },
] as const;

export type ProcurementStageKey = (typeof PROCUREMENT_STAGES)[number]["key"];
export type ProcurementStage = (typeof PROCUREMENT_STAGES)[number];

/** Stages recorded on the procurement itself rather than linked documents. */
const RECORDED_STAGES = ["bandeyriGsr", "purchaseOrder"] as const;

/** Document types that can be linked to a procurement (every stage but the recorded ones). */
export type ProcurementDocType = Exclude<ProcurementStageKey, (typeof RECORDED_STAGES)[number]>;
export const PROCUREMENT_DOC_TYPES = PROCUREMENT_STAGES.map((s) => s.key).filter(
  (k): k is ProcurementDocType => !(RECORDED_STAGES as readonly string[]).includes(k),
) as [ProcurementDocType, ...ProcurementDocType[]];

/** The stages a procurement goes through: asset ones only for an asset purchase. */
export const visibleStages = (isAsset: boolean): ProcurementStage[] =>
  PROCUREMENT_STAGES.filter((s) => isAsset || !s.assetOnly);

export const isAssetOnlyStage = (key: ProcurementStageKey) =>
  PROCUREMENT_STAGES.some((s) => s.key === key && s.assetOnly);

export type StageState = "empty" | "in-progress" | "done";

/** A GSR line of a stock purchase, and what's been received into stock for it. */
export type StockLineLike = { stockItemId: string | null; requestedQty: number };
/** A receipt movement: negative when a receipt was undone. */
export type StockReceiptLike = { stockItemId: string; quantity: number };

/**
 * Received per GSR line: receipts are by stock item, so each item's net
 * total is shared out across the lines mapped to it, in order.
 */
export function receivedPerLine(lines: StockLineLike[], receipts: StockReceiptLike[]): number[] {
  const left = new Map<string, number>();
  for (const r of receipts) left.set(r.stockItemId, (left.get(r.stockItemId) ?? 0) + r.quantity);
  return lines.map((l) => {
    if (!l.stockItemId) return 0;
    const avail = Math.max(0, left.get(l.stockItemId) ?? 0);
    const take = Math.min(avail, l.requestedQty);
    left.set(l.stockItemId, avail - take);
    return take;
  });
}

/** The purchase order's files: Attachments of these types on the procurement's id. */
export const PO_FILE_TYPES = { po: "procurement_po", invoice: "procurement_invoice" } as const;
export type PoFileType = (typeof PO_FILE_TYPES)[keyof typeof PO_FILE_TYPES];

/** The Bandeyri GSR approval document(s): Attachments on the procurement's id. */
export const BANDEYRI_GSR_FILE_TYPE = "procurement_bandeyri_gsr";
/** A CEA's final copy, signed on paper: Attachments on the CEA's id. */
export const CEA_SIGNED_FILE_TYPE = "cea_signed";

/**
 * A payment request (a received procurement PO, or a recurring payment's
 * period): open until a PV joins, unless closed.
 */
export type PaymentRequestState = "open" | "closed" | "paid" | null;

export function paymentRequestState(p: {
  requestedAt: Date | string | null;
  closedAt: Date | string | null;
  pvCount: number;
}): PaymentRequestState {
  if (!p.requestedAt) return null;
  if (p.pvCount > 0) return "paid";
  return p.closedAt ? "closed" : "open";
}

/** The bits of each linked document that progress depends on. */
export interface ProcurementDocsLike {
  isAsset: boolean;
  gsrForm: { status: string } | null;
  priceEvaluation: { status: string } | null;
  assetCreations: { status: string }[];
  capitalExpenditure: { status: string } | null;
  poNum: string | null;
  poReceivedAt: Date | string | null;
  bandeyriGsrApprovedAt: Date | string | null;
  assets: unknown[];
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
  const bandeyriGsr: StageState = p.bandeyriGsrApprovedAt ? "done" : "empty";
  // Done only once the final signed copy is uploaded.
  const cea: StageState = !p.capitalExpenditure
    ? "empty"
    : p.capitalExpenditure.status === "COMPLETED"
      ? "done"
      : "in-progress";
  const purchaseOrder: StageState = p.poReceivedAt ? "done" : p.poNum ? "in-progress" : "empty";
  const asset: StageState = p.assets.length > 0 ? "done" : "empty";
  const pv: StageState =
    p.pvs.length === 0 ? "empty" : p.pvs.some((x) => x.status === "POSTED") ? "done" : "in-progress";

  const stages = { gsr, priceEvaluation, bandeyriGsr, assetCreation, cea, purchaseOrder, asset, pv };
  const stageKeys = visibleStages(p.isAsset).map((s) => s.key);
  const currentStage = [...stageKeys].reverse().find((k) => stages[k] !== "empty") ?? null;

  return { stages, stageKeys, completed: pv === "done", currentStage };
}

/**
 * The stages being worked on, which the detail page opens: any in progress
 * and a requested payment; if there are none, the one after the furthest
 * reached (a stage skipped on the way isn't what's current).
 */
export function ongoingStages(progress: ProcurementProgress, paymentRequested: boolean): ProcurementStageKey[] {
  const { stages, stageKeys, currentStage, completed } = progress;
  const active = stageKeys.filter((k) => stages[k] === "in-progress" || (k === "pv" && paymentRequested));
  if (active.length > 0 || completed) return active;
  const next = stageKeys[currentStage ? stageKeys.indexOf(currentStage) + 1 : 0];
  return next ? [next] : [];
}

/** "Completed", "Ongoing · Price evaluation" or "Not started". */
export function procurementStatusLabel(progress: ProcurementProgress): string {
  if (progress.completed) return "Completed";
  if (!progress.currentStage) return "Not started";
  const stage = PROCUREMENT_STAGES.find((s) => s.key === progress.currentStage);
  return `Ongoing · ${stage?.label ?? ""}`;
}
