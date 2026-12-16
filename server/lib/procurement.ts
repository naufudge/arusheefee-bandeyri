import type { Prisma, PrismaClient } from "@prisma/client";
import type { Session } from "next-auth";
import { TRPCError } from "@trpc/server";
import {
  BANDEYRI_GSR_FILE_TYPE,
  CEA_SIGNED_FILE_TYPE,
  isAssetOnlyStage,
  PO_FILE_TYPES,
  type ProcurementDocType,
} from "@/lib/procurement";
import { hasPermission, type Permission } from "@/lib/permissions";
import { computeComparison, ratesByPosition } from "@/lib/price-eval";
import { peSource, resolveCea } from "@/lib/cea";
import { formNumRange } from "@/lib/asset-creation";
import { periodLabel } from "@/lib/recurring-payment";
import { recurringBundleDocs } from "./recurring-payment";

type Db = Pick<PrismaClient, "procurement" | "gSRForm" | "priceEvaluation">;

/**
 * Checks a document can join `procurementId`: the procurement exists, it's
 * an asset purchase if the document is asset-only (asset creation form,
 * asset), and for the one-per-procurement types (GSR, price evaluation) the
 * slot is free. A no-op when no procurement is given.
 *
 * Pass the caller's `permissions` when a document is being created straight
 * into a procurement: adding to one needs `procurement:update`, the same as
 * linking from the procurement page.
 */
export async function assertProcurementSlot(
  db: Db,
  procurementId: string | null | undefined,
  type: ProcurementDocType,
  permissions?: readonly string[] | null,
): Promise<void> {
  if (!procurementId) return;
  if (permissions !== undefined && !(permissions ?? []).includes("procurement:update")) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "You need permission to edit procurements to add a document to one.",
    });
  }

  const procurement = await db.procurement.findUnique({
    where: { id: procurementId },
    select: {
      title: true,
      isAsset: true,
      gsrForm: { select: { gsrFormNum: true } },
      priceEvaluation: { select: { evalNum: true } },
      capitalExpenditure: { select: { ceaNum: true } },
    },
  });
  if (!procurement) {
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "That procurement no longer exists.",
    });
  }
  if (isAssetOnlyStage(type) && !procurement.isAsset) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" isn't an asset purchase. Mark it as one first.`,
    });
  }
  if (type === "gsr" && procurement.gsrForm) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has GSR form ${procurement.gsrForm.gsrFormNum}. Unlink it first.`,
    });
  }
  if (type === "cea" && procurement.capitalExpenditure) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has CEA form ${procurement.capitalExpenditure.ceaNum}. Unlink it first.`,
    });
  }
  if (type === "priceEvaluation" && procurement.priceEvaluation) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${procurement.title}" already has price evaluation ${procurement.priceEvaluation.evalNum}. Unlink it first.`,
    });
  }
}

/**
 * A stock purchase's requisition must be a Purchase for stock GSR, and only
 * a stock purchase takes one. A no-op when no procurement is given.
 */
export async function assertGsrFitsProcurement(
  db: Pick<PrismaClient, "procurement">,
  procurementId: string | null | undefined,
  stockPurpose: string,
): Promise<void> {
  if (!procurementId) return;
  const p = await db.procurement.findUnique({ where: { id: procurementId }, select: { title: true, isStock: true } });
  if (!p) return; // assertProcurementSlot reports a missing procurement
  if (p.isStock && stockPurpose !== "PURCHASE") {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${p.title}" is a purchase for stock: set the GSR's requisition type to Purchase for stock.`,
    });
  }
  if (!p.isStock && stockPurpose === "PURCHASE") {
    throw new TRPCError({
      code: "CONFLICT",
      message: `"${p.title}" isn't a purchase for stock. Mark it as one first, or start a procurement from the GSR.`,
    });
  }
}

/** PO numbers are matched exactly, without surrounding spaces. */
export const tidyPoNum = (po: string | null | undefined) => po?.trim() || null;

/**
 * A PV with a PO number belongs to the procurement holding that PO number.
 * Returns the procurement the PV goes in: the PO's, else `current`. Refuses
 * a PV whose PO number and procurement disagree, rather than moving it.
 *
 * Joining by PO number needs no procurement permission: the procurement's
 * own editors set the PO number, and the PV only carries it.
 */
