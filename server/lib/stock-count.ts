import ExcelJS from "exceljs";
import type { PrismaClient } from "@prisma/client";
import { cellToNumber, cellToString } from "@/lib/excel";
import { applyMovement, stockNameKey, tidyStockName } from "./stock";

// A stock count sheet ("Item Name | Quantity", as the staff who manage stock keep it):
// read it, compare it with the register, and record the differences.

type Db = PrismaClient;

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const NAME_HEADERS = ["item name", "item", "name", "description"];
const QTY_HEADERS = ["quantity", "qty", "counted", "quantity counted", "count"];

export type CountRow = { row: number; name: string; key: string; counted: number };
export type CountInvalid = { row: number; name: string; error: string };

/** The counted rows, found by header text in the first five rows. */
export function readCountSheet(
  ws: ExcelJS.Worksheet,
): { ok: true; rows: CountRow[]; invalid: CountInvalid[] } | { ok: false; error: string } {
  let nameCol: number | null = null;
  let qtyCol: number | null = null;
  let headerRow = 0;
  for (let r = 1; r <= Math.min(5, ws.rowCount) && (nameCol === null || qtyCol === null); r++) {
    ws.getRow(r).eachCell((cell, c) => {
      const text = norm(cellToString(cell.value));
      if (nameCol === null && NAME_HEADERS.includes(text)) {
        nameCol = c;
        headerRow = Math.max(headerRow, r);
      } else if (qtyCol === null && QTY_HEADERS.includes(text)) {
        qtyCol = c;
        headerRow = Math.max(headerRow, r);
      }
    });
  }
  if (nameCol === null || qtyCol === null) {
    return {
      ok: false,
      error: `This sheet isn't a stock count: it needs "Item Name" and "Quantity" columns in its first rows.`,
    };
  }

  const rows: CountRow[] = [];
  const invalid: CountInvalid[] = [];
  const seen = new Map<string, number>();
  ws.eachRow((row, r) => {
    if (r <= headerRow) return;
    const name = tidyStockName(cellToString(row.getCell(nameCol!).value));
    if (!name) return;
    const raw = row.getCell(qtyCol!).value;
    const text = cellToString(raw).trim();
    const qty = cellToNumber(raw);
    if (text === "") return void invalid.push({ row: r, name, error: "No quantity counted" });
    if (qty === null) return void invalid.push({ row: r, name, error: `Quantity "${text}" isn't a number` });
    if (!Number.isInteger(qty) || qty < 0) {
      return void invalid.push({ row: r, name, error: "Quantity must be a whole number, 0 or more" });
    }
    const key = stockNameKey(name);
    const first = seen.get(key);
    if (first !== undefined) return void invalid.push({ row: r, name, error: `Already counted on row ${first}` });
    seen.set(key, r);
    rows.push({ row: r, name, key, counted: qty });
  });
  return { ok: true, rows, invalid };
}

export type CountPreview = {
  changed: { id: string; name: string; system: number; counted: number; diff: number }[];
  created: { name: string; counted: number }[];
  unchanged: number;
  /** Items in the register the sheet doesn't mention; they're left as they are. */
  notCounted: { id: string; name: string; quantity: number }[];
};

export async function previewCount(db: Db, rows: CountRow[]): Promise<CountPreview> {
  const items = await db.stockItem.findMany({ select: { id: true, name: true, nameKey: true, quantity: true } });
  const byKey = new Map(items.map((i) => [i.nameKey, i]));
  const counted = new Set(rows.map((r) => r.key));
  const out: CountPreview = { changed: [], created: [], unchanged: 0, notCounted: [] };
  for (const r of rows) {
    const item = byKey.get(r.key);
    if (!item) out.created.push({ name: r.name, counted: r.counted });
    else if (item.quantity === r.counted) out.unchanged += 1;
    else out.changed.push({ id: item.id, name: item.name, system: item.quantity, counted: r.counted, diff: r.counted - item.quantity });
  }
  out.notCounted = items.filter((i) => !counted.has(i.nameKey)).map(({ id, name, quantity }) => ({ id, name, quantity }));
  return out;
}

export type CountResult = { created: number; adjusted: number; unchanged: number; failed: { name: string; error: string }[] };

/**
 * Records the count as at `date`: each item is set to its counted quantity
 * (the difference is a stock count movement), and new names become items.
 * One transaction per item, so one bad row doesn't undo the rest.
 */
export async function commitCount(db: Db, rows: CountRow[], date: Date, actorId: string): Promise<CountResult> {
  const result: CountResult = { created: 0, adjusted: 0, unchanged: 0, failed: [] };
  for (const r of rows) {
    try {
      const outcome = await db.$transaction(async (tx) => {
        const item = await tx.stockItem.findUnique({ where: { nameKey: r.key }, select: { id: true, quantity: true } });
        if (!item) {
          const created = await tx.stockItem.create({ data: { name: r.name, nameKey: r.key }, select: { id: true } });
          if (r.counted > 0) {
            await applyMovement(tx, { stockItemId: created.id, kind: "STOCK_COUNT", quantity: r.counted, date, note: "Stock count", actorId });
          }
          return "created" as const;
        }
        const diff = r.counted - item.quantity;
        if (diff === 0) return "unchanged" as const;
        await applyMovement(tx, { stockItemId: item.id, kind: "STOCK_COUNT", quantity: diff, date, note: "Stock count", actorId });
        return "adjusted" as const;
      });
      result[outcome] += 1;
    } catch (e) {
      result.failed.push({ name: r.name, error: e instanceof Error ? e.message : "Unknown error" });
    }
  }
  return result;
}

/** The register as a count sheet: the first two columns import back. */
export async function buildStockWorkbook(db: Db): Promise<ExcelJS.Workbook> {
  const items = await db.stockItem.findMany({ orderBy: { name: "asc" }, select: { name: true, quantity: true, reorderLevel: true } });
  const wb = new ExcelJS.Workbook();
  wb.creator = "Archiva";
  wb.created = new Date();
  const ws = wb.addWorksheet("Sheet1");
  ws.columns = [
    { header: "Item Name", key: "name", width: 40 },
    { header: "Quantity", key: "quantity", width: 12 },
    { header: "Reorder level", key: "reorderLevel", width: 14 },
  ];
  ws.getRow(1).font = { bold: true };
  for (const it of items) ws.addRow({ name: it.name, quantity: it.quantity, reorderLevel: it.reorderLevel ?? "" });
  return wb;
}
