import { z } from "zod";
import { toNumber } from "@/schemas/PriceEvalSchema";

// Client-side mirror of server/schemas/salary.schema.ts. Amounts are typed
// as text so "12,500.50" and half-typed values behave; the server checks
// them again.
const amountText = z.string().superRefine((s, ctx) => {
  const n = toNumber(s);
  if (n === null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter an amount" });
  else if (n <= 0) ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Enter an amount above 0" });
  else if (!/^\d+(\.\d{1,2})?$/.test(s.replace(/,/g, "").trim()))
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Use at most 2 decimal places" });
});

export const SalaryFormSchema = z.object({
  date: z.date({ message: "Pick the payment date" }),
  ltNumber: z.string().trim().min(1, "Enter the LT number").max(50, "LT number is too long"),
  lines: z
    .array(
      z.object({
        // 0 means no code picked yet.
        code: z.number().int().min(100000, "Pick a GL code"),
        amount: amountText,
      }),
    )
    .min(1, "Add at least one GL code"),
});

export type SalaryFormValues = z.infer<typeof SalaryFormSchema>;
export type SalaryLineValues = SalaryFormValues["lines"][number];

export const EMPTY_SALARY_LINE: SalaryLineValues = { code: 0, amount: "" };
