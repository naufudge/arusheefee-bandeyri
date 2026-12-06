import { z } from "zod";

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

export const updateStockItemSchema = z.object({ id: cuid, name, reorderLevel });

export const adjustStockSchema = z.object({
  id: cuid,
  counted: wholeNumber,
  date: z.coerce.date(),
  reason: z.string().trim().min(1, "Give a reason for the adjustment").max(500),
});

export const receiveStockSchema = z
  .object({
    procurementId: z.string().min(1),
    date: z.coerce.date(),
    reference: z.string().trim().max(200).optional().nullable(),
    lines: z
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
      .max(500),
  })
  .superRefine((v, ctx) => {
    v.lines.forEach((l, i) => {
      if (l.quantity > 0 && !l.stockItemId === !l.newItem) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["lines", i, "stockItemId"],
          message: "Pick a stock item or create a new one for each line received.",
        });
      }
    });
    if (!v.lines.some((l) => l.quantity > 0)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines"], message: "Enter a quantity received for at least one line." });
    }
  });

export type ReceiveStockInput = z.infer<typeof receiveStockSchema>;
