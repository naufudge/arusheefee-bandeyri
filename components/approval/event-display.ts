import React from "react";
import {
  Send,
  Undo2,
  CheckCircle2,
  ShieldCheck,
  XCircle,
  RotateCcw,
  BookCheck,
  UserPen,
  Wallet,
  DatabaseZap,
  Hash,
  PenLine,
  PackageCheck,
  Ban,
} from "lucide-react";
import type { ApprovalEventKind } from "@prisma/client";

// Shared lookup tables for rendering ApprovalEvent rows. Used by the
// timeline component on the detail pages and the history list on the
// pending-approvals page. Keep these in one place so a tone or label
// change propagates everywhere.

export const KIND_LABEL: Record<ApprovalEventKind, string> = {
  SENT_FOR_VERIFICATION: "Sent for verification",
  CALLED_BACK: "Called back to draft",
  VERIFIED: "Verified",
  AUTHORISED_ONE: "Authorised (stage 1)",
  AUTHORISED_TWO: "Authorised (stage 2)",
  REJECTED: "Rejected",
  POSTED: "Posted",
  PV_SIGNATORY_CHANGED: "Signatory changed",
  PC_ROLE_APPROVED: "Approved",
  PC_ROLE_REJECTED: "Rejected",
  PC_ROLE_RESET_ON_EDIT: "Reset on edit",
  PC_NUMBER_CHANGED: "Number changed",
  GSR_SENT_FOR_AUTHORIZATION: "Sent for authorization",
  GSR_AUTHORIZED: "Authorized",
  GSR_RECEIVED: "Received",
  GSR_CALLED_BACK: "Called back to draft",
  GSR_REJECTED: "Rejected",
  PCRECON_SENT_FOR_CHECK: "Sent for check",
  PCRECON_CHECKED: "Checked",
  PCRECON_AUTHORIZED: "Authorized",
  PCRECON_CALLED_BACK: "Called back to draft",
  PCRECON_REJECTED: "Rejected",
  PE_SENT: "Prepared & sent for budget check",
  PE_BUDGET_CHECKED: "Budget checked",
  PE_CHECKED: "Checked",
  PE_APPROVED: "Approved to spend",
  PE_CALLED_BACK: "Called back to draft",
  PE_REJECTED: "Rejected",
  AC_SENT: "Requested & sent for authorisation",
  AC_AUTHORIZED: "Authorised",
  AC_SAP_UPDATED: "SAP asset master updated",
  AC_CALLED_BACK: "Called back to draft",
  AC_REJECTED: "Rejected",
  CEA_SIGNED: "Signed & submitted",
  CEA_REOPENED: "Reopened to draft",
  FIYES_SENT: "Entered & sent for approval",
  FIYES_CALLED_BACK: "Called back to draft",
  FIYES_APPROVED: "Approved",
  FIYES_REJECTED: "Rejected",
  PO_NUMBER_CHANGED: "PO number changed",
  PO_RECEIVED: "Received · payment requested",
  PO_RECEIPT_UNDONE: "Receipt undone",
  PAYMENT_REQUEST_CLOSED: "Payment request closed",
};

export const KIND_ICON: Record<
  ApprovalEventKind,
  React.ComponentType<{ className?: string }>
> = {
  SENT_FOR_VERIFICATION: Send,
  CALLED_BACK: Undo2,
  VERIFIED: CheckCircle2,
  AUTHORISED_ONE: ShieldCheck,
  AUTHORISED_TWO: ShieldCheck,
  REJECTED: XCircle,
  POSTED: BookCheck,
  PV_SIGNATORY_CHANGED: UserPen,
  PC_ROLE_APPROVED: CheckCircle2,
  PC_ROLE_REJECTED: XCircle,
  PC_ROLE_RESET_ON_EDIT: RotateCcw,
  PC_NUMBER_CHANGED: Hash,
  GSR_SENT_FOR_AUTHORIZATION: Send,
  GSR_AUTHORIZED: ShieldCheck,
  GSR_RECEIVED: CheckCircle2,
  GSR_CALLED_BACK: Undo2,
  GSR_REJECTED: XCircle,
  PCRECON_SENT_FOR_CHECK: Send,
  PCRECON_CHECKED: CheckCircle2,
  PCRECON_AUTHORIZED: ShieldCheck,
  PCRECON_CALLED_BACK: Undo2,
  PCRECON_REJECTED: XCircle,
  PE_SENT: Send,
  PE_BUDGET_CHECKED: Wallet,
  PE_CHECKED: CheckCircle2,
  PE_APPROVED: ShieldCheck,
  PE_CALLED_BACK: Undo2,
  PE_REJECTED: XCircle,
  AC_SENT: Send,
  AC_AUTHORIZED: ShieldCheck,
  AC_SAP_UPDATED: DatabaseZap,
  AC_CALLED_BACK: Undo2,
  AC_REJECTED: XCircle,
  CEA_SIGNED: PenLine,
  CEA_REOPENED: Undo2,
  FIYES_SENT: Send,
  FIYES_CALLED_BACK: Undo2,
  FIYES_APPROVED: ShieldCheck,
  FIYES_REJECTED: XCircle,
  PO_NUMBER_CHANGED: Hash,
  PO_RECEIVED: PackageCheck,
  PO_RECEIPT_UNDONE: Undo2,
  PAYMENT_REQUEST_CLOSED: Ban,
};

