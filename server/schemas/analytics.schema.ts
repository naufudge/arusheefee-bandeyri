import { z } from "zod";
import { CONSUMPTION_STAGES } from "@/lib/analytics";
import { glCodeSchema } from "./glAccount.schema";
import { yearFilterSchema } from "./pv.schema";

export const glConsumptionSchema = yearFilterSchema.extend({
  stage: z.enum(CONSUMPTION_STAGES),
});

export const glEntriesSchema = glConsumptionSchema.extend({
  code: glCodeSchema,
});

export type GlConsumptionInput = z.infer<typeof glConsumptionSchema>;
export type GlEntriesInput = z.infer<typeof glEntriesSchema>;
