import { z } from "zod";
import { glCodeSchema } from "./glAccount.schema";
import { loadedAtSchema } from "../lib/edit-guard";

export const salaryPeriodSchema = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Invalid salary month");

export const salaryYearSchema = z.object({
  year: z.number().int().min(2000).max(2100),
});

export const salaryLineSchema = z.object({
  code: glCodeSchema,
  amount: z
    .number({ invalid_type_error: "Enter an amount" })
    .positive("Enter an amount above 0")
    .max(10_000_000_000, "That amount is too large"),
});

export const salaryEntrySchema = z.object({
  date: z.coerce
    .date()
    .refine((d) => d.getUTCFullYear() >= 2000 && d.getUTCFullYear() <= 2100, "Pick a date between 2000 and 2100"),
  ltNumber: z.string().trim().min(1, "Enter the LT number").max(50, "LT number is too long"),
  lines: z
    .array(salaryLineSchema)
    .min(1, "Add at least one GL code")
    .max(50, "At most 50 GL codes")
    // Each account once a month (also a unique index).
    .refine((lines) => new Set(lines.map((l) => l.code)).size === lines.length, "Each GL code can only be used once"),
});

export const salaryByPeriodSchema = z.object({ period: salaryPeriodSchema });

export const updateSalarySchema = salaryEntrySchema.extend({ period: salaryPeriodSchema, loadedAt: loadedAtSchema });

export type SalaryEntryInput = z.infer<typeof salaryEntrySchema>;
export type UpdateSalaryInput = z.infer<typeof updateSalarySchema>;
