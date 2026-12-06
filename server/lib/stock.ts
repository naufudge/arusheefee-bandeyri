import { TRPCError } from "@trpc/server";
import type { GsrStockPurpose, Prisma, StockMovementKind } from "@prisma/client";

// Stock: every change to an item's quantity goes through applyMovement, which
// writes the ledger row in the same transaction. Callers pass a transaction
// client so a GSR's completion and its stock issue succeed or fail together.

type Tx = Prisma.TransactionClient;

/** "A4 PAPER " → "A4 PAPER": a tidy display name. */
export const tidyStockName = (name: string) => name.replace(/\s+/g, " ").trim();

/** "A4 PAPER " and "a4 paper" → "a4 paper": two spellings can't become two items. */
export const stockNameKey = (name: string) => tidyStockName(name).toLowerCase();

export type MovementInput = {
  stockItemId: string;
  kind: StockMovementKind;
  /** Signed: positive in, negative out. */
  quantity: number;
  date: Date;
  reference?: string | null;
  note?: string | null;
  gsrFormId?: string | null;
  procurementId?: string | null;
  actorId?: string | null;
};

/** Moves stock in or out. Out-movements never take an item below zero. */
export async function applyMovement(tx: Tx, m: MovementInput) {
  if (!Number.isInteger(m.quantity) || m.quantity === 0) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "A stock movement needs a whole, non-zero quantity." });
  }
  if (m.quantity < 0) {
    const need = -m.quantity;
    // Conditional, so two issues at once can't both take the last units.
    const { count } = await tx.stockItem.updateMany({
      where: { id: m.stockItemId, quantity: { gte: need } },
      data: { quantity: { decrement: need } },
    });
    if (count === 0) {
      const item = await tx.stockItem.findUnique({ where: { id: m.stockItemId }, select: { name: true, quantity: true } });
      throw new TRPCError({
        code: "BAD_REQUEST",
        message: item
          ? `Only ${item.quantity} ${item.name} in stock; ${need} needed.`
          : "That stock item no longer exists.",
      });
    }
  } else {
    await tx.stockItem.update({ where: { id: m.stockItemId }, data: { quantity: { increment: m.quantity } } });
  }
  await tx.stockMovement.create({
    data: {
      stockItemId: m.stockItemId,
      kind: m.kind,
      quantity: m.quantity,
      date: m.date,
      reference: m.reference ?? null,
      note: m.note ?? null,
      gsrFormId: m.gsrFormId ?? null,
      procurementId: m.procurementId ?? null,
      createdById: m.actorId ?? null,
    },
  });
}

type GsrForStock = {
  id: string;
  gsrFormNum: string;
  stockPurpose: GsrStockPurpose;
  items: { stockItemId: string | null; requestedQty: number; issuedQty: number | null }[];
};

/** Quantity each stock item gives out on an Issue from stock GSR (issued, else requested). */
export function gsrIssueQuantities(gsr: Pick<GsrForStock, "stockPurpose" | "items">): Map<string, number> {
  const out = new Map<string, number>();
  if (gsr.stockPurpose !== "ISSUE") return out;
  for (const it of gsr.items) {
    const qty = it.issuedQty ?? it.requestedQty;
    if (it.stockItemId && qty > 0) out.set(it.stockItemId, (out.get(it.stockItemId) ?? 0) + qty);
  }
  return out;
}

/** Takes an Issue from stock GSR's lines out of stock, when the form completes. */
export async function issueGsrStock(tx: Tx, gsr: GsrForStock, actorId: string) {
  const date = new Date();
  for (const [stockItemId, qty] of gsrIssueQuantities(gsr)) {
    await applyMovement(tx, {
      stockItemId,
      kind: "ISSUE",
      quantity: -qty,
      date,
      reference: `GSR ${gsr.gsrFormNum}`,
      gsrFormId: gsr.id,
      actorId,
    });
  }
}

/** Returns whatever a GSR took out of stock (e.g. before it's deleted). */
export async function reverseGsrStock(tx: Tx, gsr: Pick<GsrForStock, "id" | "gsrFormNum">, actorId: string, note: string) {
  const net = await tx.stockMovement.groupBy({
    by: ["stockItemId"],
    where: { gsrFormId: gsr.id, kind: { in: ["ISSUE", "ISSUE_REVERSED"] } },
    _sum: { quantity: true },
  });
  const date = new Date();
  for (const row of net) {
    const out = -(row._sum.quantity ?? 0);
    if (out > 0) {
      await applyMovement(tx, {
        stockItemId: row.stockItemId,
        kind: "ISSUE_REVERSED",
        quantity: out,
        date,
        reference: `GSR ${gsr.gsrFormNum}`,
        note,
        gsrFormId: gsr.id,
        actorId,
      });
    }
  }
}
