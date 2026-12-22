import type { inferRouterOutputs } from "@trpc/server";
import type { AppRouter } from "@/server/routers/_app";

type Outputs = inferRouterOutputs<AppRouter>["neelan"];

/** One form as the detail/edit pages load it (items with photos, timeline). */
export type NeelanDetail = Outputs["getByNum"];
/** One row of the register. */
export type NeelanListRow = Outputs["list"][number];
/** The form plus its signatures and the office stamp, for the PDF. */
export type NeelanPdfPayload = Outputs["pdfPayload"];
