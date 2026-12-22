import type { PrismaClient } from "@prisma/client";
import { router, protectedProcedure } from "../trpc";
import { globalSearchSchema } from "../schemas/search.schema";
import {
  caseVariants,
  containsCi,
  exactly,
  isoDate,
  joinList,
  matchedOn,
  rankHits,
} from "../lib/search";
import { hasPermission } from "@/lib/permissions";
import {
  SEARCH_LIMIT,
  SEARCH_MODULES,
  SEARCH_MODULE_PERMISSION,
  SEARCH_SCOPED_LIMIT,
  type SearchModule,
} from "@/lib/search";
import { pvTotal } from "@/utils/currency";
import { MONTH_NAMES, returnTitle } from "@/lib/fiyes";
import { stockNameKey } from "../lib/stock";
import { FREQUENCY_LABEL, periodHref, periodLabel } from "@/lib/recurring-payment";
import { salaryPeriodLabel } from "@/lib/salary";
import { ACTIVE_ASSET } from "@/lib/assets";

type Args = { db: PrismaClient; q: string; take: number; limit: number };

const enc = encodeURIComponent;
const dot = (...parts: (string | null | undefined)[]) =>
  parts.filter((p) => p && p.trim()).join(" · ") || null;

// Each searcher: one exact-number lookup plus one newest-first substring
// query, both with narrow selects (no staff rows, comments or figures).

async function searchPv({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    pvNum: true,
    vendor: true,
    notes: true,
    date: true,
    createdAt: true,
    status: true,
    parkedDate: true,
    poNum: true,
    transferNum: true,
    exchangeRate: true,
    invoices: { select: { invoiceNumber: true, invoiceTotal: true } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.pV.findMany({ where: { pvNum: exactly(q) }, select, take: 1 }),
    db.pV.findMany({
      where: {
        OR: [
          { pvNum: containsCi(q) },
          { vendor: containsCi(q) },
          { notes: containsCi(q) },
          { poNum: containsCi(q) },
          { transferNum: containsCi(q) },
          { invoices: { some: { invoiceNumber: containsCi(q) } } },
        ],
      },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date, r.createdAt]);
  return {
    module: "pv" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/pv/${enc(r.pvNum)}`,
      num: r.pvNum,
      title: r.vendor,
      subtitle: r.notes,
      note: matchedOn(q, [r.pvNum, r.vendor, r.notes], [
        ["PO", r.poNum],
        ["Transfer", r.transferNum],
        ...r.invoices.map((i): [string, string | null] => ["Invoice", i.invoiceNumber]),
      ]),
      date: isoDate(r.date),
      status: r.status,
      parked: r.parkedDate != null,
      amountMvr: pvTotal(r).mvr,
    })),
  };
}

async function searchPettyCash({ db, q, take, limit }: Args) {
  const role = { select: { isApproved: true } } as const;
  const select = {
    id: true,
    pettyCashNum: true,
    previousNums: true,
    date: true,
    createdAt: true,
    formNum: true,
    sectionUnit: true,
    systemApproved: true,
    handledBy: role,
    procurementApprovedBy: role,
    budgetCheckedBy: role,
    balanceHandedOverBy: role,
    balanceCollectedBy: role,
    items: { select: { name: true, nameDhivehi: true } },
  } as const;
  // previousNums is a String[], which only matches whole values.
  const previous = { previousNums: { hasSome: caseVariants(q) } };
  const [exact, rows] = await Promise.all([
    db.pettyCash.findMany({
      where: { OR: [{ pettyCashNum: exactly(q) }, previous] },
      select,
      take: 1,
    }),
    db.pettyCash.findMany({
      where: {
        OR: [
          { pettyCashNum: containsCi(q) },
          previous,
          { formNum: containsCi(q) },
          { sectionUnit: containsCi(q) },
          { items: { some: { name: containsCi(q) } } },
          { items: { some: { nameDhivehi: containsCi(q) } } },
        ],
      },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date, r.createdAt]);
  const needle = q.toLowerCase();
  return {
    module: "pettycash" as const,
    hasMore,
    items: items.map((r) => {
      const roles = [
        r.handledBy,
        r.procurementApprovedBy,
        r.budgetCheckedBy,
        r.balanceHandedOverBy,
        r.balanceCollectedBy,
      ];
      const previousNum = r.previousNums.find((n) => n.toLowerCase() === needle);
      const title =
        joinList(r.items.map((i) => i.name || i.nameDhivehi)) || r.sectionUnit;
      const subtitle = dot(`Form ${r.formNum}`, r.sectionUnit);
      return {
        id: r.id,
        href: `/petty-cash/${enc(r.pettyCashNum)}`,
        num: r.pettyCashNum,
        title,
        subtitle,
        note: previousNum
          ? `Renumbered from ${previousNum}`
          : matchedOn(q, [r.pettyCashNum, title, subtitle], r.items.map(
              (i): [string, string | null] => ["Item", i.nameDhivehi],
            )),
        date: isoDate(r.date),
        approvedCount: roles.filter((x) => x?.isApproved).length,
        totalAssigned: roles.filter((x) => x !== null).length,
        systemApproved: r.systemApproved,
      };
    }),
  };
}

async function searchGsr({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    gsrFormNum: true,
    section: true,
    date: true,
    createdAt: true,
    status: true,
    items: { select: { particulars: true } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.gSRForm.findMany({ where: { gsrFormNum: exactly(q) }, select, take: 1 }),
    db.gSRForm.findMany({
      where: {
        OR: [
          { gsrFormNum: containsCi(q) },
          { section: containsCi(q) },
          { items: { some: { particulars: containsCi(q) } } },
          { items: { some: { remarks: containsCi(q) } } },
        ],
      },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date, r.createdAt]);
  return {
    module: "gsr" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/gsr/${enc(r.gsrFormNum)}`,
      num: r.gsrFormNum,
      title: joinList(r.items.map((i) => i.particulars)) || r.section,
      subtitle: r.section,
      note: null,
      date: isoDate(r.date),
      status: r.status,
    })),
  };
}

