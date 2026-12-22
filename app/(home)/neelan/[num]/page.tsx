"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertCircle, ChevronLeft, History, Landmark, Pencil, Printer, Users, XCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";
import { NeelanStatusPill } from "@/components/approval/StatusPill";
import { SignatoryCard } from "@/components/approval/SignatoryCard";
import { ApprovalTimeline } from "@/components/approval/ApprovalTimeline";
import { NeelanActionBar } from "@/components/approval/NeelanActionBar";
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { DownloadNeelanPdf } from "@/components/neelan/DownloadNeelanPdf";
import { DownloadNeelanPhotos, LotNumberButton, NeelanTracker } from "@/components/neelan/NeelanDetailBits";
import { NeelanItemsTable } from "@/components/neelan/NeelanItemsTable";
import { NEELAN_FE_FILE_TYPE, NEELAN_KIND_LABEL, neelanPhotoProblem } from "@/lib/neelan";

const DV = "font-faruma text-[15px] leading-7";

const NeelanDetailPage = ({ params }: { params: Promise<{ num: string }> }) => {
  const { num } = use(params);
  const decodedNum = decodeURIComponent(num);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data: session } = useSession();
  const hasAccess = useHasPermission(PERMISSIONS.NEELAN_READ);
  const canUpdate = useHasPermission(PERMISSIONS.NEELAN_UPDATE);
  const canUpdateAssets = useHasPermission(PERMISSIONS.ASSET_UPDATE);

  const { data: form, isLoading, error } = useQuery({
    ...trpc.neelan.getByNum.queryOptions({ num: decodedNum }),
    enabled: hasAccess,
  });

  if (!hasAccess) return <NoAccessCard />;

  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.neelan.getByNum.queryKey({ num: decodedNum }) });
  const missing = form ? form.items.filter((it) => it.photos.length === 0).length : 0;
  const wasRejected = form?.status === "DRAFT" && form.rejectedAt;

  return (
    <div className="font-poppins h-full">
      <header className="border-b pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/neelan-register" className="transition hover:text-foreground">
              Register
            </Link>
            <span>/</span>
            <span>Detail</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={router.back}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
              Back
            </button>
            {form && canUpdate && form.status === "DRAFT" && (
              <Link
                href={`/neelan/edit/${encodeURIComponent(form.num)}`}
                className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
              >
                <Pencil className="size-4" />
                Edit
              </Link>
            )}
            {form && <DownloadNeelanPhotos form={form} />}
            {form && <DownloadNeelanPdf num={form.num} withLabel />}
          </div>
        </div>

        <div className="mt-3 min-w-0 sm:mt-4">
          <div className="hidden text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground sm:block">
            {form ? `${NEELAN_KIND_LABEL[form.kind]} · NL01` : "Neelan / disposal"}
          </div>
          <h1 className="break-all font-mono text-2xl font-semibold tracking-tight sm:mt-1 sm:text-3xl">
            {form ? form.num : <Skeleton className="inline-block h-8 w-48" />}
          </h1>
        </div>

        {form && (
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground sm:mt-4 sm:gap-x-5">
            <NeelanStatusPill status={form.status} />
            <span className="inline-flex h-5 items-center rounded-full border px-2 text-[10px] font-medium uppercase tracking-wide">
              {NEELAN_KIND_LABEL[form.kind]}
            </span>
            <span>
              {form.items.length} {form.items.length === 1 ? "asset" : "assets"}
            </span>
            <LotNumberButton num={form.num} lotNumber={form.lotNumber} canEdit={canUpdate} />
            <span className="tabular-nums">Created {format(new Date(form.createdAt), "d MMM yyyy")}</span>
          </div>
        )}
      </header>

      <div className="mx-auto mt-6 grid max-w-6xl gap-4 pb-16 sm:mt-8 sm:gap-6 lg:grid-cols-3 lg:items-start">
        {isLoading ? (
          <>
            <Skeleton className="h-[320px] w-full rounded-md lg:col-span-2" />
            <Skeleton className="h-[320px] w-full rounded-md" />
          </>
        ) : !form ? (
          <div className="rounded-md border bg-card p-12 text-center lg:col-span-3">
            <AlertCircle className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">Could not load neelan form {decodedNum}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{error?.message || "It may have been deleted."}</p>
            <Link
              href="/neelan-register"
              className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted"
            >
              <ChevronLeft className="size-4" />
              Back to register
            </Link>
          </div>
        ) : (
          <>
            {wasRejected && (
              <div className="flex gap-3 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900 lg:col-span-3 dark:border-red-900/50 dark:bg-red-900/20 dark:text-red-200">
                <XCircle className="mt-0.5 size-4 shrink-0" />
                <div>
                  <span className="font-medium">Rejected by {form.rejectedBy?.name ?? "a signatory"}</span> on{" "}
                  {format(new Date(form.rejectedAt!), "d MMM yyyy")}
                  {form.rejectionComment ? <> — “{form.rejectionComment}”</> : null}. Make any changes, then sign and
                  send it again.
                </div>
              </div>
            )}

            <section className="rounded-md border bg-card px-4 py-5 sm:px-6 lg:col-span-3">
              <NeelanTracker form={form} />
            </section>

            {session?.user?.id && (
              <div className="lg:col-span-3">
                <div className="overflow-hidden rounded-md border border-primary/20 bg-primary/5 [&:not(:has(button))]:hidden">
                  <div className="flex flex-wrap items-center gap-3 border-l-2 border-primary px-4 py-3 sm:flex-nowrap">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">Next action</div>
                    <NeelanActionBar
                      num={form.num}
                      status={form.status}
                      currentUserId={session.user.id}
                      preparedById={form.preparedById}
                      checkedById={form.checkedById}
                      sentById={form.sentById}
                      photoProblem={neelanPhotoProblem(missing)}
                      itemCount={form.items.length}
                    />
                  </div>
                </div>
              </div>
            )}

            {form.status === "PENDING_FE" && (
              <div className="flex gap-3 rounded-md border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950 lg:col-span-3 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-100">
                <Printer className="mt-0.5 size-4 shrink-0" />
                <p>
                  Checked. Download NL01 and print it for the Financial Executive to sign, then upload the signed copy
                  under <span className="font-medium">FE-signed copy</span>. That sends it to{" "}
                  {form.sentBy?.name ?? "the last signatory"} to sign and send for neelan.
                </p>
              </div>
            )}

            <div className="space-y-4 sm:space-y-6 lg:col-span-2">
              <NeelanItemsTable form={form} canEdit={canUpdate || canUpdateAssets} onChange={refresh} />

              {/* The FE signs the printout; its copy moves the form on. */}
              {form.status !== "DRAFT" && form.status !== "PENDING_CHECK" && (
                <AttachmentSection
                  referenceType={NEELAN_FE_FILE_TYPE}
                  referenceId={form.id}
                  title="FE-signed copy"
                  accept="application/pdf,image/png,image/jpeg"
                  descriptionPlaceholder="Description (optional)"
                  canAdd={canUpdate && (form.status === "PENDING_FE" || form.status === "PENDING_SEND")}
                  canDelete={canUpdate && form.status === "PENDING_SEND"}
                  onChange={() => {
                    queryClient.invalidateQueries({ queryKey: trpc.neelan.pathKey() });
                    queryClient.invalidateQueries({ queryKey: trpc.approvals.pathKey() });
                  }}
                  viewerClassName="h-[55vh] sm:h-[70vh]"
                  embedViewer
                />
              )}
            </div>

            <aside className="space-y-4 sm:space-y-6 lg:col-span-1">
              <section className="rounded-md border bg-card">
                <header className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <Users className="size-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">Signatories</h2>
                </header>
                <div className="space-y-2 p-3">
                  <SignatoryCard label="Prepared by" staff={form.preparedBy} signedAt={form.submittedAt} />
                  <SignatoryCard
                    label="Checked by"
                    staff={form.checkedBy}
                    signedAt={form.checkedAt}
                    rejectedAt={wasRejected && form.rejectedById === form.checkedById ? form.rejectedAt : null}
                  />
                  <div className="rounded-md border px-3 py-2.5">
                    <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                      FE approval
                    </div>
                    {form.feNameEn || form.feNameDv ? (
                      <>
                        <div className="mt-1 text-sm font-medium">{form.feNameEn || form.feNameDv}</div>
                        <div className="text-xs text-muted-foreground">{form.feDesignationEn || form.feDesignationDv}</div>
                      </>
                    ) : (
                      <div className="mt-1 text-sm text-muted-foreground/60">Not set</div>
                    )}
                    <div className="mt-1.5 text-[11px] text-muted-foreground">
                      {form.feApprovedAt
                        ? `Signed copy uploaded ${format(new Date(form.feApprovedAt), "d MMM yyyy")}`
                        : "Signs the printed form by hand."}
                    </div>
                  </div>
                  <SignatoryCard
                    label="Sent for neelan by"
                    staff={form.sentBy}
                    signedAt={form.sentAt}
                    rejectedAt={wasRejected && form.rejectedById === form.sentById ? form.rejectedAt : null}
                  />
                  {form.completedAt && (
                    <SignatoryCard label="Completed by" staff={form.completedBy} signedAt={form.completedAt} />
                  )}
                </div>
              </section>

              <section className="rounded-md border bg-card">
                <header className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
                  <Landmark className="size-4 text-muted-foreground" />
                  <h2 className="text-sm font-semibold">Heading</h2>
                </header>
                <dl className="divide-y px-4 text-sm sm:px-5">
                  <div className="py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Parent ministry</dt>
                    <dd dir="rtl" className={cn(DV, "mt-0.5", !form.ministryDv && "text-muted-foreground/60")}>
                      {form.ministryDv || "Set in Settings → General"}
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between py-2.5">
                    <dt className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Business area</dt>
                    <dd className="font-mono">{form.businessArea}</dd>
                  </div>
                </dl>
                {form.status === "DRAFT" && (
                  <p className="border-t px-4 py-2 text-[11px] text-muted-foreground sm:px-5">
                    Copied from settings when saved; fixed once the form is sent.
                  </p>
                )}
              </section>
            </aside>

            <section className="lg:col-span-3">
              <div className="mb-3 flex items-center gap-2 px-1">
                <History className="size-4 text-muted-foreground" />
                <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Timeline</h2>
              </div>
              <ApprovalTimeline events={form.approvalEvents} />
            </section>
          </>
        )}
      </div>
    </div>
  );
};

export default NeelanDetailPage;
