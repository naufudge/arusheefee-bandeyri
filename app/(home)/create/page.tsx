"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import PvForm from "@/components/pv/PvForm";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { ProcurementContextBanner } from "@/components/procurement/ProcurementChip";
import { ProcurementPrefillNote } from "@/components/pv/ProcurementPrefillNote";
import { ProcurementDocuments } from "@/components/pv/ProcurementDocuments";
import { RecurringContextBanner } from "@/components/recurring-payment/RecurringPaymentChip";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";

const CreatePV = ({
  searchParams,
}: {
  searchParams: Promise<{ procurementId?: string; po?: string; vendor?: string; recurringPeriodId?: string }>;
}) => {
  // Opened from a procurement's "Create …" button, or from a payment
  // request (its PO number and vendor, or the recurring payment period).
  const { procurementId, po: rawPo, vendor, recurringPeriodId } = use(searchParams);
  const po = rawPo?.trim() || undefined;
  const router = useRouter();
  const hasAccess = useHasPermission(PERMISSIONS.PV_CREATE);

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      {/* Header */}
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link
              href="/pv-register"
              className="transition hover:text-foreground"
            >
              Register
            </Link>
            <span>/</span>
            <span>New</span>
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            Create Payment Voucher
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Record a new disbursement with invoice and GL distribution details.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={router.back}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
          >
            <ChevronLeft className="size-4" />
            Back
          </button>
        </div>
      </header>

      {/* Body */}
      <div className="mx-auto mt-8 max-w-3xl pb-16">
        <ProcurementContextBanner procurementId={procurementId} />
        <RecurringContextBanner periodId={recurringPeriodId} />
        {po && !procurementId && (
          <div className="mb-6 rounded-md border bg-card px-4 py-3 text-sm">
            For <span className="font-mono font-medium">PO {po}</span>: the PV joins that purchase&apos;s
            procurement when saved, and its payment request clears.
          </div>
        )}
        {/* Once the PO is received, its procurement's forms fill the PV. */}
        {(procurementId || po) && (
          <ProcurementPrefillNote by={procurementId ? { procurementId } : { poNum: po! }} />
        )}
        <PvForm
          procurementId={procurementId}
          prefill={po ? { poNum: po, vendor } : undefined}
          recurringPeriodId={recurringPeriodId}
        />
        {/* The payment request's invoice and PO to work from, once it's
            raised (PO received, recurring payment requested). */}
        {(procurementId || po || recurringPeriodId) && (
          <div className="mt-10">
            <ProcurementDocuments
              {...(procurementId ? { procurementId } : po ? { poNum: po } : { periodId: recurringPeriodId! })}
              invoiceAndPoOnly
              viewerClassName="h-[70vh]"
            />
          </div>
        )}
      </div>
    </div>
  );
};

export default CreatePV;
