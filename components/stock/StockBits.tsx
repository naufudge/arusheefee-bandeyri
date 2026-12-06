import React from "react";
import { cn } from "@/lib/utils";
import { STOCK_STATUS_LABEL, meterScale, stockStatus, type StockStatus } from "@/lib/stock";

const PILL: Record<StockStatus, string> = {
  ok: "border-border bg-muted/40 text-muted-foreground",
  low: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300",
  out: "border-red-200 bg-red-50 text-red-700 dark:border-red-800/60 dark:bg-red-900/20 dark:text-red-300",
};

export function StockStatusPill({ quantity, reorderLevel, className }: { quantity: number; reorderLevel: number | null; className?: string }) {
  const status = stockStatus(quantity, reorderLevel);
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium", PILL[status], className)}>
      {STOCK_STATUS_LABEL[status]}
    </span>
  );
}

/**
 * On hand against the reorder level: the bar fills with the quantity and a
 * tick marks the reorder level. Neutral above it, amber at or below, an
 * empty red outline at zero. Without a reorder level there's nothing to
 * measure against, so it says so.
 */
export function StockLevelMeter({ quantity, reorderLevel, className }: { quantity: number; reorderLevel: number | null; className?: string }) {
  if (reorderLevel == null) {
    return <span className={cn("text-[11px] text-muted-foreground", className)}>No reorder level</span>;
  }
  const status = stockStatus(quantity, reorderLevel);
  const scale = meterScale(quantity, reorderLevel);
  const fill = Math.min(1, quantity / scale);
  const tick = Math.min(1, reorderLevel / scale);
  return (
    <span
      role="img"
      aria-label={`${quantity} on hand, reorder level ${reorderLevel}`}
      className={cn("relative block h-1.5 w-full", className)}
    >
      <span
        className={cn(
          "absolute inset-0 overflow-hidden rounded-full",
          status === "out" ? "border border-red-500/70" : "bg-muted",
        )}
      >
        <span
          className={cn("absolute inset-y-0 left-0 rounded-full", status === "low" ? "bg-amber-500" : "bg-foreground/70")}
          style={{ width: `${fill * 100}%` }}
        />
      </span>
      {/* The reorder level, standing just proud of the track. */}
      <span aria-hidden className="absolute -inset-y-1 w-px bg-foreground" style={{ left: `calc(${tick * 100}% - 0.5px)` }} />
    </span>
  );
}
