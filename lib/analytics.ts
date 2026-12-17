/**
 * Which records count as budget consumed: approved and posted PVs with fully
 * approved petty cash (the default), or posted only (posted PVs, and petty
 * cash with a posting date).
 */
export const CONSUMPTION_STAGES = ["approved", "posted"] as const;
export type ConsumptionStage = (typeof CONSUMPTION_STAGES)[number];

export const CONSUMPTION_STAGE_LABEL: Record<ConsumptionStage, string> = {
  approved: "Approved & posted",
  posted: "Posted only",
};

/** Where consumption is drawn from. Picked on the page, not on the server. */
export const CONSUMPTION_SOURCES = ["all", "pv", "pettyCash"] as const;
export type ConsumptionSource = (typeof CONSUMPTION_SOURCES)[number];

export const CONSUMPTION_SOURCE_LABEL: Record<ConsumptionSource, string> = {
  all: "All",
  pv: "PVs",
  pettyCash: "Petty cash",
};

/** Adds MVR amounts in whole laari, so float noise never reaches a total. */
export const sumMvr = (values: readonly number[]) =>
  values.reduce((sum, v) => sum + Math.round(v * 100), 0) / 100;

export const MONTH_LABELS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
] as const;
