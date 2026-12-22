// Neelan / disposal forms (Ministry of Finance form NL01), shared by the
// server, the pages and the PDF.

import { dhivehiDate } from "@/lib/week";

/** Form numbers are "NL-YYYY-N", e.g. "NL-2026-4". */
export const NEELAN_NUM_FORMAT = /^NL-(\d{4})-(\d+)$/;

export function nextNeelanNum(year: number, existing: string[]): string {
  let max = 0;
  for (const num of existing) {
    const m = NEELAN_NUM_FORMAT.exec(num.trim());
    if (m && Number(m[1]) === year) max = Math.max(max, Number(m[2]));
  }
  return `NL-${year}-${max + 1}`;
}

/** A form's name in lists: its number within its year, e.g. "NL-2026-3" → "Neelan 03". */
export function neelanTitle(num: string): string {
  const m = NEELAN_NUM_FORMAT.exec(num.trim());
  return m ? `Neelan ${m[2].padStart(2, "0")}` : num;
}

/** The FE-signed paper copy: Attachments on the form's id. */
export const NEELAN_FE_FILE_TYPE = "neelan_fe_signed";

export type NeelanKind = "NEELAN" | "DISPOSAL";
export type NeelanStatus = "DRAFT" | "PENDING_CHECK" | "PENDING_FE" | "PENDING_SEND" | "SENT" | "COMPLETED";

export const NEELAN_KIND_LABEL: Record<NeelanKind, string> = { NEELAN: "Neelan", DISPOSAL: "Disposal" };

export const NEELAN_STATUS_LABEL: Record<NeelanStatus, string> = {
  DRAFT: "Draft",
  PENDING_CHECK: "Awaiting check",
  PENDING_FE: "Awaiting FE approval",
  PENDING_SEND: "Awaiting sign-off",
  SENT: "Sent for neelan",
  COMPLETED: "Completed",
};

/** The in-app signatories, as NL01 labels them. The FE signs on paper. */
export const NEELAN_ROLES = [
  { key: "preparedBy", en: "Prepared by", dv: "ތައްޔާރުކުރި މުވައްޒަފުގެ" },
  { key: "checkedBy", en: "Checked by", dv: "ޗެކުކުރި މުވައްޒަފުގެ" },
  { key: "sentBy", en: "Sent for neelan by", dv: "ތަކެތި ނީލަމަށް ނުވަތަ ނައްތާލުމަށް ފޮނުވި" },
] as const;

/** Statuses a form is waiting on someone in. */
export const isNeelanPending = (status: string) =>
  status === "PENDING_CHECK" || status === "PENDING_FE" || status === "PENDING_SEND";

/** Once sent, the photos are what went to the portal: they're fixed. */
export const neelanPhotosLocked = (status: string) => status === "SENT" || status === "COMPLETED";

/** What NL01 asks to be written when a value isn't known. */
export const UNKNOWN_DV = "އެގެން ނެތް";

// Instants are read in Maldives time (UTC+5, no daylight saving).
const MALDIVES_OFFSET_MS = 5 * 60 * 60 * 1000;

/** A timestamp's Maldives date in Dhivehi, e.g. "15 އޮގަސްޓް 2026". */
export const neelanDateDv = (at: Date | string) =>
  dhivehiDate(new Date(new Date(at).getTime() + MALDIVES_OFFSET_MS));

/**
 * How long the asset was in use, as NL01 prints it: whole years ("13 އަހަރު"),
 * months under a year. A year-only acquisition date counts calendar years.
 */
export function usageDv(date: Date | string | null, precision: "YEAR" | "FULL", asOf: Date): string {
  if (!date) return UNKNOWN_DV;
  const from = new Date(date);
  const now = new Date(asOf.getTime() + MALDIVES_OFFSET_MS);
  if (precision === "YEAR") {
    const years = now.getUTCFullYear() - from.getUTCFullYear();
    return years >= 1 ? `${years} އަހަރު` : "އަހަރަކަށް ވުރެ މަދު";
  }
  let months = (now.getUTCFullYear() - from.getUTCFullYear()) * 12 + (now.getUTCMonth() - from.getUTCMonth());
  if (now.getUTCDate() < from.getUTCDate()) months -= 1;
  if (months >= 12) return `${Math.floor(months / 12)} އަހަރު`;
  return months >= 1 ? `${months} މަސް` : "މަހަކަށް ވުރެ މަދު";
}

export interface SnapshotAsset {
  assetNum: string;
  SAPassetNum: string | null;
  classification: string | null;
  price: number | null;
  date: Date | string | null;
  datePrecision: "YEAR" | "FULL";
}

const orUnknown = (s: string | null | undefined) => s?.trim() || UNKNOWN_DV;

/** The printed columns an asset gives its NL01 row. */
export function assetSnapshot(asset: SnapshotAsset, asOf: Date) {
  return {
    inventoryNo: asset.assetNum,
    sapNo: orUnknown(asset.SAPassetNum),
    assetCode: orUnknown(asset.classification),
    value: asset.price,
    usageDv: usageDv(asset.date, asset.datePrecision, asOf),
  };
}

export interface NeelanSendCheck {
  items: { nameDv: string; reason: string }[];
  checkedById: string | null;
  sentById: string | null;
  feNameDv: string | null;
  feDesignationDv: string | null;
  ministryDv: string;
  /** The assigned signatories, for their Dhivehi names. */
  signatories: { label: string; name: string; dhivehiName: string | null; dhivehiDesignation: string | null }[];
}

const blank = (s: string | null | undefined) => !s?.trim();

/** Why a draft can't be sent for checking yet, or null. */
export function neelanSendProblem(f: NeelanSendCheck): string | null {
  if (f.items.length === 0) return "Add at least one asset.";
  const unnamed = f.items.filter((it) => blank(it.nameDv)).length;
  if (unnamed) return `Enter the Dhivehi name of ${unnamed === 1 ? "1 asset" : `${unnamed} assets`}.`;
  const noReason = f.items.filter((it) => blank(it.reason)).length;
  if (noReason) return `Enter the reason for ${noReason === 1 ? "1 asset" : `${noReason} assets`}.`;
  if (!f.checkedById) return "Choose who checks the form.";
  if (!f.sentById) return "Choose who sends it for neelan.";
  if (blank(f.feNameDv) || blank(f.feDesignationDv)) return "Enter the FE's name and designation in Dhivehi.";
  if (blank(f.ministryDv)) return "Set the parent ministry's Dhivehi name in Settings → General.";
  for (const s of f.signatories) {
    if (blank(s.dhivehiName) || blank(s.dhivehiDesignation)) {
      return `${s.name} (${s.label}) needs a Dhivehi name and designation. Add them in Settings → Staff.`;
    }
  }
  return null;
}

/** Why the last signature can't happen yet, or null. */
export function neelanPhotoProblem(missing: number): string | null {
  if (missing === 0) return null;
  return `${missing === 1 ? "1 asset needs" : `${missing} assets need`} a photo before the form is sent for neelan.`;
}
