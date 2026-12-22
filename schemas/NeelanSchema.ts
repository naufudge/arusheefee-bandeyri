import { z } from "zod";
import { NEELAN_NUM_FORMAT } from "@/lib/neelan";

// One asset on the form. Besides what's saved (asset, Dhivehi name, reason)
// it carries what the form shows about the asset.
export const NeelanItemFormSchema = z.object({
  assetId: z.string().min(1),
  assetNum: z.string(),
  assetName: z.string(),
  value: z.number().nullable(),
  usageDv: z.string(),
  sapNo: z.string(),
  assetCode: z.string(),
  photoCount: z.number(),
  // May be saved blank on a draft; sending needs them.
  nameDv: z.string().max(300),
  reason: z.string().max(1000),
});

export const NeelanFormSchema = z.object({
  num: z.string().trim().regex(NEELAN_NUM_FORMAT, "Use the format NL-2026-1"),
  kind: z.enum(["NEELAN", "DISPOSAL"]),
  lotNumber: z.string().max(100),
  feNameEn: z.string().max(200),
  feNameDv: z.string().max(200),
  feDesignationEn: z.string().max(200),
  feDesignationDv: z.string().max(200),
  preparedById: z.string().min(1, "Choose who prepares the form"),
  /** Staff id; "" = none chosen yet. */
  checkedById: z.string(),
  sentById: z.string(),
  items: z.array(NeelanItemFormSchema).min(1, "Add at least one asset"),
});

export type NeelanFormValues = z.infer<typeof NeelanFormSchema>;
export type NeelanItemFormValues = z.infer<typeof NeelanItemFormSchema>;
