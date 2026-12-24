import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";
import { MOVE_ASSETS_MAX } from "@/lib/assets";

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
// update; the procurement link is managed from the procurement page, and the
// locations only through `move`, so every move is logged.
export const updateAssetSchema = assetFieldsSchema
  .omit({ previousLocation: true, presentLocation: true })
  .extend({ loadedAt: loadedAtSchema });

// Moving one or more assets: each one's present location becomes its previous
// one. Each carries the version its dialog opened at.
export const moveAssetSchema = z.object({
  assets: z
    .array(z.object({ assetNum: z.string().min(1).max(100), loadedAt: loadedAtSchema }))
    .min(1)
    .max(MOVE_ASSETS_MAX, `Move up to ${MOVE_ASSETS_MAX} assets at a time.`)
    .refine((list) => new Set(list.map((a) => a.assetNum)).size === list.length, "An asset is listed twice."),
  toLocation: z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(1, "Enter the new location.").max(200)),
  note: z.string().trim().max(500).optional().nullable(),
});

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
export type MoveAssetInput = z.infer<typeof moveAssetSchema>;
export type GetAssetByNumInput = z.infer<typeof getAssetByNumSchema>;
export type DeleteAssetInput = z.infer<typeof deleteAssetSchema>;
