import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";
import { PROCUREMENT_DOC_TYPES } from "@/lib/procurement";
import { receiptLinesSchema } from "./stock.schema";

export const procurementDocTypeSchema = z.enum(PROCUREMENT_DOC_TYPES);

const fields = {
  title: z.string().trim().min(1, "Give the procurement a title").max(200),
  notes: z.string().trim().max(2000).optional().nullable(),
  // An asset purchase also goes through asset creation and registration.
  isAsset: z.boolean().default(false),
  // A purchase for stock: receiving its PO receives the GSR lines into stock.
  isStock: z.boolean().default(false),
};

// Starts a stock purchase from a Purchase for stock GSR.
export const createForGsrSchema = z.object({ gsrFormNum: z.string().min(1) });

export const createProcurementSchema = z.object(fields);

export const updateProcurementSchema = z.object({
  id: z.string().min(1),
  ...fields,
  loadedAt: loadedAtSchema,
});

export const procurementIdSchema = z.object({ id: z.string().min(1) });

export const linkCandidatesSchema = z.object({ type: procurementDocTypeSchema });

export const linkDocumentSchema = z.object({
  procurementId: z.string().min(1),
  type: procurementDocTypeSchema,
  docId: z.string().min(1),
});

export const unlinkDocumentSchema = z.object({
  type: procurementDocTypeSchema,
  docId: z.string().min(1),
});

// The purchase order stage. A blank PO number clears it (before receipt).
export const setPurchaseOrderSchema = z.object({
  id: z.string().min(1),
  poNum: z.string().trim().max(50, "PO number is too long").nullable(),
});

export const receivePurchaseOrderSchema = z.object({
  id: z.string().min(1),
  date: z.coerce.date(),
  receivingDocNum: z.string().trim().min(1, "Enter the receiving document number").max(50, "That number is too long"),
  // A stock purchase's GSR lines as delivered; refused for other purchases.
  lines: receiptLinesSchema.optional(),
});

// Undoing a receipt, or closing a payment request without a PV.
export const procurementReasonSchema = z.object({
  id: z.string().min(1),
  reason: z.string().trim().min(1, "Give a reason").max(500),
});
