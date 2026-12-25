import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";
import { RETURN_LINES_MAX } from "@/lib/stock";

const name = z.string().trim().min(1, "Enter the item name").max(200);
const wholeNumber = z.coerce.number().int("Use a whole number").min(0, "Can't be negative").max(10_000_000);
const reorderLevel = wholeNumber.nullable().optional();
const cuid = z.string().cuid();

export const stockItemIdSchema = z.object({ id: cuid });

export const createStockItemSchema = z.object({
  name,
  reorderLevel,
  // Counted on hand when the item is added; recorded as a stock count.
  openingQuantity: wholeNumber.optional(),
  date: z.coerce.date().optional(),
});

export const updateStockItemSchema = z.object({ id: cuid, name, reorderLevel, loadedAt: loadedAtSchema });

export const adjustStockSchema = z.object({
  id: cuid,
  counted: wholeNumber,
  date: z.coerce.date(),
  reason: z.string().trim().min(1, "Give a reason for the adjustment").max(500),
});

// Items handed back into stock, optionally against the issue GSR they came out on.
export const returnStockSchema = z.object({
  lines: z
    .array(z.object({ stockItemId: cuid, quantity: wholeNumber.min(1, "Return at least 1") }))
    .min(1, "Add an item to return.")
    .max(RETURN_LINES_MAX)
    .refine((lines) => new Set(lines.map((l) => l.stockItemId)).size === lines.length, "An item is listed twice."),
  // A day's grace for time zones.
  date: z.coerce.date().refine((d) => d.getTime() <= Date.now() + 86_400_000, "The return date can't be in the future."),
  returnedById: cuid,
  gsrFormId: cuid.nullable().optional(),
  note: z.string().trim().max(500).nullable().optional(),
});

// A stock purchase's GSR lines as received with its PO (procurement.receive).
export const receiptLinesSchema = z
  .array(
    z.object({
      gsrItemId: cuid,
      // An existing item, or a new one to create.
      stockItemId: cuid.nullable().optional(),
      newItem: z.object({ name, reorderLevel }).nullable().optional(),
      quantity: wholeNumber,
    }),
  )
  .min(1)
  .max(500)
  .superRefine((lines, ctx) => {
    lines.forEach((l, i) => {
      if (l.quantity > 0 && !l.stockItemId === !l.newItem) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [i, "stockItemId"],
          message: "Pick a stock item or create a new one for each line received.",
        });
      }
    });
    if (!lines.some((l) => l.quantity > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter a quantity received for at least one line." });
    }
  });