export async function pvProcurementId(
  db: Pick<PrismaClient, "procurement">,
  poNum: string | null | undefined,
  current: string | null | undefined,
): Promise<string | null> {
  const po = tidyPoNum(poNum);
  if (!po) return current ?? null;
  const owner = await db.procurement.findUnique({ where: { poNum: po }, select: { id: true, title: true } });
  if (owner && (!current || current === owner.id)) return owner.id;

  const cur = current
    ? await db.procurement.findUnique({ where: { id: current }, select: { title: true, poNum: true } })
    : null;
  if (owner) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `PO ${po} belongs to procurement "${owner.title}", not "${cur?.title ?? "this one"}". Check the PV's PO number.`,
    });
  }
  if (cur?.poNum) {
    throw new TRPCError({
      code: "CONFLICT",
      message: `Procurement "${cur.title}" is for PO ${cur.poNum}, but the PV's PO number is ${po}. Check the PV's PO number.`,
    });
  }
  return current ?? null;
}

/** Where a PV belongs: a procurement, a recurring payment period, or neither. */
export type PvLink = { procurementId: string | null; recurringPaymentPeriodId: string | null };

const periodLinkSelect = {
  id: true,
  poNum: true,
  periodStart: true,
  recurringPayment: { select: { name: true, frequency: true } },
} as const;

/**
 * pvProcurementId for both kinds of payment. A PO number held by a recurring
 * payment period puts the PV there; otherwise the procurement rules apply.
 * Refuses a PV whose PO number and current link disagree, rather than
 * moving it.
 */
export async function resolvePvLink(
  db: Pick<PrismaClient, "procurement" | "recurringPaymentPeriod">,
  poNum: string | null | undefined,
  current: Partial<PvLink>,
): Promise<PvLink> {
  const po = tidyPoNum(poNum);
  const curProcurement = current.procurementId ?? null;
  const curPeriod = current.recurringPaymentPeriodId ?? null;
  if (curProcurement && curPeriod) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "A PV pays a procurement or a recurring payment, not both." });
  }
  const name = (p: { periodStart: Date; recurringPayment: { name: string; frequency: "MONTHLY" | "ANNUAL" } }) =>
    `${p.recurringPayment.name} · ${periodLabel(p.recurringPayment.frequency, p.periodStart)}`;

  const owner = po
    ? await db.recurringPaymentPeriod.findUnique({ where: { poNum: po }, select: periodLinkSelect })
    : null;
  if (owner) {
    if (curProcurement) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `PO ${po} belongs to recurring payment ${name(owner)}, not a procurement. Check the PV's PO number.`,
      });
    }
    if (curPeriod && curPeriod !== owner.id) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `PO ${po} belongs to recurring payment ${name(owner)}. Check the PV's PO number.`,
      });
    }
    return { procurementId: null, recurringPaymentPeriodId: owner.id };
  }

  if (curPeriod) {
    const cur = await db.recurringPaymentPeriod.findUnique({ where: { id: curPeriod }, select: periodLinkSelect });
    if (!cur) throw new TRPCError({ code: "BAD_REQUEST", message: "That recurring payment no longer exists." });
    if (po && cur.poNum && cur.poNum !== po) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `${name(cur)} is for PO ${cur.poNum}, but the PV's PO number is ${po}. Check the PV's PO number.`,
      });
    }
    const procurement = po ? await db.procurement.findUnique({ where: { poNum: po }, select: { title: true } }) : null;
    if (procurement) {
      throw new TRPCError({
        code: "CONFLICT",
        message: `PO ${po} belongs to procurement "${procurement.title}", not ${name(cur)}. Check the PV's PO number.`,
      });
    }
    return { procurementId: null, recurringPaymentPeriodId: curPeriod };
  }

  return { procurementId: await pvProcurementId(db, po, curProcurement), recurringPaymentPeriodId: null };
}

/**
 * A received PO's payment request that's still open: no PV has joined the
 * procurement and Budget staff haven't closed it. Mirrors paymentRequestState.
 */
export const openPaymentRequestWhere = {
  poReceivedAt: { not: null },
  paymentRequestClosedAt: null,
  pvs: { none: {} },
} satisfies Prisma.ProcurementWhereInput;

