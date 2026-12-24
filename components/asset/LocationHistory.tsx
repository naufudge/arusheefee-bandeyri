import React from "react";
import { format } from "date-fns";
import { History } from "lucide-react";
import { cn } from "@/lib/utils";

export interface LocationChange {
  id: string;
  fromLocation: string | null;
  toLocation: string;
  note: string | null;
  createdAt: string | Date;
  changedBy: { name: string };
}

/**
 * Where the asset has been, newest first: one stop per logged move, then where
 * it was before the first one. Unmoved assets show just their present location.
 */
export function LocationHistory({
  presentLocation,
  changes,
}: {
  presentLocation: string | null;
  changes: LocationChange[];
}) {
  const oldest = changes[changes.length - 1];
  const stops = oldest
    ? [
        ...changes.map((c) => ({ key: c.id, location: c.toLocation as string | null, change: c as LocationChange | null })),
        { key: "start", location: oldest.fromLocation, change: null },
      ]
    : [{ key: "now", location: presentLocation, change: null }];

  return (
    <section className="rounded-md border bg-card">
      <header className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
        <History className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Location history</h2>
        <span className="ml-auto font-mono text-[11px] text-muted-foreground tabular-nums">
          {changes.length} {changes.length === 1 ? "move" : "moves"}
        </span>
      </header>
      <ol className="px-4 py-4 sm:px-5">
        {stops.map((s, i) => {
          const isNow = i === 0;
          return (
            <li key={s.key} className="relative flex gap-3 pb-5 last:pb-0">
              {i < stops.length - 1 && (
                <span aria-hidden className="absolute bottom-0 left-[7px] top-[19px] w-px bg-border" />
              )}
              <span
                aria-hidden
                className={cn(
                  "mt-[3px] size-[15px] shrink-0 rounded-full border-2",
                  isNow ? "border-foreground bg-foreground ring-4 ring-foreground/10" : "border-muted-foreground/40 bg-card",
                )}
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span
                    className={cn(
                      "break-words text-sm",
                      isNow ? "font-medium" : "text-muted-foreground",
                      !s.location && "italic",
                    )}
                  >
                    {s.location ?? "Not recorded"}
                  </span>
                  {isNow && (
                    <span className="inline-flex h-5 items-center rounded-full bg-muted px-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
                      Now
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-xs text-muted-foreground">
                  {s.change ? (
                    <>
                      Moved here {format(new Date(s.change.createdAt), "d MMM yyyy, HH:mm")} by {s.change.changedBy.name}
                    </>
                  ) : oldest ? (
                    "Before the first logged move"
                  ) : (
                    "No moves logged yet. Each location update is recorded here."
                  )}
                </div>
                {s.change?.note && (
                  <p className="mt-1.5 whitespace-pre-wrap rounded bg-muted/40 p-2 text-xs text-foreground">{s.change.note}</p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