export const KIND_TONE: Record<
  ApprovalEventKind,
  { bg: string; ring: string; icon: string }
> = {
  SENT_FOR_VERIFICATION: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  VERIFIED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  AUTHORISED_ONE: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  AUTHORISED_TWO: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  POSTED: {
    bg: "bg-indigo-50 dark:bg-indigo-900/20",
    ring: "ring-indigo-200 dark:ring-indigo-800/60",
    icon: "text-indigo-600 dark:text-indigo-400",
  },
  PV_SIGNATORY_CHANGED: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    ring: "ring-amber-200 dark:ring-amber-800/60",
    icon: "text-amber-600 dark:text-amber-400",
  },
  PC_ROLE_APPROVED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PC_ROLE_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  PC_ROLE_RESET_ON_EDIT: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    ring: "ring-amber-200 dark:ring-amber-800/60",
    icon: "text-amber-600 dark:text-amber-400",
  },
  PC_NUMBER_CHANGED: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    ring: "ring-amber-200 dark:ring-amber-800/60",
    icon: "text-amber-600 dark:text-amber-400",
  },
  GSR_SENT_FOR_AUTHORIZATION: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  GSR_AUTHORIZED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  GSR_RECEIVED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  GSR_CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  GSR_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  PCRECON_SENT_FOR_CHECK: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  PCRECON_CHECKED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PCRECON_AUTHORIZED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PCRECON_CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  PCRECON_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  PE_SENT: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  PE_BUDGET_CHECKED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PE_CHECKED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PE_APPROVED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PE_CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  PE_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  AC_SENT: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  AC_AUTHORIZED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  AC_SAP_UPDATED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  AC_CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  AC_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  CEA_SIGNED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  CEA_REOPENED: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  FIYES_SENT: {
    bg: "bg-blue-50 dark:bg-blue-900/20",
    ring: "ring-blue-200 dark:ring-blue-800/60",
    icon: "text-blue-600 dark:text-blue-400",
  },
  FIYES_CALLED_BACK: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  FIYES_APPROVED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  FIYES_REJECTED: {
    bg: "bg-red-50 dark:bg-red-900/20",
    ring: "ring-red-200 dark:ring-red-800/60",
    icon: "text-red-600 dark:text-red-400",
  },
  PO_NUMBER_CHANGED: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
  PO_RECEIVED: {
    bg: "bg-emerald-50 dark:bg-emerald-900/20",
    ring: "ring-emerald-200 dark:ring-emerald-800/60",
    icon: "text-emerald-600 dark:text-emerald-400",
  },
  PO_RECEIPT_UNDONE: {
    bg: "bg-amber-50 dark:bg-amber-900/20",
    ring: "ring-amber-200 dark:ring-amber-800/60",
    icon: "text-amber-600 dark:text-amber-400",
  },
  PAYMENT_REQUEST_CLOSED: {
    bg: "bg-muted",
    ring: "ring-border",
    icon: "text-muted-foreground",
  },
};

// Friendly labels for petty cash roles, used as a suffix on PC events
// and as the per-row label on the pending approvals page.
export const PC_ROLE_LABEL: Record<string, string> = {
  handledBy: "Funds Received By",
  procurementApprovedBy: "Procurement",
  budgetCheckedBy: "Budget",
  balanceHandedOverBy: "Balance Returned By",
  balanceCollectedBy: "Balance Received By",
};
