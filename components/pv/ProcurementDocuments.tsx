"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileStack, FileText } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";
import { isPreviewable } from "@/lib/attachment-kind";
import { attachmentUrl, INVOICE_AND_PO, type DocsSource } from "@/lib/docs-source";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import type { BundlePart, BundleSection } from "@/lib/pdf-bundle";
import { bundlePart, procurementDocHref, type ProcurementDoc, type ProcurementFormDoc } from "./procurement-docs";

type Built = { docs: ProcurementDoc[]; attempt: number } & (
  | { url: string | null; sections: BundleSection[]; note: string | null }
  | { error: string }
);
type Progress = { docs: ProcurementDoc[]; attempt: number; started: number; label: string };

const LINK_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted";
// Past this many documents the bar is one continuous fill instead of segments.
const MAX_SEGMENTS = 24;

/** Exactly one source: a saved PV, or the payment request a new PV is for. */
type SourceProps =
  | { pvNum: string; procurementId?: never; poNum?: never; periodId?: never }
  | { procurementId: string; pvNum?: never; poNum?: never; periodId?: never }
  | { poNum: string; pvNum?: never; procurementId?: never; periodId?: never }
  | { periodId: string; pvNum?: never; procurementId?: never; poNum?: never };

/**
 * A PV's reference documents (for a procurement: invoices, PO, CEA, asset
 * creation, Bandeyri GSR approval, price evaluation with its quotations, GSR;
 * for a recurring payment: invoices, PO, memo, agreement) merged into one
 * scrollable PDF, in the order they print after the PV. Opened through the PV,
 * or through the payment request while its PV is being created, so their
 * reader sees them all. `invoiceAndPoOnly` (PV create/edit) keeps just the
 * invoice and PO, the files the PV is written from. Renders nothing when
 * there are none.
 */
export function ProcurementDocuments({
  viewerClassName,
  invoiceAndPoOnly = false,
  pvNum,
  procurementId,
  poNum,
  periodId,
}: SourceProps & { viewerClassName?: string; invoiceAndPoOnly?: boolean }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const source = useMemo<DocsSource>(
    () => (pvNum ? { pvNum } : procurementId ? { procurementId } : poNum ? { poNum } : { periodId: periodId ?? "" }),
    [pvNum, procurementId, poNum, periodId],
  );
  const { data } = useQuery(trpc.pv.referenceDocs.queryOptions(source));
  const docs = useMemo(
    () =>
      invoiceAndPoOnly
        ? data?.docs.filter((d) => d.kind === "files" && INVOICE_AND_PO.includes(d.group))
        : data?.docs,
    [data, invoiceAndPoOnly],
  );
  // "Go to form" only where the form's own page would open for them.
  const canOpenForm: Record<ProcurementFormDoc["kind"], boolean> = {
    gsr: useHasPermission(PERMISSIONS.GSR_READ),
    priceEval: useHasPermission(PERMISSIONS.PRICEEVAL_READ),
    assetCreation: useHasPermission(PERMISSIONS.ASSETCREATION_READ),
  };

  const [built, setBuilt] = useState<Built | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!docs?.length) return;
    let cancelled = false;
    let url: string | null = null;
    let started = 0;
    const step = (label: string) => {
      started += 1;
      if (!cancelled) setProgress({ docs, attempt, started, label });
    };
    (async () => {
      const { assemblePdf, bundleNotes } = await import("@/lib/pdf-bundle");
      const errors: string[] = [];
      const skipped: string[] = [];
      const parts: BundlePart[] = [];
      for (const doc of docs) {
        // Files the viewer can't show (.docx, …) are linked separately instead.
        const d = doc.kind === "files" ? { ...doc, files: doc.files.filter(isPreviewable) } : doc;
        if (d.kind === "files" && d.files.length === 0) continue;
        // Forms render here; files load in assemblePdf (onFile).
        if (d.kind !== "files") step(d.label);
        try {
          parts.push(...(await bundlePart(queryClient, trpc, d, source, errors, skipped)));
        } catch {
          errors.push(doc.label);
        }
      }
      const result = parts.length > 0 ? await assemblePdf(parts, { docsOf: source, onFile: step }) : null;
      if (result) {
        errors.push(...result.errors);
        skipped.push(...result.skipped);
      }
      return { result, note: bundleNotes({ errors, skipped }) };
    })()
      .then(({ result, note }) => {
        if (cancelled) return;
        const pages = result && result.sections.length > 0;
        if (pages) url = URL.createObjectURL(result.blob);
        setBuilt({ docs, attempt, url, sections: pages ? result.sections : [], note });
      })
      .catch((err) => {
        if (cancelled) return;
        setBuilt({ docs, attempt, error: err instanceof Error ? err.message : "The documents couldn't be prepared." });
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [docs, attempt, source, queryClient, trpc]);

  // A build (or progress) for an older list or attempt is replaced, not shown.
  const current = <T extends { docs: ProcurementDoc[]; attempt: number }>(x: T | null) =>
    x && x.docs === docs && x.attempt === attempt ? x : null;
  const view = current(built);
  const loading = current(progress);

  // Page jumps remount the frame, which every browser's PDF viewer honours.
  const [jump, setJump] = useState<{ url: string; page: number; n: number } | null>(null);
  const viewUrl = view && "url" in view ? view.url : null;
  const page = jump && jump.url === viewUrl ? jump.page : 1;

  const forms = useMemo(
    () => new Map((docs ?? []).flatMap((d) => (d.kind === "files" ? [] : [[d.label, d] as const]))),
    [docs],
  );
  const separate = useMemo(
    () =>
      (docs ?? []).flatMap((d) =>
        d.kind === "files" ? d.files.filter((f) => !isPreviewable(f)).map((f) => ({ ...f, group: d.label })) : [],
      ),
    [docs],
  );
  const count = (docs ?? []).reduce((n, d) => n + (d.kind === "files" ? d.files.length : 1), 0);
  // What the progress bar counts: each form, and each file the viewer shows.
  const total = count - separate.length;

  if (!docs?.length) return null;
  const frame = `w-full bg-muted/30 ${viewerClassName ?? "h-[75vh]"}`;
  const title = invoiceAndPoOnly ? invoiceAndPoTitle(docs) : "Reference documents";
  const tryAgain = (
    <button
      type="button"
      onClick={() => setAttempt((n) => n + 1)}
      className="font-medium text-foreground underline-offset-2 hover:underline"
    >
      Try again
    </button>
  );

  return (
    <section className="rounded-md border bg-card">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <FileStack className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">{title}</h3>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {count}
          </span>
        </div>
        {viewUrl && (
          <a href={viewUrl} target="_blank" rel="noopener noreferrer" className={LINK_BUTTON} title="Open in new tab">
            <ExternalLink className="size-3.5" />
            Open
          </a>
        )}
      </header>

      {view && "sections" in view && view.sections.length > 1 && (
        <nav aria-label="Contents" className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b px-4 py-2.5 text-xs">
          {view.sections.map((s) => {
            const form = forms.get(s.label);
            return (
              <span key={s.page} className="inline-flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => viewUrl && setJump((j) => ({ url: viewUrl, page: s.page, n: (j?.n ?? 0) + 1 }))}
                  className="font-medium text-foreground/80 underline-offset-2 transition hover:text-foreground hover:underline"
                >
                  {s.label}
                </button>
                <span className="font-mono text-[10px] tabular-nums text-muted-foreground">p. {s.page}</span>
                {form && canOpenForm[form.kind] && (
                  <Link
                    href={procurementDocHref(form)}
                    aria-label={`Go to ${form.label}`}
                    title="Go to the form"
                    className="text-muted-foreground transition hover:text-foreground"
                  >
                    <ExternalLink className="size-3" />
                  </Link>
                )}
              </span>
            );
          })}
        </nav>
      )}

      {(separate.length > 0 || (view && "note" in view && view.note)) && (
        <div className="space-y-1.5 border-b px-4 py-2.5 text-xs text-muted-foreground">
          {view && "note" in view && view.note && <p>{view.note}</p>}
          {separate.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>Open separately:</span>
              {separate.map((f) => (
                <a
                  key={f.id}
                  href={attachmentUrl(f.id, source)}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={f.group}
                  className="inline-flex items-center gap-1 font-medium text-foreground/80 underline-offset-2 hover:text-foreground hover:underline"
                >
                  <FileText className="size-3.5" />
                  {f.originalName ?? f.description}
                </a>
              ))}
            </p>
          )}
        </div>
      )}

      {!view ? (
        total > 0 && (
          // Holds the viewer's height so the page doesn't jump when the PDF arrives.
          <div className={cn(frame, "flex items-center justify-center px-6")}>
            <DocsProgress started={loading?.started ?? 0} total={total} label={loading?.label ?? null} />
          </div>
        )
      ) : "error" in view ? (
        <div className="px-4 py-12 text-center text-xs text-muted-foreground">
          {view.error} {tryAgain}
        </div>
      ) : viewUrl ? (
        <div className={frame}>
          <iframe
            key={`${viewUrl}-${jump?.n ?? 0}`}
            src={`${viewUrl}#page=${page}`}
            title={title}
            className="h-full w-full border-0"
          />
        </div>
      ) : (
        separate.length === 0 && (
          <div className="px-4 py-12 text-center text-xs text-muted-foreground">
            None of the documents could be prepared. {tryAgain}
          </div>
        )
      )}
    </section>
  );
}

