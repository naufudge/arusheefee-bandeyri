import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";
import type { DocsSource } from "@/lib/docs-source";

// GL Detail schema
export const glDetailSchema = z.object({
  id: z.string().cuid().optional(),
  code: z.coerce.number().int().gt(100000),
  fund: z.string().default("C-GOM"),
  amount: z.coerce.number().positive().multipleOf(0.01),
});

// Invoice schema. An edit sends each existing invoice's id, so its document
// number (entered in Parking & clearing) is kept when the lines are rewritten.
export const invoiceSchema = z.object({
  id: z.string().cuid().optional(),
  comments: z.string().min(1),
  invoiceNumber: z.string().optional().nullable(),
  invoiceDate: z.coerce.date().optional().nullable(),
  invoiceTotal: z.coerce.number().positive().multipleOf(0.01),
  glDetails: z.array(glDetailSchema).min(1),
});

// Create PV schema - accepts staff IDs
const pvFieldsSchema = z.object({
  pvNum: z.string().min(6),
  businessArea: z.coerce.number().int().default(1506),
  agency: z.string().default("National Archives of Maldives"),
  vendor: z.string().min(1),
  date: z.coerce.date(),
  notes: z.string().min(1),
  currency: z.string().default("MVR"),
  exchangeRate: z.coerce.number().positive().default(1),

  // Staff foreign keys (IDs)
  preparedById: z.string().cuid().optional().nullable(),
  verifiedById: z.string().cuid().optional().nullable(),
  authorisedByOneId: z.string().cuid().optional().nullable(),
  authorisedByTwoId: z.string().cuid().optional().nullable(),

  // Nested invoices with GL details
  invoices: z.array(invoiceSchema).min(1),

  // Payment details
  // Trimmed: it's matched exactly against procurements' PO numbers.
  poNum: z.string().trim().optional().nullable(),
  paymentMethod: z.string().min(1),
  postingDate: z.coerce.date().optional().nullable(),

  // Marks the PV as a petty cash float reimbursement (surfaces in the
  // petty cash register export as a "Received" row).
  isPettyCashReimbursement: z.coerce.boolean().default(false),
});

// A foreign-currency PV must carry a real rate. `exchangeRate` defaults to
// 1 when it arrives undefined, which used to turn a failed MMA lookup into
// a silently-stored 1 — every "Amt. in MVR" on the printed voucher then
// matched the document-currency column exactly. Reject it at the boundary
// instead of writing a voucher that reads wrong.
const requireExchangeRate = (
  pv: { currency: string; exchangeRate: number },
  ctx: z.RefinementCtx,
) => {
  if (pv.currency.toLowerCase() === "mvr") return;
  if (pv.exchangeRate === 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["exchangeRate"],
      message: `A ${pv.currency} PV needs an exchange rate to MVR. The rate is filled in from the MMA statistics database — if it didn't load, enter it manually.`,
    });
  }
};

export const createPvSchema = pvFieldsSchema
  .extend({
    // Create it already linked to a procurement (from the procurement page).
    procurementId: z.string().min(1).optional().nullable(),
    // From a recurring payment's payment request.
    recurringPaymentPeriodId: z.string().min(1).max(50).optional().nullable(),
  })
  .superRefine(requireExchangeRate);

// The Excel register also carries what's normally entered in Parking & clearing.
export const importPvSchema = pvFieldsSchema
  .extend({
    invoices: z.array(invoiceSchema.extend({ documentNum: z.string().optional().nullable() })).min(1),
    parkedDate: z.coerce.date().optional().nullable(),
    clearingDocNum: z.string().optional().nullable(),
    clearingDocDate: z.coerce.date().optional().nullable(),
    transferNum: z.string().optional().nullable(),
  })
  .superRefine(requireExchangeRate);

// Same fields; a PV's procurement is managed from the procurement page.
export const updatePvSchema = pvFieldsSchema
  .extend({ loadedAt: loadedAtSchema })
  .superRefine(requireExchangeRate);