/** A document a PV's PDF carries from its procurement. */
type PvBundleFile = { id: number; mimeType: string | null; originalName: string | null; description: string };
export type PvBundleDoc =
  | { kind: "files"; label: string; files: PvBundleFile[] }
  | { kind: "assetCreation" | "priceEval" | "gsr"; label: string; num: string };

const bundleFile = ({ id, mimeType, originalName, description }: PvBundleFile): PvBundleFile => ({
  id,
  mimeType,
  originalName,
  description,
});

type BundleDb = Pick<PrismaClient, "pV" | "procurement" | "attachment" | "recurringPaymentPeriod">;

/**
 * A PV's reference documents, in print order. For a procurement: invoices,
 * the PO, the signed CEA, asset creation, the Bandeyri GSR approval, the
 * price evaluation, the GSR. For a recurring payment: invoices, the PO, the
 * internal memo, the agreement. Null when the PV is in neither, or has
 * attachments of its own (those are then its reference documents). Anyone
 * who can read the PV gets all of them (pvBundleScope opens them).
 */
export async function pvBundleDocs(
  db: BundleDb,
  pv: { id: string; procurementId: string | null; recurringPaymentPeriodId: string | null },
): Promise<{ docs: PvBundleDoc[] } | null> {
  if (!pv.procurementId && !pv.recurringPaymentPeriodId) return null;
  if ((await db.attachment.count({ where: { reference_type: "pv", reference_id: pv.id } })) > 0) return null;
  if (pv.recurringPaymentPeriodId) return recurringBundleDocs(db, pv.recurringPaymentPeriodId);
  if (!pv.procurementId) return null;
  const procurementId = pv.procurementId;
  const p = await db.procurement.findUnique({
    where: { id: procurementId },
    select: {
      gsrForm: { select: { gsrFormNum: true } },
      priceEvaluation: { select: { evalNum: true } },
      capitalExpenditure: { select: { id: true, ceaNum: true, status: true } },
      // One PDF per set, fetched by any of its form numbers.
      assetCreations: {
        select: { forms: { select: { formNum: true }, orderBy: { position: "asc" }, take: 1 } },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!p) return null;
  const docs: PvBundleDoc[] = [];
  const select = { id: true, mimeType: true, originalName: true, description: true, reference_type: true } as const;

  const files = await db.attachment.findMany({
    where: {
      reference_id: procurementId,
      reference_type: { in: [PO_FILE_TYPES.invoice, PO_FILE_TYPES.po, BANDEYRI_GSR_FILE_TYPE] },
    },
    select,
    orderBy: { id: "asc" },
  });
  const fileGroup = (type: string, label: string) => {
    const group = files.filter((f) => f.reference_type === type).map(bundleFile);
    if (group.length) docs.push({ kind: "files", label, files: group });
  };

  fileGroup(PO_FILE_TYPES.invoice, "Invoice");
  fileGroup(PO_FILE_TYPES.po, "Purchase order");
  // The CEA only once its final signed copy is uploaded, and as that copy.
  const cea = p.capitalExpenditure;
  if (cea?.status === "COMPLETED") {
    const signed = await db.attachment.findMany({
      where: { reference_type: CEA_SIGNED_FILE_TYPE, reference_id: cea.id },
      select,
      orderBy: { id: "asc" },
    });
    if (signed.length) docs.push({ kind: "files", label: `Signed CEA ${cea.ceaNum}`, files: signed.map(bundleFile) });
  }
  for (const set of p.assetCreations) {
    const num = set.forms[0]?.formNum;
    if (num) docs.push({ kind: "assetCreation", label: `Asset creation form ${num}`, num });
  }
  fileGroup(BANDEYRI_GSR_FILE_TYPE, "Bandeyri GSR approval");
  if (p.priceEvaluation) {
    const num = p.priceEvaluation.evalNum;
    docs.push({ kind: "priceEval", label: `Price evaluation ${num}`, num });
  }
  if (p.gsrForm) {
    const num = p.gsrForm.gsrFormNum;
    docs.push({ kind: "gsr", label: `GSR ${num}`, num });
  }
  return { docs };
}

/**
 * What a PV's documents let anyone who can read the PV open, even without
 * each module's own permission: its forms, its files, and the price
 * evaluation's quotations. Null when the PV has no such documents.
 */
export async function pvBundleScope(db: BundleDb, pvNum: string) {
  const pv = await db.pV.findUnique({
    where: { pvNum },
    select: { id: true, procurementId: true, recurringPaymentPeriodId: true },
  });
  const bundle = pv ? await pvBundleDocs(db, pv) : null;
  if (!pv || !bundle) return null;
  const forms = new Set<string>();
  const fileIds = new Set<number>();
  for (const d of bundle.docs) {
    if (d.kind === "files") d.files.forEach((f) => fileIds.add(f.id));
    else forms.add(`${d.kind}:${d.num}`);
  }
  const priceEvalId = bundle.docs.some((d) => d.kind === "priceEval") && pv.procurementId
    ? ((await db.procurement.findUnique({ where: { id: pv.procurementId }, select: { priceEvaluation: { select: { id: true } } } }))
        ?.priceEvaluation?.id ?? null)
    : null;
  return { forms, fileIds, priceEvalId };
}

/**
 * A form's PDF data: the module's read permission, or pv:read when the form
 * is one of that PV's documents.
 */
export async function assertFormPdfAccess(
  db: BundleDb,
  session: Session,
  perm: Permission,
  pvNum: string | undefined,
  form: { kind: Exclude<PvBundleDoc["kind"], "files">; num: string },
): Promise<void> {
  if (hasPermission(session, perm)) return;
  if (pvNum && hasPermission(session, "pv:read")) {
    const scope = await pvBundleScope(db, pvNum);
    if (scope?.forms.has(`${form.kind}:${form.num}`)) return;
  }
  throw new TRPCError({ code: "FORBIDDEN", message: `Missing permission: ${perm}` });
}

/**
 * An attachment opened from a PV's documents (app/api/attachment): one of
 * its files, or a quotation of its price evaluation. The caller checks pv:read.
 */
export async function pvBundleAllowsAttachment(
  db: BundleDb,
  pvNum: string,
  attachment: { id?: number; reference_type: string; reference_id: string | null },
): Promise<boolean> {
  const scope = await pvBundleScope(db, pvNum);
  if (!scope) return false;
  if (attachment.id !== undefined && scope.fileIds.has(attachment.id)) return true;
  return (
    attachment.reference_type === "price_evaluation" &&
    !!scope.priceEvalId &&
    attachment.reference_id === scope.priceEvalId
  );
}

/** What a new PV takes from its procurement's forms (see pvPrefillFrom). */
export type PvPrefill = {
  poNum: string;
  title: string;
  vendor: string | null;
  notes: string;
  /** The chosen vendor's quote currency when it isn't MVR; else null (stays MVR). */
  currency: string | null;
  businessArea: number | null;
  glCode: number | null;
  /** Expected total in the PV's currency. */
  total: number | null;
  /** One per invoice uploaded in the PO stage (at least one line). */
  invoices: { invoiceNumber: string | null; comments: string }[];
  /** The forms the values came from, e.g. "price evaluation 2026-901". */
  sources: string[];
};

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * The values a new PV can take from a procurement's earlier forms: price
 * evaluation first, then the CEA, then asset creation. Null unless the PO
 * has been received (the payment request stage).
 */
export async function pvPrefillFrom(
  db: Pick<PrismaClient, "procurement" | "attachment">,
  by: { poNum: string } | { procurementId: string },
): Promise<PvPrefill | null> {
  let where: Prisma.ProcurementWhereUniqueInput;
  if ("procurementId" in by) {
    where = { id: by.procurementId };
  } else {
    const po = tidyPoNum(by.poNum);
    if (!po) return null;
    where = { poNum: po };
  }
  const p = await db.procurement.findUnique({
    where,
    select: {
      id: true,
      title: true,
      poNum: true,
      poReceivedAt: true,
      priceEvaluation: {
        select: {
          evalNum: true,
          section: true,
          budgetBalance: true,
          gstRate: true,
          selectedVendor: true,
          glAccountId: true,
          glAccount: { select: { code: true, longTextEn: true } },
          vendors: {
            select: { id: true, position: true, name: true, currency: true, exchangeRate: true, chargesGst: true, discountPercent: true },
            orderBy: { position: "asc" },
          },
          items: { select: { name: true, qty: true, quotes: { select: { vendorId: true, rate: true } } }, orderBy: { position: "asc" } },
        },
      },
      capitalExpenditure: {
        select: {
          ceaNum: true,
          status: true,
          businessArea: true,
          section: true,
          glAccountId: true,
          budgetBalance: true,
          glAccount: { select: { code: true, longTextEn: true } },
          items: true,
        },
      },
      assetCreations: {
        select: {
          businessArea: true,
          vendor: true,
          originalValue: true,
          glAccount: { select: { code: true } },
          forms: { select: { formNum: true }, orderBy: { position: "asc" } },
        },
        orderBy: { createdAt: "asc" },
      },
    },
  });
  if (!p?.poNum || !p.poReceivedAt) return null;

  const sources = new Set<string>();
  const pe = p.priceEvaluation;
  const cea = p.capitalExpenditure;
  const sets = p.assetCreations;
  const firstSet = sets[0];
  const setLabel = firstSet ? `asset creation form ${formNumRange(firstSet.forms.map((f) => f.formNum))}` : "";

  // Price evaluation: the chosen vendor, and its total in its own currency.
  const chosen = pe && pe.selectedVendor != null ? pe.vendors.find((v) => v.position === pe.selectedVendor) : undefined;
  let peTotal: number | null = null;
  if (pe && chosen) {
    const items = pe.items.map((it) => ({ qty: it.qty, rates: ratesByPosition(pe.vendors, it.quotes) }));
    const native = pe.vendors.map((v) => ({ ...v, exchangeRate: 1 }));
    const totals = computeComparison(items, native, pe.gstRate).vendors[chosen.position];
    if (totals?.quotedAny) peTotal = totals.total;
  }
  const resolved = cea ? resolveCea(cea, pe ? peSource(pe) : null) : null;
  const setsTotal = sets.reduce<number | null>(
    (sum, s) => (s.originalValue != null ? (sum ?? 0) + s.originalValue * s.forms.length : sum),
    null,
  );

  const pick = <T,>(...options: [T | null | undefined, string][]): T | null => {
    for (const [value, source] of options) {
      if (value != null && value !== "") {
        if (source) sources.add(source);
        return value;
      }
    }
    return null;
  };
  const peLabel = pe ? `price evaluation ${pe.evalNum}` : "";
  const ceaLabel = cea ? `CEA ${cea.ceaNum}` : "";

  const vendor = pick([chosen?.name, peLabel], [sets.find((s) => s.vendor?.trim())?.vendor?.trim(), setLabel]);
  // A foreign total only comes with its own currency, from the evaluation.
  const currency = chosen && chosen.currency.toUpperCase() !== "MVR" ? chosen.currency : null;
  const total = pick(
    [peTotal, peLabel],
    [currency ? null : resolved?.total, ceaLabel],
    [currency ? null : setsTotal != null ? round2(setsTotal) : null, setLabel],
  );
  const glCode = pick([pe?.glAccount.code, peLabel], [resolved?.glAccount?.code, ceaLabel], [firstSet?.glAccount.code, setLabel]);
  const area = (s: string | undefined) => (s && /^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
  const businessArea = pick([area(cea?.businessArea), ceaLabel], [area(firstSet?.businessArea), setLabel]);

  // Each invoice from the PO stage. Its number is what was typed at upload;
  // without one the description is just the file name.
  const files = await db.attachment.findMany({
    where: { reference_id: p.id, reference_type: PO_FILE_TYPES.invoice },
    select: { description: true, originalName: true },
    orderBy: { id: "asc" },
  });
  const invoices = (files.length ? files : [null]).map((f) => {
    const typed = f?.description.trim();
    // Comments match the notes: the procurement's title.
    return { invoiceNumber: typed && typed !== f?.originalName ? typed : null, comments: p.title };
  });
  if (files.length) sources.add("the PO's invoices");

  return {
    poNum: p.poNum,
    title: p.title,
    vendor,
    notes: p.title,
    currency,
    businessArea,
    glCode,
    total,
    invoices,
    sources: [...sources],
  };
}

/** Shown on a document's own page, linking back to its procurement. */
export const procurementBackLink = {
  select: { id: true, title: true },
} as const;