// "Invoice and purchase order", or whichever of the two there is.
function invoiceAndPoTitle(docs: ProcurementDoc[]) {
  const has = (group: string) => docs.some((d) => d.kind === "files" && d.group === group);
  if (has("invoice") && has("po")) return "Invoice and purchase order";
  return has("po") ? "Purchase order" : "Invoice";
}

/**
 * One segment per document, filled as each finishes; the one loading now
 * pulses. `started` counts the documents begun, so the ones before it are done.
 */
function DocsProgress({ started, total, label }: { started: number; total: number; label: string | null }) {
  const done = Math.max(0, started - 1);
  const segmented = total <= MAX_SEGMENTS;
  return (
    <div
      role="progressbar"
      aria-label="Preparing reference documents"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={label ? `${started} of ${total}: ${label}` : "Starting"}
      className="w-full max-w-sm"
    >
      <div className="flex items-baseline justify-between gap-3 text-xs">
        <span className="truncate text-foreground/80" title={label ?? undefined}>
          {label ? `Loading ${label}` : "Preparing documents"}
        </span>
        {started > 0 && (
          <span className="shrink-0 tabular-nums text-muted-foreground">
            {started} of {total}
          </span>
        )}
      </div>
      {segmented ? (
        <div className="mt-2.5 flex h-1.5 gap-1">
          {Array.from({ length: total }, (_, i) => (
            <span
              key={i}
              className={cn(
                "h-full flex-1 rounded-full transition-colors duration-300 motion-reduce:transition-none",
                i < done
                  ? "bg-foreground"
                  : i === done && started > 0
                    ? "animate-pulse bg-foreground/40 motion-reduce:animate-none"
                    : "bg-foreground/10",
              )}
            />
          ))}
        </div>
      ) : (
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-foreground/10">
          <div
            className="h-full rounded-full bg-foreground transition-[width] duration-300 motion-reduce:transition-none"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}