// Parking & clearing, entered once a PV is approved. Every field is sent, so
// a blank one clears it. A day's grace, for dates picked just after midnight.
const pastDate = (what: string) =>
  z.coerce
    .date()
    .refine((d) => d.getTime() <= Date.now() + 86_400_000, `The ${what} can't be in the future.`)
    .nullable();
const trackingNum = z
  .string()
  .trim()
  .max(50)
  .nullable()
  .transform((s) => s || null);

export const updatePvTrackingSchema = z.object({
  pvNum: z.string().min(1),
  loadedAt: loadedAtSchema,
  invoices: z.array(z.object({ id: z.string().min(1).max(50), documentNum: trackingNum })).min(1).max(500),
  parkedDate: pastDate("parking date"),
  clearingDocNum: trackingNum,
  clearingDocDate: pastDate("clearing document date"),
  transferNum: trackingNum,
});

// Reassign one signatory on an existing PV, without touching invoices.
// `pv.update` can't do this: it demands the whole voucher (and rewrites
// every invoice row), and it strips signatory FKs outright once the PV
// leaves DRAFT.
export const setPvSignatorySchema = z.object({
  pvNum: z.string().min(1),
  role: z.enum([
    "preparedBy",
    "verifiedBy",
    "authorisedByOne",
    "authorisedByTwo",
  ]),
  // null unassigns. Only meaningful for authorisedByTwo — the second
  // authoriser is optional (authoriseOne jumps straight to APPROVED when
  // it is unset); the resolver rejects null for the other three roles.
  staffId: z.string().cuid().nullable(),
});

export type PvSignatoryRole = z.infer<typeof setPvSignatorySchema>["role"];

// Get PV by pvNum
export const getPvByNumSchema = z.object({
  pvNum: z.string().min(1),
});

// What a new PV takes from a received PO's procurement: by its PO number
// (from a payment request) or its id (from the procurement page).
export const pvProcurementPrefillSchema = z.union([
  z.object({ poNum: z.string().trim().min(1).max(50) }),
  z.object({ procurementId: z.string().min(1).max(50) }),
]);

export const pvRecurringPrefillSchema = z.object({ periodId: z.string().min(1).max(50) });

// Whose reference documents (lib/docs-source.ts): a saved PV's, or a payment
// request's while its PV is being created.
export const docsSourceSchema = z.union([
  z.object({ pvNum: z.string().min(1).max(50) }),
  ...pvProcurementPrefillSchema.options,
  pvRecurringPrefillSchema,
]) satisfies z.ZodType<DocsSource>;

// Delete PV
export const deletePvSchema = z.object({
  pvNum: z.string().min(1),
});

// Year filter schema
export const yearFilterSchema = z.object({
  year: z.string().regex(/^\d{4}$/, "Year must be 4 digits"),
});

// ----- Approval workflow inputs -----
// All workflow actions identify the target by pvNum; the resolver enforces
// the state-machine transition + assignee gate. Rejection accepts an
// optional comment that surfaces in the timeline.

export const pvWorkflowActionSchema = z.object({
  pvNum: z.string().min(1),
});

export const rejectPvSchema = z.object({
  pvNum: z.string().min(1),
  comment: z.string().trim().max(1000).optional(),
});

// The reason is optional, as for a rejection; it's shown on the timeline.
export const unpostPvSchema = z.object({
  pvNum: z.string().min(1),
  comment: z.string().trim().max(1000).optional(),
});

// Types
export type GLDetailInput = z.infer<typeof glDetailSchema>;
export type InvoiceInput = z.infer<typeof invoiceSchema>;
export type CreatePvInput = z.infer<typeof createPvSchema>;
export type ImportPvInput = z.infer<typeof importPvSchema>;
export type UpdatePvInput = z.infer<typeof updatePvSchema>;
export type GetPvByNumInput = z.infer<typeof getPvByNumSchema>;
export type DeletePvInput = z.infer<typeof deletePvSchema>;
export type YearFilterInput = z.infer<typeof yearFilterSchema>;
export type PvWorkflowActionInput = z.infer<typeof pvWorkflowActionSchema>;
export type RejectPvInput = z.infer<typeof rejectPvSchema>;
export type SetPvSignatoryInput = z.infer<typeof setPvSignatorySchema>;
