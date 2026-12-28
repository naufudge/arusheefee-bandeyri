"use client";

import React, { useId, useState } from "react";
import { Check } from "lucide-react";
import { DisclosureButton } from "@/components/fiyes/FormEntries";
import type { StageState } from "@/lib/procurement";

/**
 * A procurement stage's section, collapsible from its header. It starts open
 * only while the stage is ongoing (`ongoingStages`), and follows the stage
 * until someone opens, closes or works in it.
 */
export function StageSection({
  index,
  icon: Icon,
  title,
  state,
  ongoing,
  badges,
  note,
  summary,
  actions,
  children,
}: {
  index: number;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  state: StageState;
  ongoing: boolean;
  /** Always beside the title, e.g. a status pill. */
  badges?: React.ReactNode;
  /** Beside the title while open. */
  note?: React.ReactNode;
  /** What's inside, while collapsed. */
  summary?: React.ReactNode;
  /** Buttons at the end of the header, open or not. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const bodyId = useId();
  const shown = choice ?? ongoing;
  const text = shown ? note : summary;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 sm:px-5">
        <h2 className="min-w-0 grow basis-60">
          <DisclosureButton shown={shown} onToggle={() => setChoice(!shown)} controls={bodyId}>
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-mono text-xs text-muted-foreground">{index + 1}</span>
              <Icon className="size-4 text-muted-foreground" />
              <span className="text-sm font-semibold">{title}</span>
              {badges}
              {text && (
                <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                  {!shown && state === "done" && <Check className="size-3.5 shrink-0 text-emerald-600" aria-label="Done" />}
                  {text}
                </span>
              )}
            </span>
          </DisclosureButton>
        </h2>
        {actions && <div className="flex flex-wrap items-center gap-2 empty:hidden">{actions}</div>}
      </header>
      {shown && (
        // Finishing a stage from inside its section mustn't close it on you.
        <div id={bodyId} className="border-t" onClickCapture={() => setChoice(true)}>
          {children}
        </div>
      )}
    </section>
  );
}
