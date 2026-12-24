import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";

// Create Asset schema. Only assetNum / assetName / category are required; the
// rest are blank or "-" in much of the source register, so they're optional.
// `assetType` is optional/nullable because type-less subcategories have no
// leaf type (the subcategory is the leaf). category/subcategory/assetType are
// kept lenient (no taxonomy refine) so messy import rows warn rather than
// hard-reject.
const assetFieldsSchema = z.object({
  assetNum: z.string().min(1),
  SAPassetNum: z.string().optional().nullable(),
  assetName: z.string().min(1),
  modelNum: z.string().optional().nullable(),
  manufacturerId: z.string().optional().nullable(),
  classification: z.string().optional().nullable(),

  previousLocation: z.string().optional().nullable(),
  presentLocation: z.string().optional().nullable(),

  date: z.coerce.date().optional().nullable(),
  datePrecision: z.enum(["YEAR", "FULL"]).default("YEAR"),

  price: z.coerce.number().nonnegative().optional().nullable(),
  condition: z.string().optional().nullable(),

  category: z.string().min(1),
  subcategory: z.string().optional().nullable(),
  assetType: z.string().optional().nullable(),
});

export const createAssetSchema = assetFieldsSchema.extend({
  // Create it already linked to a procurement (from the procurement page).
  procurementId: z.string().min(1).optional().nullable(),
});

// Update mirrors create's fields. assetNum is the key and is not changed on
// update; the procurement link is managed from the procurement page.
export const updateAssetSchema = assetFieldsSchema.extend({ loadedAt: loadedAtSchema });

export const getAssetByNumSchema = z.object({
  assetNum: z.string().min(1),
});

export const deleteAssetSchema = z.object({
  assetNum: z.string().min(1),
});

// Input for suggesting the next running item number within a number prefix.
// The agency code is fixed server-side; the caller supplies the 2-digit year
// and the resolved category/subcategory/type (+ optional variant) numbers.
// `noType` flags a type-less subcategory (5-segment number), where `typeNum`
// is absent and the item directly follows the subcategory.
export const nextItemSchema = z.object({
  yy: z.string().regex(/^\d{2}$/),
  mainNum: z.coerce.number().int().nonnegative(),
  subNum: z.coerce.number().int().nonnegative(),
  typeNum: z.coerce.number().int().nonnegative().optional(),
  variantNum: z.coerce.number().int().nonnegative().optional().nullable(),
  noType: z.boolean().optional(),
});

export type CreateAssetInput = z.infer<typeof createAssetSchema>;
export type NextItemInput = z.infer<typeof nextItemSchema>;
export type UpdateAssetInput = z.infer<typeof updateAssetSchema>;
export type GetAssetByNumInput = z.infer<typeof getAssetByNumSchema>;
export type DeleteAssetInput = z.infer<typeof deleteAssetSchema>;
