"use client";

import React, { use, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { AssetCreationStatusPill, assetCreationStatusLabel } from "@/components/approval/StatusPill";
import { SetsEditor } from "@/components/asset-creation/SetsEditor";
import { SetsSigning } from "@/components/asset-creation/SetsSigning";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { formNumRange } from "@/lib/asset-creation";
import { formatNumberWithCommas } from "@/utils/helpers";
import type { AssetCreationStatus } from "@prisma/client";

const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";
const STATUS_ORDER: AssetCreationStatus[] = ["DRAFT", "PENDING_AUTHORIZATION", "PENDING_SAP_UPDATE", "COMPLETED"];

/** A procurement's asset creation forms, edited and signed together. */
const ProcurementAssetFormsPage = ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = use(params);
  const router = useRouter();
  const trpc = useTRPC();
  const { data: session } = useSession();
  const hasAccess = useHasPermission(PERMISSIONS.ASSETCREATION_READ);
  const canUpdate = useHasPermission(PERMISSIONS.ASSETCREATION_UPDATE);
  const [ticked, setTicked] = useState<string[] | null>(null);

  const { data, isLoading, error } = useQuery({
    ...trpc.assetCreation.procurementSets.queryOptions({ procurementId: id }),
    enabled: hasAccess,
  });

  if (!hasAccess) return <NoAccessCard />;

  const sets = data?.sets ?? [];
  const drafts = sets.filter((s) => s.status === "DRAFT");
  const formCount = sets.reduce((n, s) => n + s.forms.length, 0);
  const counts = STATUS_ORDER.map((status) => ({ status, n: sets.filter((s) => s.status === status).length })).filter((c) => c.n > 0);
  // Remount the editors when the sets change, so they start from saved values.
  const version = sets.map((s) => `${s.id}:${new Date(s.updatedAt).getTime()}`).join("|");

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/procurement-register" className="transition hover:text-foreground">Procurement</Link>
            <span aria-hidden>/</span>
            {data ? (
              <Link href={`/procurement/${id}`} className="truncate normal-case tracking-normal transition hover:text-foreground">
                {data.procurement.title}
              </Link>
            ) : (
              <span>…</span>
            )}
          </nav>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">Asset creation forms</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {data
              ? `${sets.length} ${sets.length === 1 ? "item" : "items"} · ${formCount} ${formCount === 1 ? "form" : "forms"}${
                  data.procurement.priceEvaluation ? ` · from price evaluation ${data.procurement.priceEvaluation.evalNum}` : ""
                }`
              : "Loading…"}
          </p>
        </div>
        <button
          type="button"
          onClick={router.back}
          className="inline-flex h-9 items-center gap-1.5 self-start rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted md:self-auto"
        >
          <ChevronLeft className="size-4" />
          Back
        </button>
      </header>

      <div className="mt-6 space-y-6 pb-16">
        {error ? (
          <div className="rounded-md border bg-card p-10 text-center">
            <h2 className="text-base font-semibold">These forms didn&apos;t load</h2>
            <p className="mt-1 text-sm text-muted-foreground">{error.message}</p>
          </div>
        ) : isLoading || !data ? (
          <>
            <Skeleton className="h-20 w-full rounded-md" />
            <Skeleton className="h-80 w-full rounded-md" />
          </>
        ) : sets.length === 0 ? (
          <div className="rounded-md border bg-card p-10 text-center">
            <h2 className="text-base font-semibold">No asset creation forms on this procurement yet</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              They&apos;re made from the price evaluation&apos;s items once it&apos;s approved and the
              Bandeyri GSR approval is uploaded.
            </p>
            <Link href={`/procurement/${id}`} className="mt-5 inline-flex h-9 items-center rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted">
              Open the procurement
            </Link>
          </div>
        ) : (
          <>
            {/* Where every set stands. */}
            <section className="rounded-md border bg-card">
              <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-6">
                <h2 className="mr-2 text-sm font-semibold">All forms</h2>
                {counts.map((c) => (
                  <span key={c.status} className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                    <span className="font-semibold tabular-nums text-foreground">{c.n}</span> {assetCreationStatusLabel(c.status).toLowerCase()}
                  </span>
                ))}
              </header>
              <ul className="divide-y">
                {sets.map((s) => {
                  const nums = s.forms.map((f) => f.formNum);
                  const value = s.originalValue != null ? s.originalValue * nums.length : null;
                  return (
                    <li key={s.id}>
                      <Link href={`/asset-creation/${encodeURIComponent(nums[0])}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 transition hover:bg-muted/40 sm:px-6">
                        <span className="w-[150px] shrink-0 font-mono text-sm font-medium">{formNumRange(nums)}</span>
                        <span className="min-w-0 flex-1 truncate text-sm" dir="auto">{s.description1}</span>
                        <AssetCreationStatusPill status={s.status} />
                        {value != null && <span className="w-32 text-right font-mono text-sm tabular-nums">MVR {money(value)}</span>}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>

            {drafts.length > 0 && canUpdate && <SetsEditor key={`edit-${version}`} procurementId={id} drafts={drafts} ticked={ticked} onTick={setTicked} />}

            {session?.user?.id && (
              <SetsSigning key={`sign-${version}`} procurementId={id} sets={sets} currentUserId={session.user.id} />
            )}
          </>
        )}
      </div>
    </div>
  );
};

export default ProcurementAssetFormsPage;
