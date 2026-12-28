import React from "react";
import type {
  PVStatus,
  GSRStatus,
  PcReconStatus,
  PriceEvalStatus,
  AssetCreationStatus,
  CeaStatus,
  NeelanStatus,
  FiyesStatus,
} from "@prisma/client";

const PV_STATUS_STYLE: Record<
  PVStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_VERIFICATION: {
    label: "Awaiting verification",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_AUTHORISATION_ONE: {
    label: "Awaiting authorisation 1",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_AUTHORISATION_TWO: {
    label: "Awaiting authorisation 2",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  APPROVED: {
    label: "Approved",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  POSTED: {
    label: "Posted",
    classes: "bg-indigo-100 text-indigo-800 dark:bg-indigo-900/30 dark:text-indigo-300",
    dot: "bg-indigo-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

const PV_PARKED_STYLE = {
  label: "Parked",
  classes: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
  dot: "bg-sky-500",
};

interface StatusPillProps {
  status: PVStatus;
  /** PV has a parked date; display-only, not a workflow status. */
  parked?: boolean;
  className?: string;
}

export function StatusPill({ status, parked, className }: StatusPillProps) {
  // Parked stands in for Approved (and for an imported PV's Draft). Posted and
  // the approval stages show as themselves.
  const style =
    parked && (status === "APPROVED" || status === "DRAFT") ? PV_PARKED_STYLE : PV_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const GSR_STATUS_STYLE: Record<
  GSRStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_AUTHORIZATION: {
    label: "Awaiting authorization",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_RECEIPT: {
    label: "Awaiting receipt",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

export function GSRStatusPill({
  status,
  className,
}: {
  status: GSRStatus;
  className?: string;
}) {
  const style = GSR_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const PC_RECON_STATUS_STYLE: Record<
  PcReconStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_CHECK: {
    label: "Awaiting check",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_AUTHORIZATION: {
    label: "Awaiting authorization",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

export function PcReconStatusPill({
  status,
  className,
}: {
  status: PcReconStatus;
  className?: string;
}) {
  const style = PC_RECON_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const PRICE_EVAL_STATUS_STYLE: Record<
  PriceEvalStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_BUDGET_CHECK: {
    label: "Awaiting budget check",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_CHECK: {
    label: "Awaiting check",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_APPROVAL: {
    label: "Awaiting approval",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  APPROVED: {
    label: "Approved",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

export function PriceEvalStatusPill({
  status,
  className,
}: {
  status: PriceEvalStatus;
  className?: string;
}) {
  const style = PRICE_EVAL_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const ASSET_CREATION_STATUS_STYLE: Record<
  AssetCreationStatus,
  { label: string; classes: string; dot: string }
> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_AUTHORIZATION: {
    label: "Awaiting authorisation",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  PENDING_SAP_UPDATE: {
    label: "Awaiting SAP update",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

export const assetCreationStatusLabel = (status: AssetCreationStatus) =>
  ASSET_CREATION_STATUS_STYLE[status].label;

export function AssetCreationStatusPill({
  status,
  className,
}: {
  status: AssetCreationStatus;
  className?: string;
}) {
  const style = ASSET_CREATION_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const CEA_STATUS_STYLE: Record<CeaStatus, { label: string; classes: string; dot: string }> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  // Signed in the app; the final copy signed on paper isn't uploaded yet.
  SIGNED: {
    label: "Awaiting signed copy",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
};

export function CeaStatusPill({ status, className }: { status: CeaStatus; className?: string }) {
  const style = CEA_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const AMBER_PILL = "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300";

const NEELAN_STATUS_STYLE: Record<NeelanStatus, { label: string; classes: string; dot: string }> = {
  DRAFT: { label: "Draft", classes: "bg-muted text-muted-foreground", dot: "bg-muted-foreground/60" },
  PENDING_CHECK: { label: "Awaiting check", classes: AMBER_PILL, dot: "bg-amber-500" },
  // Checked; printed for the FE, whose signed copy is uploaded next.
  PENDING_FE: { label: "Awaiting FE approval", classes: AMBER_PILL, dot: "bg-amber-500" },
  PENDING_SEND: { label: "Awaiting sign-off", classes: AMBER_PILL, dot: "bg-amber-500" },
  SENT: {
    label: "Sent for neelan",
    classes: "bg-sky-100 text-sky-800 dark:bg-sky-900/30 dark:text-sky-300",
    dot: "bg-sky-500",
  },
  COMPLETED: {
    label: "Completed",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
};

export function NeelanStatusPill({ status, className }: { status: NeelanStatus; className?: string }) {
  const style = NEELAN_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

const FIYES_STATUS_STYLE: Record<FiyesStatus, { label: string; classes: string; dot: string }> = {
  DRAFT: {
    label: "Draft",
    classes: "bg-muted text-muted-foreground",
    dot: "bg-muted-foreground/60",
  },
  PENDING_APPROVAL: {
    label: "Awaiting approval",
    classes: "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300",
    dot: "bg-amber-500",
  },
  APPROVED: {
    label: "Approved",
    classes: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300",
    dot: "bg-emerald-500",
  },
  REJECTED: {
    label: "Rejected",
    classes: "bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300",
    dot: "bg-red-500",
  },
};

export function FiyesStatusPill({ status, className }: { status: FiyesStatus; className?: string }) {
  const style = FIYES_STATUS_STYLE[status];
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${style.classes} ${className ?? ""}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
      {style.label}
    </span>
  );
}

interface PettyCashStatusPillProps {
  approvedCount: number;
  totalAssigned: number;
  /** Imported records approved by the system (no individual signatories). */
  systemApproved?: boolean;
  className?: string;
}

// Petty Cash doesn't have a single status enum (5 independent approvals),
// so the pill reflects the approved/assigned ratio + a "fully approved"
// terminal label. `systemApproved` is a separate terminal state for imports.
export function PettyCashStatusPill({
  approvedCount,
  totalAssigned,
  systemApproved,
  className,
}: PettyCashStatusPillProps) {
  if (systemApproved) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 ${className ?? ""}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        System Approved
      </span>
    );
  }
  const fullyApproved = totalAssigned === 5 && approvedCount === 5;
  if (fullyApproved) {
    return (
      <span
        className={`inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300 ${className ?? ""}`}
      >
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Approved
      </span>
    );
  }
  const pending = approvedCount === 0;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-medium uppercase tracking-[0.06em] ${
        pending
          ? "bg-muted text-muted-foreground"
          : "bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-300"
      } ${className ?? ""}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${pending ? "bg-muted-foreground/60" : "bg-amber-500"}`}
      />
      {approvedCount} / 5 approved
    </span>
  );
}
