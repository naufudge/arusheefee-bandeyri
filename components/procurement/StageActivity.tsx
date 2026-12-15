"use client";

import React, { useId, useState } from "react";
import { History } from "lucide-react";
import { ApprovalTimeline } from "@/components/approval/ApprovalTimeline";
import { DisclosureButton } from "@/components/fiyes/FormEntries";
import type { ProcurementSummary } from "./types";

/** A recorded stage's events, collapsed by default: its state is shown above. */
export function StageActivity({ events }: { events: ProcurementSummary["events"] }) {
  const [shown, setShown] = useState(false);
  const bodyId = useId();
  if (events.length === 0) return null;
  return (
    <div className="border-t px-4 py-3 sm:px-5">
      <DisclosureButton shown={shown} onToggle={() => setShown((s) => !s)} controls={bodyId}>
        <History className="size-4 text-muted-foreground" />
        <span className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Activity</span>
        <span className="text-xs tabular-nums text-muted-foreground">{events.length}</span>
      </DisclosureButton>
      {shown && (
        <div id={bodyId} className="pt-3">
          <ApprovalTimeline events={events} />
        </div>
      )}
    </div>
  );
}
