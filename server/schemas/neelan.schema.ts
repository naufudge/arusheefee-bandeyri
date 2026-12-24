import { z } from "zod";
import { NEELAN_NUM_FORMAT } from "@/lib/neelan";
import { loadedAtSchema } from "../lib/edit-guard";

const text = (max: number) => z.string().trim().max(max).optional().nullable();
const staffId = z.string().cuid();

// One asset on the form. The printed columns come from the asset itself.
export const neelanItemSchema = z.object({
  assetId: z.string().min(1).max(100),
  nameDv: z.string().trim().max(300),
  reason: z.string().trim().max(1000),
});

const neelanFields = {
  kind: z.enum(["NEELAN", "DISPOSAL"]),
  lotNumber: text(100),
  feNameEn: text(200),
  feNameDv: text(200),
  feDesignationEn: text(200),
  feDesignationDv: text(200),
  preparedById: staffId,
  checkedById: staffId.optional().nullable(),
  sentById: staffId.optional().nullable(),
  items: z
    .array(neelanItemSchema)
    .min(1, "Add at least one asset.")
    .max(500)
    .refine((items) => new Set(items.map((i) => i.assetId)).size === items.length, {
      message: "An asset is listed twice.",
    }),
};

export const createNeelanSchema = z.object({
  num: z.string().trim().regex(NEELAN_NUM_FORMAT, "Use the format NL-2026-1"),
  ...neelanFields,
});

// The number identifies the record and can't be changed on edit.
export const updateNeelanSchema = z.object({
  num: z.string().min(1).max(50),
  loadedAt: loadedAtSchema,
  ...neelanFields,
});

export const neelanByNumSchema = z.object({ num: z.string().min(1).max(50) });

export const nextNeelanNumSchema = z.object({ year: z.number().int().min(2000).max(2100) });

export const neelanCommentSchema = z.object({
  num: z.string().min(1).max(50),
  comment: z.string().trim().max(1000).optional(),
});

export const neelanLotNumberSchema = z.object({
  num: z.string().min(1).max(50),
  lotNumber: z.string().trim().max(100),
});

export type CreateNeelanInput = z.infer<typeof createNeelanSchema>;
