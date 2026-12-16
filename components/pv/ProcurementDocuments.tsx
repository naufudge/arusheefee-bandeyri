"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Download, ExternalLink, FileStack, FileText, Image as ImageIcon, Loader2 } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useTRPC } from "@/lib/trpc";
import { getAttachmentKind } from "@/lib/attachment-kind";
import { AttachmentPreview, type PreviewAttachment } from "@/components/attachments/AttachmentPreview";
import {
  buildProcurementDocPdf,
  procurementDocHref,
  type ProcurementDoc,
  type ProcurementFormDoc,
} from "./procurement-docs";

type Tab =
  | { key: string; label: string; file: PreviewAttachment }
  | { key: string; label: string; form: ProcurementFormDoc };

type Rendered = { url: string; note: string | null } | { error: string };

// One tab per file or form, in the order the PV's PDF prints them.
function toTabs(docs: ProcurementDoc[]): Tab[] {
  return docs.flatMap((d): Tab[] =>
    d.kind === "files"
      ? d.files.map((file, i) => ({
          key: `file-${file.id}`,
          label: d.files.length > 1 ? `${d.label} ${i + 1}` : d.label,
          file,
        }))
      : [{ key: `${d.kind}-${d.num}`, label: d.label, form: d }],
  );
}

/**
 * A procurement or recurring payment PV's reference documents (for a
 * procurement: invoices, PO, CEA, asset creation, price evaluation with its
 * quotations, GSR; for a recurring payment: invoices, PO, memo, agreement),
 * viewed in place. Forms are rendered to PDF the first time their tab is
 * opened.
 */
export function ProcurementDocuments({ pvNum, viewerClassName }: { pvNum: string; viewerClassName?: string }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { data } = useQuery(trpc.pv.referenceDocs.queryOptions({ pvNum }));
  const tabs = useMemo(() => toTabs(data?.docs ?? []), [data]);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const selected = tabs.find((t) => t.key === selectedKey) ?? tabs[0] ?? null;

  const [rendered, setRendered] = useState<Record<string, Rendered>>({});
  const started = useRef(new Set<string>());
  const urls = useRef<string[]>([]);
  useEffect(() => {
    const list = urls.current;
    return () => list.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const form = selected && "form" in selected ? selected.form : null;
  const formKey = form ? selected?.key ?? null : null;
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!form || !formKey || started.current.has(formKey)) return;
    started.current.add(formKey);
    buildProcurementDocPdf(queryClient, trpc, form).then(
      (result) => {
        const url = URL.createObjectURL(result.blob);
        urls.current.push(url);
        const missing = [...result.errors, ...result.skipped];
        const note = missing.length ? `Not included: ${missing.join(", ")}` : null;
        setRendered((m) => ({ ...m, [formKey]: { url, note } }));
      },
      (err) => {
        const error = err instanceof Error ? err.message : "This document couldn't be prepared.";
        setRendered((m) => ({ ...m, [formKey]: { error } }));
      },
    );
  }, [form, formKey, attempt, queryClient, trpc]);

  const retry = (key: string) => {
    started.current.delete(key);
    setRendered((m) => {
      const next = { ...m };
      delete next[key];
      return next;
    });
    setAttempt((n) => n + 1);
  };

  if (!data || (tabs.length === 0 && data.withheld.length === 0)) return null;
  const view = selected && "form" in selected ? rendered[selected.key] : undefined;
  const frame = `w-full bg-muted/30 ${viewerClassName ?? "h-[75vh]"}`;

  return (
    <section className="rounded-md border bg-card">
      <header className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <FileStack className="size-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Reference documents</h3>
          <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
            {tabs.length}
          </span>
        </div>
      </header>

      {data.withheld.length > 0 && (
        <p className="border-b px-4 py-2.5 text-xs text-muted-foreground">
          Your role can&apos;t open: {data.withheld.join(", ")}.
        </p>
      )}

      {tabs.length > 1 && (
        <div className="flex flex-wrap gap-1.5 border-b px-4 py-2.5">
          {tabs.map((t) => {
            const active = t.key === selected?.key;
            const isImage = "file" in t && getAttachmentKind(t.file) === "image";
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setSelectedKey(t.key)}
                aria-pressed={active}
                title={t.label}
                className={`inline-flex max-w-[260px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? "border-foreground/30 bg-muted text-foreground"
                    : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground"
                }`}
              >
                {isImage ? <ImageIcon className="size-3.5 shrink-0" /> : <FileText className="size-3.5 shrink-0" />}
                <span className="truncate">{t.label}</span>
              </button>
            );
          })}
        </div>
      )}

      {selected && (
        <div className="flex items-center justify-between gap-3 border-b px-4 py-2.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-medium">{selected.label}</div>
            <div className="truncate text-[11px] text-muted-foreground">
              {"file" in selected
                ? selected.file.description !== selected.file.originalName
                  ? `${selected.file.description} · ${selected.file.originalName ?? "—"}`
                  : (selected.file.originalName ?? "—")
                : view && "note" in view && view.note
                  ? view.note
                  : "As it prints after the PV"}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {"file" in selected ? (
              <a
                href={`/api/attachment/${selected.file.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted"
                title="Open in new tab"
              >
                <Download className="size-3.5" />
                Open
              </a>
            ) : (
              <Link
                href={procurementDocHref(selected.form)}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium transition hover:bg-muted"
                title="Go to the form"
              >
                <ExternalLink className="size-3.5" />
                Go to form
              </Link>
            )}
          </div>
        </div>
      )}

      {selected &&
        ("file" in selected ? (
          <div className={frame}>
            <AttachmentPreview attachment={selected.file} />
          </div>
        ) : view && "url" in view ? (
          <div className={frame}>
            <iframe key={selected.key} src={view.url} title={selected.label} className="h-full w-full border-0" />
          </div>
        ) : view && "error" in view ? (
          <div className="px-4 py-12 text-center text-xs text-muted-foreground">
            {view.error}{" "}
            <button type="button" onClick={() => retry(selected.key)} className="font-medium text-foreground underline-offset-2 hover:underline">
              Try again
            </button>
          </div>
        ) : (
          <div className="flex items-center justify-center gap-2 px-4 py-12 text-xs text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            Preparing {selected.label}…
          </div>
        ))}
    </section>
  );
}