async function searchPcRecon({ db, q, take, limit }: Args) {
  const itemMatch = {
    OR: [
      { details: containsCi(q) },
      { detailsEn: containsCi(q) },
      { sourcePettyCashNum: containsCi(q) },
    ],
  };
  const select = {
    id: true,
    reportNum: true,
    periodText: true,
    weekStart: true,
    createdAt: true,
    status: true,
    // Only the first matching line, to say why the report matched.
    items: {
      where: itemMatch,
      select: { sourcePettyCashNum: true, detailsEn: true },
      take: 1,
    },
  } as const;
  const [exact, rows] = await Promise.all([
    db.pcReconciliation.findMany({ where: { reportNum: exactly(q) }, select, take: 1 }),
    db.pcReconciliation.findMany({
      where: {
        OR: [
          { reportNum: containsCi(q) },
          { periodText: containsCi(q) },
          { items: { some: itemMatch } },
        ],
      },
      select,
      orderBy: [{ weekStart: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.weekStart, r.createdAt]);
  return {
    module: "pcrecon" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/pc-reconciliation/${enc(r.reportNum)}`,
      num: r.reportNum,
      title: r.periodText,
      subtitle: null,
      note: matchedOn(q, [r.reportNum, r.periodText], [
        ["Petty cash", r.items[0]?.sourcePettyCashNum],
        ["Item", r.items[0]?.detailsEn],
      ]),
      date: isoDate(r.weekStart),
      status: r.status,
    })),
  };
}

async function searchPriceEval({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    evalNum: true,
    section: true,
    date: true,
    createdAt: true,
    status: true,
    vendors: { select: { name: true }, orderBy: { position: "asc" } },
    items: { select: { name: true }, orderBy: { position: "asc" } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.priceEvaluation.findMany({ where: { evalNum: exactly(q) }, select, take: 1 }),
    db.priceEvaluation.findMany({
      where: {
        OR: [
          { evalNum: containsCi(q) },
          { section: containsCi(q) },
          { vendors: { some: { name: containsCi(q) } } },
          { items: { some: { name: containsCi(q) } } },
        ],
      },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date, r.createdAt]);
  const needle = q.toLowerCase();
  return {
    module: "priceeval" as const,
    hasMore,
    items: items.map((r) => {
      const vendors = joinList(r.vendors.map((v) => v.name));
      return {
        id: r.id,
        href: `/price-evaluation/${enc(r.evalNum)}`,
        num: r.evalNum,
        title: joinList(r.items.map((i) => i.name)) || r.section,
        // Show the section when that's what matched, otherwise the vendors.
        subtitle: r.section.toLowerCase().includes(needle) ? r.section : vendors || null,
        note: null,
        date: isoDate(r.date),
        status: r.status,
      };
    }),
  };
}

async function searchAssetCreation({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    description1: true,
    vendor: true,
    location: true,
    createdAt: true,
    status: true,
    forms: {
      select: { formNum: true, sapAssetNum: true },
      orderBy: { position: "asc" },
    },
  } as const;
  const [exact, rows] = await Promise.all([
    db.assetCreation.findMany({
      where: {
        forms: {
          some: { OR: [{ formNum: exactly(q) }, { sapAssetNum: exactly(q) }] },
        },
      },
      select,
      take: 1,
    }),
    db.assetCreation.findMany({
      where: {
        OR: [
          { forms: { some: { formNum: containsCi(q) } } },
          { forms: { some: { sapAssetNum: containsCi(q) } } },
          { description1: containsCi(q) },
          { description2: containsCi(q) },
          { vendor: containsCi(q) },
          { location: containsCi(q) },
        ],
      },
      select,
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.createdAt]);
  return {
    module: "assetcreation" as const,
    hasMore,
    items: items
      // The form set opens by any of its form numbers; a set always has one.
      .filter((r) => r.forms.length > 0)
      .map((r) => {
        const first = r.forms[0].formNum;
        const subtitle = dot(r.vendor, r.location);
        return {
          id: r.id,
          href: `/asset-creation/${enc(first)}`,
          num: first,
          title: r.description1,
          subtitle,
          note: matchedOn(
            q,
            [first, r.description1, subtitle],
            r.forms.flatMap((f): [string, string | null][] => [
              ["Form", f.formNum],
              ["SAP", f.sapAssetNum],
            ]),
          ),
          date: isoDate(r.createdAt),
          status: r.status,
        };
      }),
  };
}

async function searchAsset({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    assetNum: true,
    SAPassetNum: true,
    assetName: true,
    modelNum: true,
    presentLocation: true,
    createdAt: true,
  } as const;
  const [exact, rows] = await Promise.all([
    db.asset.findMany({
      where: { ...ACTIVE_ASSET, OR: [{ assetNum: exactly(q) }, { SAPassetNum: exactly(q) }] },
      select,
      take: 1,
    }),
    db.asset.findMany({
      where: {
        ...ACTIVE_ASSET,
        OR: [
          { assetNum: containsCi(q) },
          { SAPassetNum: containsCi(q) },
          { assetName: containsCi(q) },
          { modelNum: containsCi(q) },
          { presentLocation: containsCi(q) },
        ],
      },
      select,
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.createdAt]);
  return {
    module: "asset" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/asset/${enc(r.assetNum)}`,
      num: r.assetNum,
      title: r.assetName,
      subtitle: r.presentLocation,
      note: matchedOn(q, [r.assetNum, r.assetName, r.presentLocation], [
        ["SAP", r.SAPassetNum],
        ["Model", r.modelNum],
      ]),
      // Asset dates are often year-only; the register shows them properly.
      date: null,
    })),
  };
}

async function searchProcurement({ db, q, take, limit }: Args) {
  // Its numbers are the PO's: the PO number and the receiving document's.
  const select = { id: true, title: true, notes: true, poNum: true, createdAt: true } as const;
  const [exact, rows] = await Promise.all([
    db.procurement.findMany({
      where: { OR: [{ poNum: exactly(q) }, { poReceivingDocNum: exactly(q) }] },
      select,
      take: 1,
    }),
    db.procurement.findMany({
      where: {
        OR: [
          { title: containsCi(q) },
          { notes: containsCi(q) },
          { poNum: containsCi(q) },
          { poReceivingDocNum: containsCi(q) },
        ],
      },
      select,
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.createdAt]);
  return {
    module: "procurement" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/procurement/${enc(r.id)}`,
      num: r.poNum ? `PO ${r.poNum}` : null,
      title: r.title,
      subtitle: r.notes,
      note: null,
      date: isoDate(r.createdAt),
    })),
  };
}

async function searchRecurringPayment({ db, q, take, limit }: Args) {
  // Numbers are the period payments' PO and receiving document; names are
  // the recurring payments'.
  const [periods, rows] = await Promise.all([
    db.recurringPaymentPeriod.findMany({
      where: { OR: [{ poNum: exactly(q) }, { poReceivingDocNum: exactly(q) }] },
      select: {
        id: true,
        periodStart: true,
        poNum: true,
        createdAt: true,
        recurringPayment: { select: { id: true, name: true, frequency: true } },
      },
      take: 1,
    }),
    db.recurringPayment.findMany({
      where: { name: containsCi(q) },
      select: { id: true, name: true, frequency: true, active: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const exact = periods.map((p) => ({
    id: `period:${p.id}`,
    href: periodHref(p.recurringPayment.id, p.recurringPayment.frequency, p.periodStart),
    num: p.poNum ? `PO ${p.poNum}` : null,
    title: `${p.recurringPayment.name} · ${periodLabel(p.recurringPayment.frequency, p.periodStart)}`,
    subtitle: FREQUENCY_LABEL[p.recurringPayment.frequency],
    note: null,
    createdAt: p.createdAt,
  }));
  const named = rows.map((r) => ({
    id: r.id,
    href: `/recurring-payment/${enc(r.id)}`,
    num: null,
    title: r.name,
    subtitle: r.active ? FREQUENCY_LABEL[r.frequency] : `${FREQUENCY_LABEL[r.frequency]} · stopped`,
    note: null,
    createdAt: r.createdAt,
  }));
  const { items, hasMore } = rankHits(exact, named, limit, (r) => [r.createdAt]);
  return {
    module: "recurringPayment" as const,
    hasMore,
    items: items.map(({ createdAt, ...hit }) => ({ ...hit, date: isoDate(createdAt) })),
  };
}

async function searchSalary({ db, q, take, limit }: Args) {
  // "dec" or "December" finds that month in every year.
  const month = q.length >= 3 ? MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(q.toLowerCase())) + 1 : 0;
  const select = {
    id: true,
    period: true,
    date: true,
    ltNumber: true,
    lines: { select: { amount: true } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.salaryEntry.findMany({
      where: { OR: [{ period: exactly(q) }, { ltNumber: exactly(q) }] },
      select,
      take: 1,
    }),
    db.salaryEntry.findMany({
      where: {
        OR: [
          { period: containsCi(q) },
          { ltNumber: containsCi(q) },
          ...(month ? [{ period: { endsWith: `-${String(month).padStart(2, "0")}` } }] : []),
        ],
      },
      select,
      orderBy: { period: "desc" },
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date]);
  return {
    module: "salary" as const,
    hasMore,
    items: items.map((r) => {
      const title = `${salaryPeriodLabel(r.period)} salary`;
      const total = r.lines.reduce((sum, l) => sum + Math.round(l.amount * 100), 0) / 100;
      const subtitle = `LT ${r.ltNumber} · MVR ${total.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
      return {
        id: r.id,
        href: `/salary/${enc(r.period)}`,
        num: r.period,
        title,
        subtitle,
        // The LT number is already in the subtitle.
        note: null,
        date: isoDate(r.date),
      };
    }),
  };
}

async function searchStock({ db, q, take, limit }: Args) {
  const select = { id: true, name: true, quantity: true, reorderLevel: true, updatedAt: true } as const;
  const [exact, rows] = await Promise.all([
    db.stockItem.findMany({ where: { nameKey: stockNameKey(q) }, select, take: 1 }),
    db.stockItem.findMany({ where: { name: containsCi(q) }, select, orderBy: { updatedAt: "desc" }, take }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.updatedAt]);
  return {
    module: "stock" as const,
    hasMore,
    items: items.map((r) => ({
      id: r.id,
      href: `/stock/${enc(r.id)}`,
      num: null,
      title: r.name,
      subtitle: `${r.quantity} on hand`,
      note: null,
      date: null,
      quantity: r.quantity,
      reorderLevel: r.reorderLevel,
    })),
  };
}

async function searchCea({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    ceaNum: true,
    section: true,
    date: true,
    createdAt: true,
    status: true,
    items: { select: { description: true }, orderBy: { position: "asc" } },
    procurement: { select: { title: true } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.capitalExpenditure.findMany({ where: { ceaNum: exactly(q) }, select, take: 1 }),
    db.capitalExpenditure.findMany({
      where: {
        OR: [
          { ceaNum: containsCi(q) },
          { section: containsCi(q) },
          { items: { some: { description: containsCi(q) } } },
          { procurement: { is: { title: containsCi(q) } } },
        ],
      },
      select,
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.date, r.createdAt]);
  return {
    module: "cea" as const,
    hasMore,
    items: items.map((r) => {
      const title =
        joinList(r.items.map((i) => i.description)) || r.procurement?.title || "—";
      return {
        id: r.id,
        href: `/cea/${enc(r.ceaNum)}`,
        num: r.ceaNum,
        title,
        subtitle: r.section,
        note: matchedOn(q, [r.ceaNum, title, r.section], [
          ["Procurement", r.procurement?.title],
        ]),
        date: isoDate(r.date),
        status: r.status,
      };
    }),
  };
}

async function searchNeelan({ db, q, take, limit }: Args) {
  const select = {
    id: true,
    num: true,
    kind: true,
    lotNumber: true,
    createdAt: true,
    status: true,
    items: { select: { inventoryNo: true, nameDv: true, asset: { select: { assetName: true } } }, orderBy: { sortOrder: "asc" } },
  } as const;
  const [exact, rows] = await Promise.all([
    db.neelanForm.findMany({ where: { num: exactly(q) }, select, take: 1 }),
    db.neelanForm.findMany({
      where: {
        OR: [
          { num: containsCi(q) },
          { lotNumber: containsCi(q) },
          {
            items: {
              some: {
                OR: [
                  { inventoryNo: containsCi(q) },
                  { nameDv: containsCi(q) },
                  { asset: { is: { assetName: containsCi(q) } } },
                ],
              },
            },
          },
        ],
      },
      select,
      orderBy: { createdAt: "desc" },
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.createdAt]);
  return {
    module: "neelan" as const,
    hasMore,
    items: items.map((r) => {
      const title = joinList(r.items.map((i) => i.asset.assetName)) || "—";
      const matchedItem = r.items.find((i) => i.inventoryNo.toLowerCase().includes(q.toLowerCase()));
      return {
        id: r.id,
        href: `/neelan/${enc(r.num)}`,
        num: r.num,
        title,
        subtitle: `${r.kind === "NEELAN" ? "Neelan" : "Disposal"} · ${r.items.length} asset${r.items.length === 1 ? "" : "s"}`,
        note: matchedOn(q, [r.num, title], [
          ["Lot", r.lotNumber],
          ["Asset", matchedItem?.inventoryNo],
        ]),
        date: isoDate(r.createdAt),
        status: r.status,
      };
    }),
  };
}

async function searchFiyes({ db, q, take, limit }: Args) {
  const payableMatch = { OR: [{ invoiceNumber: containsCi(q) }, { vendorName: containsCi(q) }] };
  // "oct" or "October" finds that month's returns.
  const month = q.length >= 3 ? MONTH_NAMES.findIndex((m) => m.toLowerCase().startsWith(q.toLowerCase())) + 1 : 0;
  const select = {
    id: true,
    period: true,
    kind: true,
    year: true,
    month: true,
    status: true,
    documentDate: true,
    pettyCashClosing: true,
    _count: { select: { payables: true } },
    // Only the first matching payable, to say why the return matched.
    payables: { where: payableMatch, select: { invoiceNumber: true, vendorName: true }, take: 1 },
  } as const;
  const [exact, rows] = await Promise.all([
    db.fiyesReturn.findMany({ where: { period: exactly(q) }, select, take: 1 }),
    db.fiyesReturn.findMany({
      where: {
        OR: [
          { period: containsCi(q) },
          ...(month ? [{ month }] : []),
          { payables: { some: payableMatch } },
        ],
      },
      select,
      // Latest period first; a year-end return sits just above that year's December.
      orderBy: [{ year: "desc" }, { month: { sort: "desc", nulls: "first" } }],
      take,
    }),
  ]);
  const { items, hasMore } = rankHits(exact, rows, limit, (r) => [r.year * 100 + (r.month ?? 13)]);
  return {
    module: "fiyes" as const,
    hasMore,
    items: items.map((r) => {
      const title = returnTitle(r);
      const subtitle =
        r.kind === "MONTHLY"
          ? r.pettyCashClosing === null
            ? "Petty cash not entered"
            : `Petty cash ${r.pettyCashClosing.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} at month end`
          : `${r._count.payables} ${r._count.payables === 1 ? "payable" : "payables"}`;
      return {
        id: r.id,
        href: `/fiyes/${enc(r.period)}`,
        num: r.period,
        title,
        subtitle,
        note: matchedOn(q, [r.period, title, subtitle], [
          ["Invoice", r.payables[0]?.invoiceNumber],
          ["Vendor", r.payables[0]?.vendorName],
        ]),
        date: isoDate(r.documentDate),
        status: r.status,
      };
    }),
  };
}

const SEARCHERS = {
  pv: searchPv,
  pettycash: searchPettyCash,
  gsr: searchGsr,
  pcrecon: searchPcRecon,
  priceeval: searchPriceEval,
  assetcreation: searchAssetCreation,
  asset: searchAsset,
  neelan: searchNeelan,
  procurement: searchProcurement,
  recurringPayment: searchRecurringPayment,
  salary: searchSalary,
  cea: searchCea,
  fiyes: searchFiyes,
  stock: searchStock,
} satisfies Record<SearchModule, (args: Args) => Promise<unknown>>;

export const searchRouter = router({
  // Spans modules, so no single permissionProcedure fits: each module is
  // queried only when the user holds its read permission.
  global: protectedProcedure.input(globalSearchSchema).query(async ({ ctx, input }) => {
    const scoped = input.module !== undefined;
    const requested: readonly SearchModule[] = input.module ? [input.module] : SEARCH_MODULES;
    const modules = requested.filter((m) =>
      hasPermission(ctx.session, SEARCH_MODULE_PERMISSION[m]),
    );
    const args: Args = {
      db: ctx.prisma,
      q: input.q,
      take: scoped ? 50 : 30,
      limit: scoped ? SEARCH_SCOPED_LIMIT : SEARCH_LIMIT,
    };
    const groups = await Promise.all(modules.map((m) => SEARCHERS[m](args)));
    return groups.filter((g) => g.items.length > 0);
  }),
});
