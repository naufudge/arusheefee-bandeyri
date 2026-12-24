import { z } from "zod";
import { docsSourceSchema } from "./pv.schema";
import { loadedAtSchema } from "../lib/edit-guard";

// Line item on a GSR form
export const gsrItemSchema = z.object({
  id: z.string().cuid().optional(),
  particulars: z.string().min(1),
  requestedQty: z.coerce.number().int().min(1),
  issuedQty: z.coerce.number().int().nonnegative().optional().nullable(),
  rqdDate: z.coerce.date().optional().nullable(),
  remarks: z.string().optional().nullable(),
  // The stock item issued or bought; rules per requisition type are in the router.
  stockItemId: z.string().cuid().optional().nullable(),
});

export const GSR_STOCK_PURPOSES = ["NONE", "ISSUE", "PURCHASE"] as const;

// Create GSR schema - accepts staff IDs. `gsrFormNum` is entered manually
// (free-form, not auto-generated) and must be unique (enforced in the router).
const gsrFieldsSchema = z.object({
  gsrFormNum: z.string().min(1),
  section: z.string().min(1),
  date: z.coerce.date(),

  // Staff foreign keys (IDs)
  requestedById: z.string().cuid().optional().nullable(),
  authorizedById: z.string().cuid().optional().nullable(),
  receivedById: z.string().cuid().optional().nullable(),

  // Standard, Issue from stock or Purchase for stock.
  stockPurpose: z.enum(GSR_STOCK_PURPOSES).default("NONE"),

  // Nested line items
  items: z.array(gsrItemSchema).min(1),
});

export const createGsrSchema = gsrFieldsSchema.extend({
  // Create it already linked to a procurement (from the procurement page).
  procurementId: z.string().min(1).optional().nullable(),
});

// Update GSR schema - same fields (a GSR's procurement is changed from the
// procurement page, not by editing the form).
export const updateGsrSchema = gsrFieldsSchema.extend({ loadedAt: loadedAtSchema });

// Get GSR by gsrFormNum
export const getGsrByNumSchema = z.object({
  gsrFormNum: z.string().min(1),
});

export const gsrPdfPayloadSchema = getGsrByNumSchema.extend({
  // Opened as one of a PV's (or payment request's) reference documents, which
  // their reader may open without gsr:read (assertFormPdfAccess).
  docsOf: docsSourceSchema.optional(),
});

// Delete GSR
export const deleteGsrSchema = z.object({
  gsrFormNum: z.string().min(1),
});

// ----- Approval workflow inputs -----
// All workflow actions identify the target by gsrFormNum; the resolver
// enforces the state-machine transition + assignee gate.

export const gsrWorkflowActionSchema = z.object({
  gsrFormNum: z.string().min(1),
});

export const rejectGsrSchema = z.object({
  gsrFormNum: z.string().min(1),
  comment: z.string().trim().max(1000).optional(),
});

// Types
export type GsrItemInput = z.infer<typeof gsrItemSchema>;
export type CreateGsrInput = z.infer<typeof createGsrSchema>;
export type UpdateGsrInput = z.infer<typeof updateGsrSchema>;
export type GetGsrByNumInput = z.infer<typeof getGsrByNumSchema>;
export type DeleteGsrInput = z.infer<typeof deleteGsrSchema>;
export type GsrWorkflowActionInput = z.infer<typeof gsrWorkflowActionSchema>;
export type RejectGsrInput = z.infer<typeof rejectGsrSchema>;
