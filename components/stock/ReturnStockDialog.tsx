"use client";

import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { useToast } from "@/hooks/use-toast";
import { RETURN_LINES_MAX } from "@/lib/stock";
import { useTRPC } from "@/lib/trpc";
import { cn } from "@/lib/utils";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const NO_GSR = "none";
const whole = (s: string) => (/^\d+$/.test(s.trim()) ? Number(s.trim()) : null);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

type FixedItem = { id: string; name: string };

/**
 * Puts items handed back into stock: several items, or with `item` just that
 * one (1 by default). Optionally recorded against the Issue from stock GSR
 * they came out on, which caps each item at what it still has out.
 */
export function ReturnStockDialog({ trigger, item }: { trigger: React.ReactNode; item?: FixedItem }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92svh] max-w-lg gap-0 overflow-y-auto p-0 sm:rounded-md">
        {/* Inside the content, so the form starts fresh each time it opens. */}
        <ReturnForm item={item} onDone={() => setOpen(false)} />
      </DialogContent>
    </Dialog>
  );
}

type Line = { key: number; stockItemId: string | null; qty: string };

function ReturnForm({ item, onDone }: { item?: FixedItem; onDone: () => void }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const { data: stock } = useQuery(trpc.stock.options.queryOptions());
  const { data: sources, isLoading: sourcesLoading } = useQuery(trpc.stock.returnSources.queryOptions());
  const { data: staff } = useQuery(trpc.staff.list.queryOptions());

  const [gsrId, setGsrId] = useState<string>(NO_GSR);
  const [lines, setLines] = useState<Line[]>([{ key: 0, stockItemId: item?.id ?? null, qty: item ? "1" : "" }]);
  const [nextKey, setNextKey] = useState(1);
  // Against a GSR: quantity per item, keyed by stock item id.
  const [gsrQty, setGsrQty] = useState<Record<string, string>>({});
  const [returnedById, setReturnedById] = useState<string | null>(null);
  const [byPicked, setByPicked] = useState(false);
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");

  // From an item's page, only GSRs that still have that item out.
  const gsrs = useMemo(
    () => (sources ?? []).filter((g) => !item || g.items.some((i) => i.stockItemId === item.id)),
    [sources, item],
  );
  const gsr = gsrs.find((g) => g.id === gsrId) ?? null;
  const gsrItems = gsr ? gsr.items.filter((i) => !item || i.stockItemId === item.id) : [];

  const staffList = useMemo(() => (staff ?? []).filter((s) => s.designation?.trim()), [staff]);
  const staffOptions = useMemo(
    () => staffList.map((s) => ({ value: s.id, label: s.name, hint: s.designation })),
    [staffList],
  );
  // Returned by is the logged-in user until someone else is picked (or a GSR's requester).
  const me = useCurrentStaff(staffList);
  const returnedBy = returnedById ?? me?.id ?? null;
  const gsrOptions = useMemo(
    () => [
      { value: NO_GSR, label: "Not from a GSR" },
      ...gsrs.map((g) => ({
        value: g.id,
        label: `GSR ${g.gsrFormNum}`,
        hint: [g.requestedBy?.name, plural(g.items.length, "item") + " out"].filter(Boolean).join(" · "),
      })),
    ],
    [gsrs],
  );
  const onHand = useMemo(() => new Map((stock ?? []).map((s) => [s.id, s.quantity])), [stock]);

  function pickGsr(id: string) {
    setGsrId(id);
    setGsrQty(item ? { [item.id]: "1" } : {});
    // Whoever the items were issued to is usually who brings them back.
    const g = gsrs.find((x) => x.id === id);
    if (g?.requestedBy && !byPicked) setReturnedById(g.requestedBy.id);
  }

  // What will be sent. `error` is something entered wrongly (shown as you
  // type); `missing` is something not filled in yet (said on submit).
  const picked: { stockItemId: string; quantity: number }[] = [];
  let error: string | null = null;
  if (gsr) {
    for (const it of gsrItems) {
      const raw = gsrQty[it.stockItemId] ?? "";
      if (!raw.trim()) continue;
      const n = whole(raw);
      if (n === null) error ??= `Enter a whole number for ${it.name}.`;
      else if (n > it.out) error ??= `Only ${it.out} ${it.name} still out on this GSR.`;
      else if (n > 0) picked.push({ stockItemId: it.stockItemId, quantity: n });
    }
  } else {
    for (const l of lines) {
      if (!l.stockItemId && !l.qty.trim()) continue;
      const n = whole(l.qty);
      if (!l.stockItemId) error ??= "Pick an item for each line.";
      else if (!l.qty.trim()) continue;
      else if (n === null || n === 0) error ??= "Enter a whole number of at least 1 for each item.";
      else picked.push({ stockItemId: l.stockItemId, quantity: n });
    }
  }
  const missing =
    picked.length === 0
      ? gsr
        ? "Enter how many of each item came back."
        : "Add an item and how many came back."
      : !returnedBy
        ? "Pick who returned the items."
        : null;
  const problem = error ?? missing;
  const units = picked.reduce((n, l) => n + l.quantity, 0);

  const returnMutation = useMutation(
    trpc.stock.returnItems.mutationOptions({
      onSuccess: (res) => {
        toast({
          title: "Returned to stock",
          description: `${plural(res.units, "unit")} of ${plural(res.items, "item")} added${gsr ? ` against GSR ${gsr.gsrFormNum}` : ""}.`,
        });
        queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.options.queryKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.get.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.stock.returnSources.queryKey() });
        onDone();
      },
      onError: (err) => {
        toast({ title: "Could not return the items", description: err.message });
        queryClient.invalidateQueries({ queryKey: trpc.stock.returnSources.queryKey() });
      },
    }),
  );

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (problem) return toast({ title: problem });
    returnMutation.mutate({
      lines: picked,
      date: new Date(`${date}T00:00:00Z`),
      returnedById: returnedBy!,
      gsrFormId: gsr?.id ?? null,
      note: note.trim() || null,
    });
  }

  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  return (
    <form onSubmit={submit}>
      <div className="border-b px-6 py-5">
        <div className={LABEL}>Return</div>
        <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
          {item ? `Return ${item.name}` : "Return items to stock"}
        </DialogTitle>
        <DialogDescription className="mt-1 text-sm text-muted-foreground">
          Items handed back go back on the shelf and are added to what&apos;s on hand.
        </DialogDescription>
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 px-6 py-6">
        {/* Where they came from */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <span className={LABEL}>
            Issued on <span className="ml-1 normal-case tracking-normal">(optional)</span>
          </span>
          <SearchableSelect
            modal
            value={gsrId}
            onValueChange={pickGsr}
            options={gsrOptions}
            loading={sourcesLoading}
            placeholder="Not from a GSR"
            searchPlaceholder="Search by GSR number or name…"
            emptyMessage="No GSRs with items still out"
            className="h-9"
          />
          <p className="text-xs text-muted-foreground">
            {gsr
              ? "Each item can come back up to what this GSR still has out."
              : gsrs.length
                ? "Pick the Issue from stock GSR they were given out on, to return them against it."
                : "No completed Issue from stock GSR has items still out, so this return stands on its own."}
          </p>
        </div>

        {/* What came back */}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <span className={LABEL}>Items</span>
            {gsr && gsrItems.length > 1 && (
              <button
                type="button"
                onClick={() => setGsrQty(Object.fromEntries(gsrItems.map((i) => [i.stockItemId, String(i.out)])))}
                className="text-xs font-medium text-muted-foreground underline-offset-4 transition hover:text-foreground hover:underline"
              >
                Return everything still out
              </button>
            )}
          </div>

          {gsr ? (
            <ul className="divide-y rounded-md border">
              {gsrItems.map((it) => {
                const n = whole(gsrQty[it.stockItemId] ?? "");
                const over = n !== null && n > it.out;
                return (
                  <li key={it.stockItemId} className="flex items-center gap-3 py-2 pl-3 pr-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{it.name}</div>
                      <div className={cn("text-[11px]", over ? "text-destructive" : "text-muted-foreground")}>
                        {it.out} still out
                      </div>
                    </div>
                    <Input
                      value={gsrQty[it.stockItemId] ?? ""}
                      onChange={(e) => setGsrQty((prev) => ({ ...prev, [it.stockItemId]: e.target.value }))}
                      inputMode="numeric"
                      placeholder="0"
                      aria-label={`How many ${it.name} came back`}
                      aria-invalid={over}
                      className="h-8 w-20 text-right font-mono tabular-nums"
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="grid grid-cols-[minmax(0,1fr)] gap-2">
              {lines.map((l) => {
                const taken = new Set(lines.filter((x) => x.key !== l.key).map((x) => x.stockItemId));
                const options = (stock ?? [])
                  .filter((s) => !taken.has(s.id))
                  .map((s) => ({ value: s.id, label: s.name, hint: `${s.quantity} on hand` }));
                return (
                  <div key={l.key} className="flex items-center gap-2">
                    {item ? (
                      <div className="flex h-9 min-w-0 flex-1 items-center rounded-md border bg-muted/40 px-3 text-sm">
                        <span className="truncate">{item.name}</span>
                        <span className="ml-auto shrink-0 pl-2 text-[11px] text-muted-foreground">
                          {onHand.get(item.id) ?? 0} on hand
                        </span>
                      </div>
                    ) : (
                      <SearchableSelect
                        modal
                        value={l.stockItemId}
                        onValueChange={(v) => setLine(l.key, { stockItemId: v })}
                        options={options}
                        placeholder="Pick an item"
                        searchPlaceholder="Search stock items…"
                        emptyMessage="No stock items"
                        className="h-9 min-w-0 flex-1"
                      />
                    )}
                    <Input
                      value={l.qty}
                      onChange={(e) => setLine(l.key, { qty: e.target.value })}
                      inputMode="numeric"
                      placeholder="Qty"
                      aria-label="Quantity returned"
                      className="h-9 w-20 shrink-0 text-right font-mono tabular-nums"
                      autoFocus={!!item}
                      onFocus={item ? (e) => e.currentTarget.select() : undefined}
                    />
                    {!item && (
                      <button
                        type="button"
                        onClick={() => setLines((prev) => (prev.length > 1 ? prev.filter((x) => x.key !== l.key) : prev))}
                        disabled={lines.length === 1}
                        aria-label="Remove this line"
                        className="inline-flex size-8 shrink-0 items-center justify-center rounded text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:invisible"
                      >
                        <X className="size-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
              {!item && lines.length < RETURN_LINES_MAX && (
                <button
                  type="button"
                  onClick={() => {
                    setLines((prev) => [...prev, { key: nextKey, stockItemId: null, qty: "" }]);
                    setNextKey((k) => k + 1);
                  }}
                  className="inline-flex h-8 w-fit items-center gap-1.5 rounded-md px-2 text-sm font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground"
                >
                  <Plus className="size-4" />
                  Add another item
                </button>
              )}
            </div>
          )}
        </div>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[minmax(0,1fr)_9.5rem]">
          <label className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            <span className={LABEL}>Returned by</span>
            <SearchableSelect
              modal
              value={returnedBy}
              onValueChange={(v) => {
                setReturnedById(v);
                setByPicked(true);
              }}
              options={staffOptions}
              placeholder="Who handed them back"
              searchPlaceholder="Search staff…"
              emptyMessage="No staff available"
              className="h-9"
              contentClassName="w-[min(22rem,90vw)]"
            />
          </label>
          <label className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
            <span className={LABEL}>Date</span>
            <Input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} className="h-9" required />
          </label>
        </div>

        <label className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
          <span className={LABEL}>
            Note <span className="ml-1 normal-case tracking-normal">(optional)</span>
          </span>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Not needed after the event"
            maxLength={500}
            className="h-9"
          />
        </label>
      </div>

      {/* The message wraps on its own; the buttons stay together on the right. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t bg-muted/30 px-6 py-4">
        <span
          className={cn("min-w-0 flex-1 basis-60 text-xs tabular-nums", error ? "text-destructive" : "text-muted-foreground")}
          aria-live="polite"
        >
          {error ?? (units > 0 ? `Adds ${plural(units, "unit")} across ${plural(picked.length, "item")}` : "")}
        </span>
        <div className="ml-auto flex shrink-0 items-center gap-4">
          <button type="button" onClick={onDone} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
            Cancel
          </button>
          <button
            type="submit"
            disabled={returnMutation.isPending}
            className="inline-flex h-9 items-center rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {returnMutation.isPending ? "Returning…" : "Return to stock"}
          </button>
        </div>
      </div>
    </form>
  );
}
