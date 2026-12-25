import type { GsrStockPurpose, StockMovementKind } from "@prisma/client";

// Stock wording and status rules, shared by the server and the pages.

export type StockStatus = "ok" | "low" | "out";

/** Out at zero; low at or below the reorder level (when one is set). */
export function stockStatus(quantity: number, reorderLevel: number | null): StockStatus {
  if (quantity <= 0) return "out";
  if (reorderLevel != null && quantity <= reorderLevel) return "low";
  return "ok";
}

export const STOCK_STATUS_LABEL: Record<StockStatus, string> = {
  ok: "In stock",
  low: "Low stock",
  out: "Out of stock",
};

export const MOVEMENT_LABEL: Record<StockMovementKind, string> = {
  STOCK_COUNT: "Stock count",
  RECEIPT: "Receipt",
  ISSUE: "Issue",
  ISSUE_REVERSED: "Issue reversed",
  ADJUSTMENT: "Adjustment",
  RECEIPT_REVERSED: "Receipt reversed",
  RETURN: "Returned to stock",
};

/** Most item lines one return takes. */
export const RETURN_LINES_MAX = 200;

export const GSR_STOCK_PURPOSE_LABEL: Record<GsrStockPurpose, string> = {
  NONE: "Standard",
  ISSUE: "Issue from stock",
  PURCHASE: "Purchase for stock",
};

/**
 * The level meter's scale: twice the reorder level, or the quantity when
 * that's higher, so the reorder tick sits at the halfway mark until stock
 * runs well above it.
 */
export function meterScale(quantity: number, reorderLevel: number): number {
  return Math.max(reorderLevel * 2, quantity, 1);
}
