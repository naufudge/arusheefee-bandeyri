import type { PrismaClient } from "@prisma/client";
import { formNumRange } from "@/lib/asset-creation";
import { returnTitle } from "@/lib/fiyes";
import { PERMISSIONS } from "@/lib/permissions";
import { periodHref, periodLabel } from "@/lib/recurring-payment";
import type { PCRole } from "./approval";
import { openPaymentRequestWhere } from "./procurement";
import { openRecurringRequestWhere } from "./recurring-payment";

// What's waiting on whom, shared by the Pending Approvals page, its badge and
// the Teams messages. Each `pending…Where` takes a user, or without one
// matches whoever is assigned.
const assigned = (userId?: string) => userId ?? { not: null };

// "Currently waiting on this user at the current stage" — strict reading
// of pending. The status check pairs with the assignee check so users
// assigned to later stages don't see PVs that haven't reached them yet.
export function pendingPvWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_VERIFICATION" as const, verifiedById: assigned(userId) },
      { status: "PENDING_AUTHORISATION_ONE" as const, authorisedByOneId: assigned(userId) },
      { status: "PENDING_AUTHORISATION_TWO" as const, authorisedByTwoId: assigned(userId) },
    ],
  };
}

// `rejectedAt: null` so a row the user has already rejected isn't shown
// back to them as still pending — it'll re-appear if anyone re-approves
// it (which resets `rejectedAt` in the approveRole resolver).
// Imported (system-approved) records name people without needing them to
// sign, so their roles never wait on anyone.
export function pendingPcRoleWhere(userId?: string) {
  const imported = { is: { systemApproved: true } };
  return {
    // Every role row has a person, so without a user there's nothing to filter.
    ...(userId ? { staffId: userId } : {}),
    isApproved: false,
    rejectedAt: null,
    NOT: [
      { handledFor: imported },
      { procurementApprovedFor: imported },
      { budgetCheckedFor: imported },
      { balanceHandedOverFor: imported },
      { balanceCollectedFor: imported },
    ],
  };
}

// Price evaluations awaiting this user's signature at the current stage.
export function pendingPriceEvalWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_BUDGET_CHECK" as const, budgetCheckedById: assigned(userId) },
      { status: "PENDING_CHECK" as const, checkedById: assigned(userId) },
      { status: "PENDING_APPROVAL" as const, approvedById: assigned(userId) },
    ],
  };
}

// Asset creation sets awaiting this user's signature at the current stage.
export function pendingAssetCreationWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_AUTHORIZATION" as const, authorizedById: assigned(userId) },
      { status: "PENDING_SAP_UPDATE" as const, sapUpdatedById: assigned(userId) },
    ],
  };
}

// GSR forms awaiting this user: authorisation, then (optional) receipt.
export function pendingGsrWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_AUTHORIZATION" as const, authorizedById: assigned(userId) },
      { status: "PENDING_RECEIPT" as const, receivedById: assigned(userId) },
    ],
  };
}

// Petty cash reconciliation reports awaiting this user's check or
// authorisation.
export function pendingPcReconWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_CHECK" as const, checkedById: assigned(userId) },
      { status: "PENDING_AUTHORIZATION" as const, authorizedById: assigned(userId) },
    ],
  };
}

// Fiyes returns awaiting this user's approval.
export function pendingFiyesWhere(userId?: string) {
  return { status: "PENDING_APPROVAL" as const, approvedById: assigned(userId) };
}

// Neelan forms awaiting this user's check or last signature. The FE step is
// an upload, not a signature, so it isn't anyone's pending approval.
export function pendingNeelanWhere(userId?: string) {
  return {
    OR: [
      { status: "PENDING_CHECK" as const, checkedById: assigned(userId) },
      { status: "PENDING_SEND" as const, sentById: assigned(userId) },
    ],
  };
}

// Which of the five back-relations on PettyCashStaff is set tells us the
// role name. Exactly one is non-null per row (enforced by the unique FKs
// on the PettyCash side).
export function derivePcRole(row: {
  handledFor: object | null;
  procurementApprovedFor: object | null;
  budgetCheckedFor: object | null;
  balanceHandedOverFor: object | null;
  balanceCollectedFor: object | null;
}): PCRole | null {
  if (row.handledFor) return "handledBy";
  if (row.procurementApprovedFor) return "procurementApprovedBy";
  if (row.budgetCheckedFor) return "budgetCheckedBy";
  if (row.balanceHandedOverFor) return "balanceHandedOverBy";
  if (row.balanceCollectedFor) return "balanceCollectedBy";
  return null;
}

/** One request waiting on one person, as a Teams message names it. */
export type PendingItem = {
  staffId: string;
  /** Record and stage: a request reaching its next stage is a new item. */
  key: string;
  kind: string;
  ref: string;
  /** What the person has to do. */
  action: string;
  from: string | null;
  /** Path of the page to act on. */
  href: string;
};

