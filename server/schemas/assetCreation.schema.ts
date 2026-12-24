import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";
import { docsSourceSchema } from "./pv.schema";
import { FORM_NUM_FORMAT, MAX_FORMS } from "@/lib/asset-creation";
import { assetClassByCode } from "@/lib/asset-classes";

const staffId = z.string().cuid().optional().nullable();
const optionalText = (max: number) => z.string().trim().max(max).optional().nullable();
const coding = z.string().trim().min(1).max(100);

// One printed form of the set: its number and, once created in SAP, its SAP
// asset number.
export const assetCreationFormSchema = z.object({
  formNum: z
    .string()
    .trim()
    .regex(FORM_NUM_FORMAT, "Must be in the format 1506/2026/009"),
  sapAssetNum: optionalText(30),
});

const assetCreationFields = {
  requestType: z.enum(["CREATE", "AMEND", "DELETE", "BLOCK"]).default("CREATE"),

  agencyName: coding,
  businessArea: coding,
  costCentre: coding,
  fund: coding,
  functionalArea: coding,

  description1: z.string().trim().min(1, "Enter the description").max(200),
  description2: optionalText(200),
  useOfAsset: optionalText(300),
  location: z.string().trim().min(1, "Enter where the asset will be used").max(200),
  quantity: z.coerce.number().int().min(1, "At least 1 piece").max(10000),
  requestedAssetClass: z
    .string()
    .trim()
    .refine((code) => !!assetClassByCode(code), "Choose the asset class"),

  vendor: optionalText(200),
  manufacturer: optionalText(200),
  purchasedNew: z.boolean().default(true),
  acquisitionDate: z.coerce.date().optional().nullable(),
  acquisitionPrecision: z.enum(["YEAR", "FULL"]).default("YEAR"),
  commenceDate: z.coerce.date().optional().nullable(),
  countryOfOrigin: optionalText(100),
  brand: optionalText(200),
  originalValue: z.coerce.number().nonnegative().optional().nullable(),

  usefulLifeYears: z.coerce.number().int().min(0).max(100).optional().nullable(),
  usefulLifeReason: optionalText(500),

  registerCategory: optionalText(200),
  registerSubcategory: optionalText(200),
  registerAssetType: optionalText(200),

  requestedById: staffId,
  authorizedById: staffId,
  sapUpdatedById: staffId,

  forms: z
    .array(assetCreationFormSchema)
    .min(1, "Add at least one form")
    .max(MAX_FORMS, `At most ${MAX_FORMS} forms in one set`)
    .refine(
      (forms) => new Set(forms.map((f) => f.formNum)).size === forms.length,
      "Each form needs its own number",
    ),
};

export const createAssetCreationSchema = z.object({
  ...assetCreationFields,
  // Create it already linked to a procurement (from the procurement page).
  procurementId: z.string().min(1).optional().nullable(),
});

// Form numbers may change on edit, so the set is identified by its id.
export const updateAssetCreationSchema = z.object({
  id: z.string().min(1),
  loadedAt: loadedAtSchema,
  ...assetCreationFields,
});

// Any of the set's form numbers finds it.
export const assetCreationByNumSchema = z.object({
  formNum: z.string().min(1),
});

export const assetCreationPdfPayloadSchema = assetCreationByNumSchema.extend({
  // Opened as one of a PV's (or payment request's) reference documents, which
  // their reader may open without assetcreation:read (assertFormPdfAccess).
  docsOf: docsSourceSchema.optional(),
});

export const nextFormNumsSchema = z.object({
  count: z.number().int().min(1).max(MAX_FORMS),
});

export const sapUpdateSchema = z.object({
  formNum: z.string().min(1),
  assetClass: z
    .string()
    .trim()
    .refine((code) => !!assetClassByCode(code), "Choose the asset class"),
  sapAssetNums: z
    .array(
      z.object({
        formId: z.string().min(1),
        sapAssetNum: z.string().trim().min(1, "Enter the SAP asset number").max(30),
      }),
    )
    .min(1),
});

export const rejectAssetCreationSchema = z.object({
  formNum: z.string().min(1),
  comment: z.string().trim().max(1000).optional(),
});

export type CreateAssetCreationInput = z.infer<typeof createAssetCreationSchema>;
export type UpdateAssetCreationInput = z.infer<typeof updateAssetCreationSchema>;

// ----- A procurement's sets, worked on together -----

export const procurementSetsSchema = z.object({
  procurementId: z.string().min(1),
});

// Applied to every chosen set. A field left out stays as each set has it;
// null clears it. No defaults here, so nothing is changed by accident.
const sharedSetFields = z.object({
  agencyName: coding.optional(),
  businessArea: coding.optional(),
  costCentre: coding.optional(),
  fund: coding.optional(),
  functionalArea: coding.optional(),
  location: assetCreationFields.location.optional(),
  useOfAsset: optionalText(300),
  requestedAssetClass: assetCreationFields.requestedAssetClass.optional(),
  vendor: optionalText(200),
  manufacturer: optionalText(200),
  purchasedNew: z.boolean().optional(),
  acquisitionDate: z.coerce.date().nullable().optional(),
  acquisitionPrecision: z.enum(["YEAR", "FULL"]).optional(),
  commenceDate: z.coerce.date().nullable().optional(),
  countryOfOrigin: optionalText(100),
  brand: optionalText(200),
  usefulLifeYears: z.coerce.number().int().min(0).max(100).nullable().optional(),
  usefulLifeReason: optionalText(500),
  registerCategory: optionalText(200),
  registerSubcategory: optionalText(200),
  registerAssetType: optionalText(200),
  requestedById: staffId,
  authorizedById: staffId,
  sapUpdatedById: staffId,
});

// What differs from item to item.
const setRowSchema = z.object({
  id: z.string().min(1),
  description1: assetCreationFields.description1,
  description2: optionalText(200),
  originalValue: z.coerce.number().nonnegative().nullable(),
});

export const bulkUpdateAssetCreationSchema = z.object({
  procurementId: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1, "Choose at least one form").max(500),
  // Each set's updatedAt when the editor opened: a stale save is refused.
  versions: z.array(z.object({ id: z.string().min(1), loadedAt: loadedAtSchema })).max(500),
  shared: sharedSetFields,
  rows: z.array(setRowSchema).max(500),
});

// The sets one signer signs in one go; each must be awaiting their signature.
export const bulkSignSchema = z.object({
  procurementId: z.string().min(1),
  ids: z.array(z.string().min(1)).min(1, "Choose at least one form").max(500),
});

export const bulkSapUpdateSchema = z.object({
  procurementId: z.string().min(1),
  sets: z
    .array(
      z.object({
        id: z.string().min(1),
        assetClass: sapUpdateSchema.shape.assetClass,
        sapAssetNums: sapUpdateSchema.shape.sapAssetNums,
      }),
    )
    .min(1, "Choose at least one form")
    .max(500),
});

export type SharedSetFields = z.infer<typeof sharedSetFields>;
