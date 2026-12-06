"use client";

import React, { useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ClipboardCheck, FileSpreadsheet, Loader2, Upload, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

type Preview = {
  totalRows: number;
  invalid: { row: number; name: string; error: string }[];
  changed: { id: string; name: string; system: number; counted: number; diff: number }[];
  created: { name: string; counted: number }[];
  unchanged: number;
  notCounted: { id: string; name: string; quantity: number }[];
};
type Result = { created: number; adjusted: number; unchanged: number; failed: { name: string; error: string }[] };
type Stage = "pick" | "loading" | "select-sheet" | "preview" | "committing" | "result";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
const signed = (n: number) => `${n > 0 ? "+" : "−"}${Math.abs(n)}`;

/** Loads a stock count sheet (Item Name | Quantity) and records each difference as at the count date. */
export function StockCountImport({ onImported, trigger }: { onImported?: () => void; trigger: (open: () => void) => React.ReactNode }) {
  const { toast } = useToast();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<Stage>("pick");
  const [file, setFile] = useState<File | null>(null);
  const [sheets, setSheets] = useState<string[]>([]);
  const [sheet, setSheet] = useState("");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [countDate, setCountDate] = useState(today);

  const reset = () => {
    setStage("pick");
    setFile(null);
    setSheets([]);
    setSheet("");
    setPreview(null);
    setResult(null);
    setError(null);
    setCountDate(today());
    if (inputRef.current) inputRef.current.value = "";
  };

  async function post(mode: "preview" | "commit", chosenSheet = sheet) {
    const fd = new FormData();
    fd.append("file", file!);
    fd.append("mode", mode);
    if (chosenSheet) fd.append("sheet", chosenSheet);
    if (mode === "commit") fd.append("date", countDate);
    const res = await fetch("/api/stock/count", { method: "POST", body: fd });
    const json = await res.json().catch(() => ({ error: `The server returned ${res.status}` }));
    return { ok: res.ok, json };
  }

  async function readFile(chosenSheet?: string) {
    if (!file) return;
    setStage("loading");
    setError(null);
    try {
      const { ok, json } = await post("preview", chosenSheet);
      if (!ok) {
        setError(json.error ?? "Could not read the file.");
        setStage("pick");
      } else if (json.needsSheet) {
        setSheets(json.sheets);
        setStage("select-sheet");
      } else {
        setPreview(json.summary);
        setStage("preview");
      }
    } catch {
      setError("Network error while uploading the file.");
      setStage("pick");
    }
  }

  async function commit() {
    setStage("committing");
    try {
      const { ok, json } = await post("commit");
      if (!ok) {
        toast({ title: "Stock count not recorded", description: json.error ?? "Could not record the count." });
        setStage("preview");
        return;
      }
      setResult(json.result);
      setStage("result");
      toast({ title: "Stock count recorded" });
      onImported?.();
    } catch {
      toast({ title: "Stock count not recorded", description: "Network error during import." });
      setStage("preview");
    }
  }

  const changes = preview ? preview.changed.length + preview.created.length : 0;

  return (
    <>
      {trigger(() => setOpen(true))}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (stage === "committing") return;
          if (!next) reset();
          setOpen(next);
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-2xl gap-0 overflow-y-auto p-0 sm:rounded-md">
          <div className="border-b px-6 py-5">
            <div className={LABEL}>{stage === "result" ? "Complete" : "Stock count"}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
              {stage === "result" ? "Stock count recorded" : "Import a stock count"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              A sheet with &ldquo;Item Name&rdquo; and &ldquo;Quantity&rdquo; columns. Each item is set to its counted
              quantity; new names become stock items.
            </DialogDescription>
          </div>

          <div className="px-6 py-5">
            {(stage === "pick" || stage === "loading") && (
              <>
                {!file ? (
                  <label
                    htmlFor="stock-count-input"
                    className="flex cursor-pointer flex-col items-center justify-center gap-3 rounded-md border border-dashed border-input bg-card p-10 text-center transition hover:bg-muted/40"
                  >
                    <span className="flex size-12 items-center justify-center rounded-md bg-muted">
                      <Upload className="size-5 text-muted-foreground" />
                    </span>
                    <span className="text-sm font-medium">Choose the count sheet (.xlsx)</span>
                    <input
                      ref={inputRef}
                      id="stock-count-input"
                      type="file"
                      accept=".xlsx"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        if (f && !f.name.toLowerCase().endsWith(".xlsx")) return setError("Please choose a .xlsx file.");
                        setError(null);
                        setFile(f);
                      }}
                    />
                  </label>
                ) : (
                  <div className="flex items-center gap-3 rounded-md border bg-card p-4">
                    <FileSpreadsheet className="size-5 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{file.name}</span>
                    {stage === "loading" ? (
                      <Loader2 className="size-4 animate-spin text-muted-foreground" />
                    ) : (
                      <button type="button" onClick={reset} aria-label="Remove file" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">
                        <X className="size-4" />
                      </button>
                    )}
                  </div>
                )}
                {error && (
                  <div className="mt-4 flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                    <AlertCircle className="mt-0.5 size-3.5 shrink-0" />
                    <span>{error}</span>
                  </div>
                )}
              </>
            )}

            {stage === "select-sheet" && (
              <div className="space-y-2">
                <p className="mb-3 text-sm text-muted-foreground">This workbook has several sheets. Which one is the count?</p>
                {sheets.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setSheet(name);
                      readFile(name);
                    }}
                    className="flex w-full items-center gap-3 rounded-md border bg-card px-4 py-3 text-left text-sm font-medium transition hover:bg-muted/50"
                  >
                    <FileSpreadsheet className="size-4 text-muted-foreground" />
                    {name}
                  </button>
                ))}
              </div>
            )}

            {stage === "preview" && preview && (
              <div className="space-y-5">
                <label className="grid max-w-[12rem] gap-1.5">
                  <span className={LABEL}>Counted on</span>
                  <Input type="date" value={countDate} max={today()} onChange={(e) => setCountDate(e.target.value)} className="h-9" />
                </label>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Tile label="Changed" value={preview.changed.length} tone={preview.changed.length ? "amber" : undefined} />
                  <Tile label="New items" value={preview.created.length} tone={preview.created.length ? "emerald" : undefined} />
                  <Tile label="Unchanged" value={preview.unchanged} />
                  <Tile label="Can't read" value={preview.invalid.length} tone={preview.invalid.length ? "red" : undefined} />
                </div>
                {preview.invalid.length > 0 && (
                  <List title="Rows that can't be read" dot="bg-red-500" open>
                    {preview.invalid.map((r) => (
                      <li key={r.row} className="flex justify-between gap-3 px-4 py-2 text-xs">
                        <span>
                          <span className="font-medium">{r.name}</span> <span className="text-red-700">{r.error}</span>
                        </span>
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground">row {r.row}</span>
                      </li>
                    ))}
                  </List>
                )}
                {preview.changed.length > 0 && (
                  <List title="Changed quantities" dot="bg-amber-500" open>
                    {preview.changed.map((c) => (
                      <li key={c.id} className="flex justify-between gap-3 px-4 py-2 text-xs tabular-nums">
                        <span className="font-medium">{c.name}</span>
                        <span className="shrink-0 font-mono">
                          {c.system} → {c.counted}{" "}
                          <span className={c.diff > 0 ? "text-emerald-700" : "text-red-700"}>({signed(c.diff)})</span>
                        </span>
                      </li>
                    ))}
                  </List>
                )}
                {preview.created.length > 0 && (
                  <List title="New stock items" dot="bg-emerald-500">
                    {preview.created.map((c) => (
                      <li key={c.name} className="flex justify-between gap-3 px-4 py-2 text-xs">
                        <span className="font-medium">{c.name}</span>
                        <span className="font-mono tabular-nums">{c.counted}</span>
                      </li>
                    ))}
                  </List>
                )}
                {preview.notCounted.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    {preview.notCounted.length} {preview.notCounted.length === 1 ? "item in the register isn't" : "items in the register aren't"} on
                    this sheet; {preview.notCounted.length === 1 ? "it stays" : "they stay"} as recorded.
                  </p>
                )}
              </div>
            )}

            {stage === "committing" && (
              <div className="flex flex-col items-center gap-3 py-10 text-sm text-muted-foreground">
                <Loader2 className="size-8 animate-spin" />
                Recording the count…
              </div>
            )}

            {stage === "result" && result && (
              <div className="space-y-5">
                <div className="flex flex-col items-center gap-2 pt-2 text-center">
                  <CheckCircle2 className="size-10 text-emerald-600" />
                </div>
                <div className="grid grid-cols-3 gap-3">
                  <Tile label="Adjusted" value={result.adjusted} tone="amber" />
                  <Tile label="New items" value={result.created} tone="emerald" />
                  <Tile label="Unchanged" value={result.unchanged} />
                </div>
                {result.failed.length > 0 && (
                  <List title={`Not recorded (${result.failed.length})`} dot="bg-red-500" open>
                    {result.failed.map((f) => (
                      <li key={f.name} className="px-4 py-2 text-xs">
                        <span className="font-medium">{f.name}</span> <span className="text-red-700">{f.error}</span>
                      </li>
                    ))}
                  </List>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            {stage === "result" ? (
              <button
                type="button"
                onClick={() => {
                  reset();
                  setOpen(false);
                }}
                className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background"
              >
                Done
              </button>
            ) : (
              <>
                {stage === "preview" && (
                  <button type="button" onClick={reset} className="mr-auto text-sm font-medium text-muted-foreground hover:text-foreground">
                    Choose another file
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    reset();
                    setOpen(false);
                  }}
                  disabled={stage === "committing"}
                  className="text-sm font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                >
                  Cancel
                </button>
                {(stage === "pick" || stage === "loading") && (
                  <button
                    type="button"
                    onClick={() => readFile()}
                    disabled={!file || stage === "loading"}
                    className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {stage === "loading" ? "Reading…" : "Continue"}
                  </button>
                )}
                {stage === "preview" && (
                  <button
                    type="button"
                    onClick={commit}
                    disabled={changes === 0}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ClipboardCheck className="size-4" />
                    {changes === 0 ? "Nothing to record" : `Record ${changes} ${changes === 1 ? "change" : "changes"}`}
                  </button>
                )}
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}

function Tile({ label, value, tone }: { label: string; value: number; tone?: "emerald" | "amber" | "red" }) {
  const color = tone === "emerald" ? "text-emerald-700" : tone === "amber" ? "text-amber-700" : tone === "red" ? "text-red-700" : "";
  return (
    <div className="rounded-md border bg-card px-3 py-2.5">
      <div className={LABEL}>{label}</div>
      <div className={`mt-1 font-mono text-xl font-medium tabular-nums ${color}`}>{value}</div>
    </div>
  );
}

function List({ title, dot, open, children }: { title: string; dot: string; open?: boolean; children: React.ReactNode }) {
  return (
    <details className="rounded-md border bg-card" open={open}>
      <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium">
        <span className={`size-1.5 rounded-full ${dot}`} />
        {title}
      </summary>
      <ul className="max-h-56 divide-y overflow-auto border-t">{children}</ul>
    </details>
  );
}
