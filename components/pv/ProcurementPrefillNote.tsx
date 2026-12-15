"use client";

import { useQuery } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc";

const joinAnd = (parts: string[]) =>
  parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/**
 * Says what a new PV took from its procurement's forms (the same query
 * PvForm applies), so the user knows what to check before saving.
 */
export function ProcurementPrefillNote({ by }: { by: { poNum: string } | { procurementId: string } }) {
  const trpc = useTRPC();
  const { data } = useQuery(trpc.pv.procurementPrefill.queryOptions(by));
  if (!data) return null;

  const money = (n: number) =>
    `${data.currency ?? "MVR"} ${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const several = data.invoices.length > 1;
  const filled = [
    data.vendor ? "vendor" : null,
    "purpose",
    data.currency ? `currency ${data.currency}` : null,
    data.glCode ? `GL ${data.glCode}` : null,
    several ? `${data.invoices.length} invoice lines` : data.total != null ? `total ${money(data.total)}` : null,
  ].filter((s): s is string => s !== null);

  return (
    <div className="mb-6 rounded-md border bg-card px-4 py-3 text-sm">
      Filled from {joinAnd(data.sources.length ? data.sources : [`procurement "${data.title}"`])}: {joinAnd(filled)}.
      Check them before saving.
      {several && data.total != null && (
        <span className="text-muted-foreground">
          {" "}
          Enter each invoice&apos;s amount; together they should come to {money(data.total)}.
        </span>
      )}
    </div>
  );
}
