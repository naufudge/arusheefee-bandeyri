import { PERMISSIONS, type Permission } from "@/lib/permissions";

// Modules the global search covers, in the order their groups are shown.
export const SEARCH_MODULES = [
  "pv",
  "pettycash",
  "gsr",
  "pcrecon",
  "priceeval",
  "assetcreation",
  "asset",
  "neelan",
  "procurement",
  "recurringPayment",
  "salary",
  "cea",
  "fiyes",
  "stock",
] as const;

export type SearchModule = (typeof SEARCH_MODULES)[number];

// A module is searched only for users who can read it.
export const SEARCH_MODULE_PERMISSION: Record<SearchModule, Permission> = {
  pv: PERMISSIONS.PV_READ,
  pettycash: PERMISSIONS.PETTYCASH_READ,
  gsr: PERMISSIONS.GSR_READ,
  pcrecon: PERMISSIONS.PCRECON_READ,
  priceeval: PERMISSIONS.PRICEEVAL_READ,
  assetcreation: PERMISSIONS.ASSETCREATION_READ,
  asset: PERMISSIONS.ASSET_READ,
  neelan: PERMISSIONS.NEELAN_READ,
  procurement: PERMISSIONS.PROCUREMENT_READ,
  recurringPayment: PERMISSIONS.RECURRING_READ,
  salary: PERMISSIONS.SALARY_READ,
  cea: PERMISSIONS.CEA_READ,
  fiyes: PERMISSIONS.FIYES_READ,
  stock: PERMISSIONS.STOCK_READ,
};

export const SEARCH_MODULE_LABEL: Record<SearchModule, string> = {
  pv: "Payment vouchers",
  pettycash: "Petty cash",
  gsr: "GSR forms",
  pcrecon: "PC reconciliations",
  priceeval: "Price evaluations",
  assetcreation: "Asset creation forms",
  asset: "Asset register",
  neelan: "Neelan / disposal",
  procurement: "Procurements",
  recurringPayment: "Recurring payments",
  salary: "Salary",
  cea: "CEA forms",
  fiyes: "Fiyes returns",
  stock: "Stock items",
};

/** Results per group in the mixed view, and when scoped to one module. */
export const SEARCH_LIMIT = 5;
export const SEARCH_SCOPED_LIMIT = 25;

export const SEARCH_MIN_LENGTH = 2;
export const SEARCH_MAX_LENGTH = 100;
