"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, FileStack, FileText, Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc";
import { attachmentUrl, isPreviewable } from "@/lib/attachment-kind";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import type { BundlePart, BundleSection } from "@/lib/pdf-bundle";
import { bundlePart, procurementDocHref, type ProcurementDoc, type ProcurementFormDoc } from "./procurement-docs";

type Built = { docs: ProcurementDoc[]; attempt: number } & (
  | { url: string | null; sections: BundleSection[]; note: string | null }
  | { error: string }
);

const LINK_BUTTON =
  "inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted";

/**
 * A procurement or recurring payment PV's reference documents (for a
 * procurement: invoices, PO, CEA, asset creation, Bandeyri GSR approval,
 * price evaluation with its quotations, GSR; for a recurring payment:
 * invoices, PO, memo, agreement) merged into one scrollable PDF, in the order
 * they print after the PV. Opened through the PV, so anyone who can read the
 * PV sees them all.
 */
export function ProcurementDocuments({ pvNum, viewerClassName }: { pvNum: string; viewerClassName?: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data } = useQuery(trpc.pv.referenceDocs.queryOptions({ pvNum }));
  const docs = data?.docs;
  // "Go to form" only where the form's own page would open for them.
  const canOpenForm: Record<ProcurementFormDoc["kind"], boolean> = {
    gsr: useHasPermission(PERMISSIONS.GSR_READ),
    priceEval: useHasPermission(PERMISSIONS.PRICEEVAL_READ),
    assetCreation: useHasPermission(PERMISSIONS.ASSETCREATION_READ),
  };

  const [built, setBuilt] = useState<Built | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!docs?.length) return;
    let cancelled = false;
    let url: string | null = null;
    (async () => {
      const { assemblePdf, bundleNotes } = await import("@/lib/pdf-bundle");
      const errors: string[] = [];
      const skipped: string[] = [];
      const parts: BundlePart[] = [];
      for (const doc of docs) {
        // Files the viewer can't show (.docx, …) are linked separately instead.
        const d = doc.kind === "files" ? { ...doc, files: doc.files.filter(isPreviewable) } : doc;
        if (d.kind === "files" && d.files.length === 0) continue;
        try {
          parts.push(...(await bundlePart(queryClient, trpc, d, pvNum, errors, skipped)));
        } catch {
          errors.push(doc.label);
        }
      }
      const result = parts.length > 0 ? await assemblePdf(parts, { pvNum }) : null;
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
  }, [docs, attempt, pvNum, queryClient, trpc]);

  // A build for an older list (or attempt) is replaced, not shown.
  const view = built && built.docs === docs && built.attempt === attempt ? built : null;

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

  if (!docs?.length) return null;
  const frame = `w-full bg-muted/30 ${viewerClassName ?? "h-[75vh]"}`;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <FileStack className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Reference documents</h3>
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
                  href={attachmentUrl(f.id, pvNum)}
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
        <div className="flex items-center justify-center gap-2 px-4 py-12 text-xs text-muted-foreground">
          <Loader2 className="size-4 animate-spin" />
          Preparing documents…
        </div>
      ) : "error" in view ? (
        <div className="px-4 py-12 text-center text-xs text-muted-foreground">
          {view.error}{" "}
          <button
            type="button"
            onClick={() => setAttempt((n) => n + 1)}
            className="font-medium text-foreground underline-offset-2 hover:underline"
          >
            Try again
          </button>
        </div>
      ) : viewUrl ? (
        <div className={frame}>
          <iframe
            key={`${viewUrl}-${jump?.n ?? 0}`}
            src={`${viewUrl}#page=${page}`}
            title="Reference documents"
            className="h-full w-full border-0"
          />
        </div>
      ) : (
        separate.length === 0 && (
          <div className="px-4 py-12 text-center text-xs text-muted-foreground">
            None of the documents could be prepared.{" "}
            <button
              type="button"
              onClick={() => setAttempt((n) => n + 1)}
              className="font-medium text-foreground underline-offset-2 hover:underline"
            >
              Try again
            </button>
          </div>
        )
      )}
    </section>
  );
}
