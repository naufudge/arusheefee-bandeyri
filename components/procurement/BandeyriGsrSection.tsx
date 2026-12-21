"use client";

import React from "react";
import { format } from "date-fns";
import { useQueryClient } from "@tanstack/react-query";
import { Landmark } from "lucide-react";
import { cn } from "@/lib/utils";
import { AttachmentSection } from "@/components/attachments/AttachmentSection";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { BANDEYRI_GSR_FILE_TYPE } from "@/lib/procurement";
import { StageActivity } from "./StageActivity";
import type { ProcurementSummary } from "./types";

const KINDS = new Set(["BANDEYRI_GSR_APPROVED", "BANDEYRI_GSR_REMOVED"]);

/**
 * The Bandeyri GSR approval stage: the approval document from the Finance
 * Ministry's Bandeyri system (not this app). Uploading it completes the
 * stage, and makes an asset purchase's draft asset creation forms if its price
 * evaluation is approved; removing the last file reopens it.
 */
export function BandeyriGsrSection({
  p,
  index,
  canManage,
}: {
  p: ProcurementSummary;
  index: number;
  canManage: boolean;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const onFilesChange = (added?: { assetForms: number }) => {
    queryClient.invalidateQueries({ queryKey: trpc.procurement.getById.queryKey({ id: p.id }) });
    if (!added?.assetForms) return;
    toast({
      title: "Bandeyri GSR approval attached",
      description: `${added.assetForms} draft asset creation ${added.assetForms === 1 ? "form was" : "forms were"} made from the price evaluation's items.`,
    });
    queryClient.invalidateQueries({ queryKey: trpc.assetCreation.pathKey() });
  };

  const approved = Boolean(p.bandeyriGsrApprovedAt);
  const events = p.events.filter((e) => KINDS.has(e.kind));
  const by = [...events].reverse().find((e) => e.kind === "BANDEYRI_GSR_APPROVED")?.actor.name;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex flex-wrap items-center gap-2 border-b px-4 py-3 sm:px-5">
        <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
        <Landmark className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Bandeyri GSR approval</h2>
        <span
          className={cn(
            "rounded-full border px-2 py-0.5 text-[11px] font-medium",
            approved
              ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800/60 dark:bg-emerald-900/20 dark:text-emerald-300"
              : "border-border bg-muted/40 text-muted-foreground",
          )}
        >
          {approved ? "Approved" : "Awaiting approval"}
        </span>
        <span className="text-[11px] text-muted-foreground">From the Finance Ministry&apos;s Bandeyri portal</span>
      </header>

      {approved && (
        <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 border-b bg-emerald-50/50 px-4 py-3 text-sm dark:bg-emerald-900/10 sm:px-5">
          <span>
            Uploaded <span className="font-medium">{format(new Date(p.bandeyriGsrApprovedAt!), "d MMM yyyy")}</span>
          </span>
          {by && <span className="text-muted-foreground">by {by}</span>}
        </div>
      )}

      <div className="p-4 sm:p-5">
        <AttachmentSection
          referenceType={BANDEYRI_GSR_FILE_TYPE}
          referenceId={p.id}
          title="Approval document"
          accept="application/pdf,image/png,image/jpeg"
          descriptionPlaceholder="Description (optional)"
          canAdd={canManage}
          canDelete={canManage}
          onChange={onFilesChange}
        />
      </div>

      <StageActivity events={events} />
    </section>
  );
}
