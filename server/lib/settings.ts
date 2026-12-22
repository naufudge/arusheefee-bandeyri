import type { PrismaClient } from "@prisma/client";
import type { AssetCoding } from "@/lib/asset-creation";

// Works with both the client and a transaction client.
type Db = Pick<PrismaClient, "appSetting">;

export const GST_RATE_KEY = "gst_rate";

/** Used only if the setting row is missing (the migration seeds it). */
const DEFAULT_GST_RATE = 8;

/** The global GST rate, as a percentage (e.g. 8). */
export async function getGstRate(db: Db): Promise<number> {
  const row = await db.appSetting.findUnique({ where: { key: GST_RATE_KEY } });
  const rate = row ? Number(row.value) : NaN;
  return Number.isFinite(rate) ? rate : DEFAULT_GST_RATE;
}

/** Setting key for each part of the asset creation form's SAP coding. */
export const ASSET_CODING_KEYS: Record<keyof AssetCoding, string> = {
  agencyName: "asset_agency_name",
  businessArea: "asset_business_area",
  costCentre: "asset_cost_centre",
  fund: "asset_fund",
  functionalArea: "asset_functional_area",
};

/** Used only if a setting row is missing (the migration seeds them). */
const DEFAULT_ASSET_CODING: AssetCoding = {
  agencyName: "National Archives",
  businessArea: "1506",
  costCentre: "C15069999",
  fund: "GOM",
  functionalArea: "S067005001001001",
};

/** Financial Executive printed on CEA forms (Settings → General). */
export interface CeaFe {
  nameEn: string;
  nameDv: string;
  designationEn: string;
  designationDv: string;
}

export const CEA_FE_KEYS: Record<keyof CeaFe, string> = {
  nameEn: "cea_fe_name_en",
  nameDv: "cea_fe_name_dv",
  designationEn: "cea_fe_designation_en",
  designationDv: "cea_fe_designation_dv",
};

export async function getCeaFe(db: Db): Promise<CeaFe> {
  const rows = await db.appSetting.findMany({
    where: { key: { in: Object.values(CEA_FE_KEYS) } },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return {
    nameEn: byKey.get(CEA_FE_KEYS.nameEn) ?? "",
    nameDv: byKey.get(CEA_FE_KEYS.nameDv) ?? "",
    designationEn: byKey.get(CEA_FE_KEYS.designationEn) ?? "",
    designationDv: byKey.get(CEA_FE_KEYS.designationDv) ?? "",
  };
}

/** The parent ministry, printed in form headings such as NL01 (Settings → General). */
export interface ParentMinistry {
  nameEn: string;
  nameDv: string;
}

export const PARENT_MINISTRY_KEYS: Record<keyof ParentMinistry, string> = {
  nameEn: "parent_ministry_en",
  nameDv: "parent_ministry_dv",
};

export async function getParentMinistry(db: Db): Promise<ParentMinistry> {
  const rows = await db.appSetting.findMany({
    where: { key: { in: Object.values(PARENT_MINISTRY_KEYS) } },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  return {
    nameEn: byKey.get(PARENT_MINISTRY_KEYS.nameEn) ?? "",
    nameDv: byKey.get(PARENT_MINISTRY_KEYS.nameDv) ?? "",
  };
}

/** The office stamp printed on signed CEA forms, as an image data URL. */
export const OFFICE_STAMP_KEY = "office_stamp";

export async function getOfficeStamp(db: Db): Promise<string | null> {
  const row = await db.appSetting.findUnique({ where: { key: OFFICE_STAMP_KEY } });
  return row?.value || null;
}

/**
 * The GL codes a new month's salary starts with, in order (Salary settings).
 * Stored as a JSON array of codes, like PV templates.
 */
export const SALARY_GL_CODES_KEY = "salary_gl_codes";

export async function getSalaryGlCodes(db: Pick<PrismaClient, "appSetting" | "glAccount">): Promise<number[]> {
  const row = await db.appSetting.findUnique({ where: { key: SALARY_GL_CODES_KEY } });
  let saved: number[] = [];
  try {
    const parsed: unknown = JSON.parse(row?.value ?? "[]");
    if (Array.isArray(parsed)) saved = parsed.filter((c): c is number => Number.isInteger(c));
  } catch {
    saved = [];
  }
  if (saved.length === 0) return [];
  // Codes deleted from the chart since are left out.
  const live = await db.glAccount.findMany({ where: { code: { in: saved } }, select: { code: true } });
  const known = new Set(live.map((a) => a.code));
  return saved.filter((c) => known.has(c));
}

/** The SAP coding new asset creation forms start with. */
export async function getAssetCoding(db: Db): Promise<AssetCoding> {
  const rows = await db.appSetting.findMany({
    where: { key: { in: Object.values(ASSET_CODING_KEYS) } },
  });
  const byKey = new Map(rows.map((r) => [r.key, r.value]));
  const coding = { ...DEFAULT_ASSET_CODING };
  for (const field of Object.keys(ASSET_CODING_KEYS) as (keyof AssetCoding)[]) {
    const value = byKey.get(ASSET_CODING_KEYS[field])?.trim();
    if (value) coding[field] = value;
  }
  return coding;
}