const PC_ROLE_ACTION: Record<PCRole, string> = {
  handledBy: "Your signature for the funds received",
  procurementApprovedBy: "Your procurement approval",
  budgetCheckedBy: "Your budget check",
  balanceHandedOverBy: "Your signature for the balance returned",
  balanceCollectedBy: "Your signature for the balance received",
};

const enc = encodeURIComponent;
const person = { select: { name: true } };
const pettyCash = { select: { pettyCashNum: true } };

/** Everything waiting on anyone, oldest first within each kind. */
export async function listPending(db: PrismaClient): Promise<PendingItem[]> {
  const orderBy = { updatedAt: "asc" as const };
  const [pvs, pcRoles, evals, assetSets, gsrs, recons, returns, neelans, procurements, periods] = await Promise.all([
    db.pV.findMany({
      where: pendingPvWhere(),
      select: {
        id: true, pvNum: true, status: true, preparedBy: person,
        verifiedById: true, authorisedByOneId: true, authorisedByTwoId: true,
      },
      orderBy,
    }),
    db.pettyCashStaff.findMany({
      where: pendingPcRoleWhere(),
      select: {
        id: true, staffId: true,
        handledFor: pettyCash, procurementApprovedFor: pettyCash, budgetCheckedFor: pettyCash,
        balanceHandedOverFor: pettyCash, balanceCollectedFor: pettyCash,
      },
      orderBy: { id: "asc" },
    }),
    db.priceEvaluation.findMany({
      where: pendingPriceEvalWhere(),
      select: {
        id: true, evalNum: true, status: true, preparedBy: person,
        budgetCheckedById: true, checkedById: true, approvedById: true,
      },
      orderBy,
    }),
    db.assetCreation.findMany({
      where: pendingAssetCreationWhere(),
      select: {
        id: true, status: true, requestedBy: person, authorizedById: true, sapUpdatedById: true,
        forms: { select: { formNum: true }, orderBy: { position: "asc" } },
      },
      orderBy,
    }),
    db.gSRForm.findMany({
      where: pendingGsrWhere(),
      select: { id: true, gsrFormNum: true, status: true, requestedBy: person, authorizedById: true, receivedById: true },
      orderBy,
    }),
    db.pcReconciliation.findMany({
      where: pendingPcReconWhere(),
      select: { id: true, reportNum: true, status: true, preparedBy: person, checkedById: true, authorizedById: true },
      orderBy,
    }),
    db.fiyesReturn.findMany({
      where: pendingFiyesWhere(),
      select: { id: true, period: true, kind: true, year: true, month: true, status: true, enteredBy: person, approvedById: true },
      orderBy,
    }),
    db.neelanForm.findMany({
      where: pendingNeelanWhere(),
      select: { id: true, num: true, status: true, preparedBy: person, checkedById: true, sentById: true },
      orderBy,
    }),
    db.procurement.findMany({
      where: openPaymentRequestWhere,
      select: {
        id: true, title: true, poNum: true,
        approvalEvents: { where: { kind: "PO_RECEIVED" }, select: { actor: person }, orderBy: { createdAt: "desc" }, take: 1 },
      },
      orderBy: { poReceivedAt: "asc" },
    }),
    db.recurringPaymentPeriod.findMany({
      where: openRecurringRequestWhere,
      select: {
        id: true, periodStart: true,
        recurringPayment: { select: { id: true, name: true, frequency: true } },
        approvalEvents: {
          where: { kind: { in: ["PO_RECEIVED", "PAYMENT_REQUESTED"] } },
          select: { actor: person }, orderBy: { createdAt: "desc" }, take: 1,
        },
      },
      orderBy: { paymentRequestedAt: "asc" },
    }),
  ]);

  const items: PendingItem[] = [];
  // `stages` maps each pending status to who it waits on and what they do.
  const add = <S extends string>(
    module: string,
    row: { id: string; status: S },
    stages: Partial<Record<S, readonly [string | null, string]>>,
    rest: Pick<PendingItem, "kind" | "ref" | "from" | "href">,
  ) => {
    const [staffId, action] = stages[row.status] ?? [null, ""];
    if (staffId) items.push({ staffId, key: `${module}:${row.id}:${row.status}`, action, ...rest });
  };

  for (const pv of pvs) {
    add("pv", pv, {
      PENDING_VERIFICATION: [pv.verifiedById, "Your verification"],
      PENDING_AUTHORISATION_ONE: [pv.authorisedByOneId, "Your authorisation"],
      PENDING_AUTHORISATION_TWO: [pv.authorisedByTwoId, "Your authorisation"],
    }, { kind: "Payment voucher", ref: pv.pvNum, from: pv.preparedBy?.name ?? null, href: `/pv/${enc(pv.pvNum)}` });
  }
  for (const row of pcRoles) {
    const role = derivePcRole(row);
    const num = (row.handledFor ?? row.procurementApprovedFor ?? row.budgetCheckedFor ?? row.balanceHandedOverFor ?? row.balanceCollectedFor)?.pettyCashNum;
    if (!role || !num) continue;
    items.push({
      staffId: row.staffId, key: `pettycash:${row.id}`, kind: "Petty cash", ref: num,
      action: PC_ROLE_ACTION[role], from: null, href: `/petty-cash/${enc(num)}`,
    });
  }
  for (const pe of evals) {
    add("priceeval", pe, {
      PENDING_BUDGET_CHECK: [pe.budgetCheckedById, "Your budget check"],
      PENDING_CHECK: [pe.checkedById, "Your check"],
      PENDING_APPROVAL: [pe.approvedById, "Your approval"],
    }, { kind: "Price evaluation", ref: pe.evalNum, from: pe.preparedBy?.name ?? null, href: `/price-evaluation/${enc(pe.evalNum)}` });
  }
  for (const ac of assetSets) {
    const nums = ac.forms.map((f) => f.formNum);
    add("assetcreation", ac, {
      PENDING_AUTHORIZATION: [ac.authorizedById, "Your authorisation"],
      PENDING_SAP_UPDATE: [ac.sapUpdatedById, "Your SAP update"],
    }, {
      kind: nums.length > 1 ? "Asset creation forms" : "Asset creation form",
      ref: formNumRange(nums), from: ac.requestedBy?.name ?? null,
      href: nums[0] ? `/asset-creation/${enc(nums[0])}` : "/pending-approvals",
    });
  }
  for (const g of gsrs) {
    add("gsr", g, {
      PENDING_AUTHORIZATION: [g.authorizedById, "Your authorisation"],
      PENDING_RECEIPT: [g.receivedById, "Your receipt"],
    }, { kind: "GSR form", ref: g.gsrFormNum, from: g.requestedBy?.name ?? null, href: `/gsr/${enc(g.gsrFormNum)}` });
  }
  for (const r of recons) {
    add("pcrecon", r, {
      PENDING_CHECK: [r.checkedById, "Your check"],
      PENDING_AUTHORIZATION: [r.authorizedById, "Your authorisation"],
    }, { kind: "Petty cash reconciliation", ref: r.reportNum, from: r.preparedBy?.name ?? null, href: `/pc-reconciliation/${enc(r.reportNum)}` });
  }
  for (const f of returns) {
    add("fiyes", f, { PENDING_APPROVAL: [f.approvedById, "Your approval"] }, {
      kind: "Fiyes", ref: returnTitle(f), from: f.enteredBy?.name ?? null, href: `/fiyes/${enc(f.period)}`,
    });
  }
  for (const n of neelans) {
    add("neelan", n, {
      PENDING_CHECK: [n.checkedById, "Your check"],
      PENDING_SEND: [n.sentById, "Your signature to send for neelan"],
    }, { kind: "Neelan form", ref: n.num, from: n.preparedBy.name, href: `/neelan/${enc(n.num)}` });
  }

  // Payment requests go to everyone who can raise a PV, not one assignee.
  if (procurements.length + periods.length > 0) {
    const budgetStaff = await db.staff.findMany({
      where: { roles: { some: { permissions: { has: PERMISSIONS.PV_CREATE } } } },
      select: { id: true, roles: { select: { permissions: true } } },
    });
    for (const { id: staffId, roles } of budgetStaff) {
      const can = (permission: string) => roles.some((r) => r.permissions.includes(permission));
      const request = { staffId, kind: "Payment request", action: "A payment voucher" };
      for (const p of procurements) {
        items.push({
          ...request, key: `procurement:${p.id}`, ref: p.poNum ? `PO ${p.poNum}` : p.title,
          from: p.approvalEvents[0]?.actor.name ?? null,
          // Those who can't open the source act on it from Pending Approvals.
          href: can(PERMISSIONS.PROCUREMENT_READ) ? `/procurement/${enc(p.id)}` : "/pending-approvals",
        });
      }
      for (const p of periods) {
        const rp = p.recurringPayment;
        items.push({
          ...request, key: `recurring:${p.id}`, ref: `${rp.name}, ${periodLabel(rp.frequency, p.periodStart)}`,
          from: p.approvalEvents[0]?.actor.name ?? null,
          href: can(PERMISSIONS.RECURRING_READ) ? periodHref(rp.id, rp.frequency, p.periodStart) : "/pending-approvals",
        });
      }
    }
  }
  return items;
}
