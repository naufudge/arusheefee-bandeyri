import { z } from "zod";
import { loadedAtSchema } from "../lib/edit-guard";

const id = z.string().min(1).max(50);
const year = z.number().int().min(2000).max(2100);
const month = z.number().int().min(1).max(12);

const fields = {
  name: z.string().trim().min(1, "Give the recurring payment a name").max(200),
  frequency: z.enum(["MONTHLY", "ANNUAL"]),
  active: z.boolean().default(true),
  includesAgreement: z.boolean().default(false),
  invoiceRequired: z.boolean().default(false),
  memoRequired: z.boolean().default(false),
  poRequired: z.boolean().default(false),
  pvTemplateId: id.optional().nullable(),
};

export const createRecurringPaymentSchema = z.object(fields);
export const updateRecurringPaymentSchema = z.object({ id, ...fields, loadedAt: loadedAtSchema });

export const recurringPaymentIdSchema = z.object({ id });

// A period's payment, by its recurring payment and key ("2026-12" or "2026").
export const recurringPeriodRefSchema = z.object({
  id,
  period: z.string().regex(/^\d{4}(-\d{2})?$/, "Not a period"),
});

// A new period's payment: the month for monthly, none for annual.
export const createPeriodSchema = z.object({ id, year, month: month.optional().nullable() });

export const periodIdSchema = z.object({ periodId: id });

// Linking an existing PV to a period's payment, or unlinking it.
export const periodPvSchema = z.object({ periodId: id, pvId: id });

// The purchase order stage. A blank PO number clears it (before receipt).
export const setPeriodPoSchema = z.object({
  periodId: id,
  poNum: z.string().trim().max(50, "PO number is too long").nullable(),
});

export const receivePeriodPoSchema = z.object({
  periodId: id,
  date: z.coerce.date(),
  receivingDocNum: z.string().trim().min(1, "Enter the receiving document number").max(50, "That number is too long"),
});

// Undoing a receipt, or closing a payment request without a PV.
export const periodReasonSchema = z.object({
  periodId: id,
  reason: z.string().trim().min(1, "Give a reason").max(500),
});

// The agreement's end date (a day), or null to clear it.
export const setAgreementEndSchema = z.object({
  id,
  endsOn: z.coerce
    .date()
    .refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, "Pick a real date")
    .nullable(),
});
