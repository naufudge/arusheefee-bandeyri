"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ConsumptionSource } from "@/lib/analytics";
import { sumMvr } from "@/lib/analytics";
import { formatCompact, formatNumberWithCommas } from "@/utils/helpers";

export type MonthPoint = { month: string; pv: number; pettyCash: number };

const AXIS_TICK = {
  fill: "hsl(var(--muted-foreground))",
  fontSize: 11,
  fontFamily: "var(--font-geist-mono)",
};

const money = (value: number) => formatNumberWithCommas(value) ?? "0.00";

/** Consumption per month, stacked PV + petty cash when both are shown. */
export function MonthlyChart({
  data,
  source,
}: {
  data: MonthPoint[];
  source: ConsumptionSource;
}) {
  const showPv = source !== "pettyCash";
  const showPettyCash = source !== "pv";
  const stacked = showPv && showPettyCash;
  // A surface-coloured edge leaves a 2px gap between stacked segments. Bars
  // don't animate: filters redraw the chart often, and should just show the
  // new figures.
  const gap = stacked ? { stroke: "hsl(var(--card))", strokeWidth: 2 } : {};

  return (
    <ResponsiveContainer width="100%" height={280}>
      <BarChart
        data={data}
        stackOffset="sign"
        margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
        accessibilityLayer
      >
        <CartesianGrid vertical={false} stroke="hsl(var(--border))" />
        <XAxis
          dataKey="month"
          tickLine={false}
          axisLine={{ stroke: "hsl(var(--border))" }}
          tickMargin={8}
          tick={AXIS_TICK}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={52}
          tick={AXIS_TICK}
          tickFormatter={(v: number) => formatCompact(v)}
        />
        <Tooltip
          cursor={{ fill: "hsl(var(--muted))", opacity: 0.5 }}
          content={<MonthTooltip showPv={showPv} showPettyCash={showPettyCash} />}
        />
        {showPv && (
          <Bar
            dataKey="pv"
            name="PVs"
            stackId="spend"
            fill="var(--series-pv)"
            maxBarSize={24}
            isAnimationActive={false}
            radius={stacked ? 0 : [4, 4, 0, 0]}
            {...gap}
          />
        )}
        {showPettyCash && (
          <Bar
            dataKey="pettyCash"
            name="Petty cash"
            stackId="spend"
            fill="var(--series-pc)"
            maxBarSize={24}
            isAnimationActive={false}
            radius={[4, 4, 0, 0]}
            {...gap}
          />
        )}
      </BarChart>
    </ResponsiveContainer>
  );
}

function MonthTooltip({
  active,
  payload,
  label,
  showPv,
  showPettyCash,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthPoint }>;
  label?: string;
  showPv: boolean;
  showPettyCash: boolean;
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;
  const rows = [
    showPv && { key: "pv", label: "PVs", value: point.pv, color: "var(--series-pv)" },
    showPettyCash && { key: "pc", label: "Petty cash", value: point.pettyCash, color: "var(--series-pc)" },
  ].filter((r) => r !== false);

  return (
    <div className="min-w-44 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className="mt-1.5 space-y-1">
        {rows.map((r) => (
          <div key={r.key} className="flex items-center gap-2">
            <span className="h-0.5 w-3 rounded-full" style={{ background: r.color }} />
            <span className="font-mono font-medium tabular-nums">{money(r.value)}</span>
            <span className="text-muted-foreground">{r.label}</span>
          </div>
        ))}
      </div>
      {rows.length > 1 && (
        <div className="mt-1.5 flex items-center gap-2 border-t pt-1.5">
          <span className="w-3" />
          <span className="font-mono font-semibold tabular-nums">
            {money(sumMvr([point.pv, point.pettyCash]))}
          </span>
          <span className="text-muted-foreground">Total MVR</span>
        </div>
      )}
    </div>
  );
}

/** The chart's figures as a table, for reading exact values. */
export function MonthlyTable({
  data,
  source,
}: {
  data: MonthPoint[];
  source: ConsumptionSource;
}) {
  const showPv = source !== "pettyCash";
  const showPettyCash = source !== "pv";
  const cell = "px-3 py-1.5 text-right font-mono tabular-nums";
  const head = "px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground";

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            <th className={`${head} text-left`}>Month</th>
            {showPv && <th className={`${head} text-right`}>PVs</th>}
            {showPettyCash && <th className={`${head} text-right`}>Petty cash</th>}
            <th className={`${head} text-right`}>Total</th>
          </tr>
        </thead>
        <tbody>
          {data.map((m) => (
            <tr key={m.month} className="border-b last:border-0">
              <td className="px-3 py-1.5">{m.month}</td>
              {showPv && <td className={cell}>{money(m.pv)}</td>}
              {showPettyCash && <td className={cell}>{money(m.pettyCash)}</td>}
              <td className={`${cell} font-medium`}>
                {money(sumMvr([showPv ? m.pv : 0, showPettyCash ? m.pettyCash : 0]))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
