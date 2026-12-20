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
import {
  CONSUMPTION_SOURCE_LABEL,
  SOURCE_COLOR,
  shownSources,
  sumMvr,
  type ConsumptionSource,
  type SourceKey,
} from "@/lib/analytics";
import { formatCompact, formatNumberWithCommas } from "@/utils/helpers";

export type MonthPoint = { month: string } & Record<SourceKey, number>;

const AXIS_TICK = {
  fill: "hsl(var(--muted-foreground))",
  fontSize: 11,
  fontFamily: "var(--font-geist-mono)",
};

const money = (value: number) => formatNumberWithCommas(value) ?? "0.00";

/** Consumption per month, the shown sources stacked. */
export function MonthlyChart({
  data,
  source,
}: {
  data: MonthPoint[];
  source: ConsumptionSource;
}) {
  const shown = shownSources(source);
  const stacked = shown.length > 1;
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
          content={<MonthTooltip shown={shown} />}
        />
        {shown.map((key, i) => (
          <Bar
            key={key}
            dataKey={key}
            name={CONSUMPTION_SOURCE_LABEL[key]}
            stackId="spend"
            fill={SOURCE_COLOR[key]}
            maxBarSize={24}
            isAnimationActive={false}
            // Only the top of the stack is rounded.
            radius={i === shown.length - 1 ? [4, 4, 0, 0] : 0}
            {...gap}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

function MonthTooltip({
  active,
  payload,
  label,
  shown,
}: {
  active?: boolean;
  payload?: Array<{ payload?: MonthPoint }>;
  label?: string;
  shown: SourceKey[];
}) {
  const point = payload?.[0]?.payload;
  if (!active || !point) return null;

  return (
    <div className="min-w-44 rounded-md border bg-popover px-3 py-2 text-xs shadow-md">
      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">{label}</div>
      <div className="mt-1.5 space-y-1">
        {shown.map((key) => (
          <div key={key} className="flex items-center gap-2">
            <span className="h-0.5 w-3 rounded-full" style={{ background: SOURCE_COLOR[key] }} />
            <span className="font-mono font-medium tabular-nums">{money(point[key])}</span>
            <span className="text-muted-foreground">{CONSUMPTION_SOURCE_LABEL[key]}</span>
          </div>
        ))}
      </div>
      {shown.length > 1 && (
        <div className="mt-1.5 flex items-center gap-2 border-t pt-1.5">
          <span className="w-3" />
          <span className="font-mono font-semibold tabular-nums">
            {money(sumMvr(shown.map((key) => point[key])))}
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
  const shown = shownSources(source);
  const cell = "px-3 py-1.5 text-right font-mono tabular-nums";
  const head = "px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-muted-foreground";

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b">
            <th className={`${head} text-left`}>Month</th>
            {shown.map((key) => (
              <th key={key} className={`${head} text-right`}>
                {CONSUMPTION_SOURCE_LABEL[key]}
              </th>
            ))}
            {shown.length > 1 && <th className={`${head} text-right`}>Total</th>}
          </tr>
        </thead>
        <tbody>
          {data.map((m) => (
            <tr key={m.month} className="border-b last:border-0">
              <td className="px-3 py-1.5">{m.month}</td>
              {shown.map((key) => (
                <td key={key} className={cell}>
                  {money(m[key])}
                </td>
              ))}
              {shown.length > 1 && (
                <td className={`${cell} font-medium`}>{money(sumMvr(shown.map((key) => m[key])))}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
