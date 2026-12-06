"use client";

import React from "react";
import Link from "next/link";
import { format } from "date-fns";
import { PackageCheck } from "lucide-react";
import { ReceiveStockDialog } from "@/components/stock/ReceiveStockDialog";
import { receivedPerLine } from "@/lib/procurement";
import type { ProcurementSummary } from "./types";

/**
 * A stock purchase's receipt stage: each requisition line with what's been
 * received into stock against it, the receipts so far, and (for staff with
 * the receive permission) Receive into stock.
 */
export function StockReceiptSection({ p, index, canReceive }: { p: ProcurementSummary; index: number; canReceive: boolean }) {
  const lines = p.gsrForm?.items ?? [];
  const got = receivedPerLine(lines, p.stockReceipts);
  return (
    <section className="rounded-md border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
        <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
        <PackageCheck className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Stock receipt</h2>
        {p.stockReceipts.length > 0 && (
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {p.stockReceipts.length}
          </span>
        )}
        {canReceive && lines.length > 0 && (
          <div className="ml-auto">
            <ReceiveStockDialog
              procurementId={p.id}
              lines={lines}
              receipts={p.stockReceipts}
              trigger={
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted"
                >
                  <PackageCheck className="size-3.5" />
                  Receive into stock
                </button>
              }
            />
          </div>
        )}
      </header>

      {lines.length === 0 ? (
        <p className="px-4 py-5 text-sm text-muted-foreground sm:px-5">
          Add the requisition (GSR form) first: stock is received against its lines.
        </p>
      ) : (
        <>
          <ul className="divide-y">
            {lines.map((l, i) => {
              const done = got[i] >= l.requestedQty;
              return (
                <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm sm:px-5">
                  <span className="min-w-0 flex-1 truncate" title={l.particulars}>
                    {l.particulars}
                    {l.stockItemId && l.stockItemName && l.stockItemName !== l.particulars && (
                      <span className="ml-2 text-xs text-muted-foreground">→ {l.stockItemName}</span>
                    )}
                  </span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">
                    {got[i]} / {l.requestedQty}
                  </span>
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      done
                        ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-900/20 dark:text-emerald-300"
                        : got[i] > 0
                          ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-900/20 dark:text-amber-300"
                          : "border-border bg-muted/40 text-muted-foreground"
                    }`}
                  >
                    {done ? "Received" : got[i] > 0 ? "Part received" : "Awaiting delivery"}
                  </span>
                </li>
              );
            })}
          </ul>
          {p.stockReceipts.length > 0 && (
            <div className="border-t bg-muted/20 px-4 py-3 sm:px-5">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Receipts</div>
              <ul className="space-y-1">
                {p.stockReceipts.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-baseline gap-x-3 text-xs">
                    <span className="w-24 shrink-0 tabular-nums text-muted-foreground">{format(new Date(r.date), "d MMM yyyy")}</span>
                    <Link href={`/stock/${encodeURIComponent(r.stockItemId)}`} className="font-medium underline-offset-4 hover:underline">
                      {r.stockItemName}
                    </Link>
                    <span className="font-mono tabular-nums">+{r.quantity}</span>
                    {r.reference && <span className="text-muted-foreground">{r.reference}</span>}
                    {r.receivedBy && <span className="text-muted-foreground">by {r.receivedBy}</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
