"use client";

import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { MONTH_LABELS, sumMvr, type ConsumptionSource, type ConsumptionStage } from "@/lib/analytics";
import { formatNumberWithCommas } from "@/utils/helpers";
import { GlEntries } from "./GlEntries";

export type AccountRow = {
  code: number;
  name: string;
  pvCount: number;
  pettyCashCount: number;
  pvMonths: number[];
  pettyCashMonths: number[];
  pvTotal: number;
  pettyCashTotal: number;
  total: number;
};

export type AccountSort = { key: "amount" | "code"; dir: "asc" | "desc" };

// Mobile: name + total, bar underneath. Wider: one line per account.
const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 md:grid-cols-[minmax(0,2fr)_minmax(0,1.3fr)_7.5rem_7.5rem_8rem_3.5rem]";

const money = (value: number) =>
  value === 0 ? "–" : (formatNumberWithCommas(value) ?? "0.00");

/** Every consumed account, largest first, each opening onto its records. */
export function GlAccountList({
  rows,
  grandTotal,
  source,
  year,
  stage,
  sort,
  onSortChange,
  expanded,
  onToggle,
}: {
  rows: AccountRow[];
  grandTotal: number;
  source: ConsumptionSource;
  year: string;
  stage: ConsumptionStage;
  sort: AccountSort;
  onSortChange: (sort: AccountSort) => void;
  expanded: number | null;
  onToggle: (code: number) => void;
}) {
  // Bars share one scale: the largest account fills the column.
  const max = Math.max(0, ...rows.map((r) => Math.max(r.pvTotal, 0) + Math.max(r.pettyCashTotal, 0)));

  const sortBy = (key: AccountSort["key"]) =>
    onSortChange(
      sort.key === key
        ? { key, dir: sort.dir === "asc" ? "desc" : "asc" }
        : { key, dir: key === "amount" ? "desc" : "asc" },
    );
  const sortLabel = (key: AccountSort["key"], name: string) =>
    sort.key === key
      ? `${name}, sorted ${sort.dir === "asc" ? "ascending" : "descending"}. Reverse the order`
      : `Sort by ${name}`;
  const SortIcon = sort.dir === "asc" ? ArrowUp : ArrowDown;
  const head = "text-[10px] font-medium uppercase tracking-wider text-muted-foreground";

  return (
    <div>
      <div className={cn(ROW_GRID, "hidden border-b px-4 py-2 md:grid")}>
        <div className={head}>
          <button
            type="button"
            onClick={() => sortBy("code")}
            aria-label={sortLabel("code", "account code")}
            className="inline-flex items-center gap-1 pl-6 uppercase hover:text-foreground"
          >
            Account
            {sort.key === "code" && <SortIcon className="size-3" />}
          </button>
        </div>
        <div />
        {/* The swatches key the bars. */}
        <div className={cn(head, "flex items-center justify-end gap-1.5")}>
          <span className="size-2 rounded-sm bg-[var(--series-pv)]" />
          PVs
        </div>
        <div className={cn(head, "flex items-center justify-end gap-1.5")}>
          <span className="size-2 rounded-sm bg-[var(--series-pc)]" />
          Petty cash
        </div>
        <div className={cn(head, "text-right")}>
          <button
            type="button"
            onClick={() => sortBy("amount")}
            aria-label={sortLabel("amount", "total")}
            className="inline-flex items-center gap-1 uppercase hover:text-foreground"
          >
            {sort.key === "amount" && <SortIcon className="size-3" />}
            Total
          </button>
        </div>
        <div className={cn(head, "text-right")}>Share</div>
      </div>

      <ul aria-label="Consumption by GL account" className="divide-y">
        {rows.map((row) => {
          const open = expanded === row.code;
          const share = grandTotal > 0 ? (row.total / grandTotal) * 100 : null;
          return (
            <li key={row.code}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`gl-entries-${row.code}`}
                onClick={() => onToggle(row.code)}
                className={cn(
                  ROW_GRID,
                  "w-full px-4 py-3 text-left transition hover:bg-muted/40 focus:outline-none focus-visible:bg-muted/40 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                  open && "bg-muted/40",
                )}
              >
                <span className="min-w-0">
                  <span className="flex items-baseline gap-2">
                    <ChevronRight
                      className={cn(
                        "size-4 shrink-0 self-center text-muted-foreground transition-transform motion-reduce:transition-none",
                        open && "rotate-90",
                      )}
                    />
                    <span className="font-mono text-sm font-medium tabular-nums">{row.code}</span>
                    <span className="truncate text-sm">{row.name}</span>
                  </span>
                  <span className="mt-0.5 block pl-6 text-xs text-muted-foreground">
                    {[
                      source !== "pettyCash" && row.pvCount > 0 && `${row.pvCount} ${row.pvCount === 1 ? "PV" : "PVs"}`,
                      source !== "pv" && row.pettyCashCount > 0 && `${row.pettyCashCount} petty cash`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>

                <span className="order-3 col-span-2 pl-6 md:order-none md:col-span-1 md:pl-0">
                  <SplitBar pv={row.pvTotal} pettyCash={row.pettyCashTotal} max={max} />
                </span>
                <span className="hidden text-right font-mono text-sm tabular-nums text-muted-foreground md:block">
                  {money(row.pvTotal)}
                </span>
                <span className="hidden text-right font-mono text-sm tabular-nums text-muted-foreground md:block">
                  {money(row.pettyCashTotal)}
                </span>
                <span className="text-right font-mono text-sm font-medium tabular-nums">
                  {formatNumberWithCommas(row.total) ?? "0.00"}
                </span>
                <span className="hidden text-right font-mono text-xs tabular-nums text-muted-foreground md:block">
                  {share === null ? "–" : `${share.toFixed(1)}%`}
                </span>
              </button>

              {open && (
                <div id={`gl-entries-${row.code}`} className="space-y-6 border-t bg-muted/20 px-4 py-5 md:pl-10">
                  <MonthStrip pv={row.pvMonths} pettyCash={row.pettyCashMonths} />
                  <GlEntries year={year} stage={stage} code={row.code} source={source} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** When one account's money was spent, Jan–Dec, on its own scale. */
function MonthStrip({ pv, pettyCash }: { pv: number[]; pettyCash: number[] }) {
  const max = Math.max(0, ...pv.map((v, i) => Math.max(v, 0) + Math.max(pettyCash[i], 0)));
  // In px, leaving room in the 56px column for the gap and the baseline.
  const height = (value: number) => (max > 0 ? (Math.max(value, 0) / max) * 50 : 0);

  return (
    <section>
      <h3 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        By month
      </h3>
      <div className="mt-3 grid max-w-xl grid-cols-12 gap-1.5">
        {MONTH_LABELS.map((month, i) => {
          const total = sumMvr([pv[i], pettyCash[i]]);
          const label = `${month}: MVR ${formatNumberWithCommas(total) ?? "0.00"}`;
          return (
            <div key={month} className="flex flex-col items-center gap-1.5">
              <div
                role="img"
                aria-label={label}
                title={label}
                className="flex h-14 w-full max-w-6 flex-col justify-end gap-0.5"
              >
                {pettyCash[i] > 0 && (
                  <span
                    className="w-full rounded-t-[3px] bg-[var(--series-pc)]"
                    style={{ height: `${height(pettyCash[i])}px` }}
                  />
                )}
                {pv[i] > 0 && (
                  <span
                    className={cn("w-full bg-[var(--series-pv)]", !(pettyCash[i] > 0) && "rounded-t-[3px]")}
                    style={{ height: `${height(pv[i])}px` }}
                  />
                )}
                {/* The baseline, so an empty month still reads as a month. */}
                <span className="h-px w-full shrink-0 bg-border" />
              </div>
              <span className="text-[10px] text-muted-foreground">{month.slice(0, 1)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** One account's PV and petty cash spending, on the list's shared scale. */
function SplitBar({ pv, pettyCash, max }: { pv: number; pettyCash: number; max: number }) {
  const width = (value: number) => (max > 0 ? (Math.max(value, 0) / max) * 100 : 0);
  return (
    <span aria-hidden className="flex h-2 w-full items-center gap-0.5">
      {pv > 0 && (
        <span className="h-2 rounded-full bg-[var(--series-pv)]" style={{ width: `${width(pv)}%` }} />
      )}
      {pettyCash > 0 && (
        <span className="h-2 rounded-full bg-[var(--series-pc)]" style={{ width: `${width(pettyCash)}%` }} />
      )}
    </span>
  );
}
