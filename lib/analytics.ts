/**
 * Which records count as budget consumed: approved and posted PVs with fully
 * approved petty cash (the default), or posted only (posted PVs, and petty
 * cash with a posting date). Salary counts in both: it's paid by transfer.
 */
export const CONSUMPTION_STAGES = ["approved", "posted"] as const;
export type ConsumptionStage = (typeof CONSUMPTION_STAGES)[number];

export const CONSUMPTION_STAGE_LABEL: Record<ConsumptionStage, string> = {
  approved: "Approved & posted",
  posted: "Posted only",
};

/** Where consumption is drawn from. Picked on the page, not on the server. */
export const CONSUMPTION_SOURCES = ["all", "pv", "pettyCash", "salary"] as const;
export type ConsumptionSource = (typeof CONSUMPTION_SOURCES)[number];

export const CONSUMPTION_SOURCE_LABEL: Record<ConsumptionSource, string> = {
  all: "All",
  pv: "PVs",
  pettyCash: "Petty cash",
  salary: "Salary",
};

/** One of the three places consumption comes from. */
export type SourceKey = Exclude<ConsumptionSource, "all">;
export const SOURCE_KEYS: readonly SourceKey[] = ["pv", "pettyCash", "salary"];

/** Each source's colour, a variable set on the Analytics page (light and dark). */
export const SOURCE_COLOR: Record<SourceKey, string> = {
  pv: "var(--series-pv)",
  pettyCash: "var(--series-pc)",
  salary: "var(--series-sal)",
};

/** The sources a filter shows, in their fixed order. */
export const shownSources = (filter: ConsumptionSource): SourceKey[] =>
  SOURCE_KEYS.filter((k) => filter === "all" || filter === k);

/** Adds MVR amounts in whole laari, so float noise never reaches a total. */
export const sumMvr = (values: readonly number[]) =>
  values.reduce((sum, v) => sum + Math.round(v * 100), 0) / 100;

export const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;
