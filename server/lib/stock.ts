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

/** A stock purchase's GSR line as received: into an existing item, or a new one. */
export type ReceiptLine = {
  gsrItemId: string;
  stockItemId?: string | null;
  newItem?: { name: string; reorderLevel?: number | null } | null;
  quantity: number;
};

/**
 * Receives a stock purchase's delivered GSR lines into stock (its PO being
 * received), creating any new items and remembering each line's item.
 * Returns how many lines were received.
 */
export async function receiveIntoStock(
  tx: Tx,
  r: { procurementId: string; lines: ReceiptLine[]; date: Date; reference: string; actorId: string },
): Promise<number> {
  let received = 0;
  for (const line of r.lines) {
    if (line.quantity === 0) continue;
    let stockItemId = line.stockItemId ?? null;
    if (!stockItemId && line.newItem) {
      // An item of that name already in stock is used rather than duplicated.
      const name = tidyStockName(line.newItem.name);
      const existing = await tx.stockItem.findUnique({ where: { nameKey: stockNameKey(name) }, select: { id: true } });
      stockItemId =
        existing?.id ??
        (
          await tx.stockItem.create({
            data: { name, nameKey: stockNameKey(name), reorderLevel: line.newItem.reorderLevel ?? null },
            select: { id: true },
          })
        ).id;
    } else if (stockItemId && !(await tx.stockItem.findUnique({ where: { id: stockItemId }, select: { id: true } }))) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "A picked stock item no longer exists. Reload and try again." });
    }
    if (!stockItemId) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Pick a stock item or create a new one for each line received." });
    }
    await applyMovement(tx, {
      stockItemId,
      kind: "RECEIPT",
      quantity: line.quantity,
      date: r.date,
      reference: r.reference,
      procurementId: r.procurementId,
      actorId: r.actorId,
    });
    await tx.gSRItem.update({ where: { id: line.gsrItemId }, data: { stockItemId } });
    received += 1;
  }
  return received;
}

/**
 * Takes back what a procurement's PO receipt put into stock (the receipt
 * undone). Fails, changing nothing, if some of it has been issued since.
 */
export async function reverseProcurementReceipts(
  tx: Tx,
  r: { procurementId: string; reference: string; note: string; actorId: string },
) {
  const net = await tx.stockMovement.groupBy({
    by: ["stockItemId"],
    where: { procurementId: r.procurementId, kind: { in: ["RECEIPT", "RECEIPT_REVERSED"] } },
    _sum: { quantity: true },
  });
  const date = new Date();
  for (const row of net) {
    const got = row._sum.quantity ?? 0;
    if (got > 0) {
      await applyMovement(tx, {
        stockItemId: row.stockItemId,
        kind: "RECEIPT_REVERSED",
        quantity: -got,
        date,
        reference: r.reference,
        note: r.note,
        procurementId: r.procurementId,
        actorId: r.actorId,
      });
    }
  }
}
