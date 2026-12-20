"use client";

import { ArrowDown, ArrowUp, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  CONSUMPTION_SOURCE_LABEL,
  MONTH_LABELS,
  SOURCE_COLOR,
  SOURCE_KEYS,
  shownSources,
  sumMvr,
  type ConsumptionSource,
  type ConsumptionStage,
  type SourceKey,
} from "@/lib/analytics";
import { formatNumberWithCommas } from "@/utils/helpers";
import { GlEntries } from "./GlEntries";

export type AccountRow = {
  code: number;
  name: string;
  // Per source; zeros for a source the filter hides.
  months: Record<SourceKey, number[]>;
  totals: Record<SourceKey, number>;
  counts: Record<SourceKey, number>;
  total: number;
};

export type AccountSort = { key: "amount" | "code"; dir: "asc" | "desc" };

// Narrow: name + total, bar underneath. Wide: one line per account.
const ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 lg:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_6.5rem_6.5rem_6.5rem_7.5rem_3.5rem]";

const money = (value: number) =>
  value === 0 ? "–" : (formatNumberWithCommas(value) ?? "0.00");

const countText: Record<SourceKey, (n: number) => string> = {
  pv: (n) => `${n} ${n === 1 ? "PV" : "PVs"}`,
  pettyCash: (n) => `${n} petty cash`,
  salary: (n) => `${n} salary ${n === 1 ? "month" : "months"}`,
};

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
  const shown = shownSources(source);
  // Bars share one scale: the largest account fills the column.
  const max = Math.max(0, ...rows.map((r) => sumMvr(SOURCE_KEYS.map((k) => Math.max(r.totals[k], 0)))));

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
      <div className={cn(ROW_GRID, "hidden border-b px-4 py-2 lg:grid")}>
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
        {SOURCE_KEYS.map((key) => (
          <div key={key} className={cn(head, "flex items-center justify-end gap-1.5")}>
            <span className="size-2 rounded-sm" style={{ background: SOURCE_COLOR[key] }} />
            {CONSUMPTION_SOURCE_LABEL[key]}
          </div>
        ))}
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
                    {shown
                      .filter((k) => row.counts[k] > 0)
                      .map((k) => countText[k](row.counts[k]))
                      .join(" · ")}
                  </span>
                </span>

                <span className="order-3 col-span-2 pl-6 lg:order-none lg:col-span-1 lg:pl-0">
                  <SplitBar totals={row.totals} max={max} />
                </span>
                {SOURCE_KEYS.map((key) => (
                  <span
                    key={key}
                    className="hidden text-right font-mono text-sm tabular-nums text-muted-foreground lg:block"
                  >
                    {money(row.totals[key])}
                  </span>
                ))}
                <span className="text-right font-mono text-sm font-medium tabular-nums">
                  {formatNumberWithCommas(row.total) ?? "0.00"}
                </span>
                <span className="hidden text-right font-mono text-xs tabular-nums text-muted-foreground lg:block">
                  {share === null ? "–" : `${share.toFixed(1)}%`}
                </span>
              </button>

              {open && (
                <div id={`gl-entries-${row.code}`} className="space-y-6 border-t bg-muted/20 px-4 py-5 lg:pl-10">
                  <MonthStrip months={row.months} />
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
function MonthStrip({ months }: { months: Record<SourceKey, number[]> }) {
  const monthTotal = (i: number) => sumMvr(SOURCE_KEYS.map((k) => Math.max(months[k][i], 0)));
  const max = Math.max(0, ...MONTH_LABELS.map((_, i) => monthTotal(i)));
  // In px, leaving room in the 56px column for the gaps and the baseline.
  const height = (value: number) => (max > 0 ? (Math.max(value, 0) / max) * 48 : 0);

  return (
    <section>
      <h3 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
        By month
      </h3>
      <div className="mt-3 grid max-w-xl grid-cols-12 gap-1.5">
        {MONTH_LABELS.map((month, i) => {
          const label = `${month}: MVR ${formatNumberWithCommas(sumMvr(SOURCE_KEYS.map((k) => months[k][i]))) ?? "0.00"}`;
          // Drawn top to bottom, so the last source sits on the baseline.
          const stack = [...SOURCE_KEYS].reverse().filter((k) => months[k][i] > 0);
          return (
            <div key={month} className="flex flex-col items-center gap-1.5">
              <div
                role="img"
                aria-label={label}
                title={label}
                className="flex h-14 w-full max-w-6 flex-col justify-end gap-0.5"
              >
                {stack.map((k, j) => (
                  <span
                    key={k}
                    className={cn("w-full", j === 0 && "rounded-t-[3px]")}
                    style={{ height: `${height(months[k][i])}px`, background: SOURCE_COLOR[k] }}
                  />
                ))}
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

/** One account's spending by source, on the list's shared scale. */
function SplitBar({ totals, max }: { totals: Record<SourceKey, number>; max: number }) {
  const width = (value: number) => (max > 0 ? (Math.max(value, 0) / max) * 100 : 0);
  return (
    <span aria-hidden className="flex h-2 w-full items-center gap-0.5">
      {SOURCE_KEYS.filter((k) => totals[k] > 0).map((k) => (
        <span
          key={k}
          className="h-2 rounded-full"
          style={{ width: `${width(totals[k])}%`, background: SOURCE_COLOR[k] }}
        />
      ))}
    </span>
  );
}
