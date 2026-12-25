"use client";

import React, { use } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertCircle, ChevronLeft, Pencil, SlidersHorizontal, Trash2, Undo2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { StockItemDialog } from "@/components/stock/StockItemDialog";
import { AdjustStockDialog } from "@/components/stock/AdjustStockDialog";
import { ReturnStockDialog } from "@/components/stock/ReturnStockDialog";
import { StockLevelMeter, StockStatusPill } from "@/components/stock/StockBits";
import { useHasPermission } from "@/hooks/use-permissions";
import { useToast } from "@/hooks/use-toast";
import { PERMISSIONS } from "@/lib/permissions";
import { MOVEMENT_LABEL } from "@/lib/stock";
import { useTRPC } from "@/lib/trpc";
import { formatNumberWithCommas } from "@/utils/helpers";

const qty = (n: number) => formatNumberWithCommas(n, false) ?? "0";

function runningBalance<T extends { quantity: number }>(movements: T[]): (T & { balance: number })[] {
  const out: (T & { balance: number })[] = [];
  for (const m of movements) out.push({ ...m, balance: (out.at(-1)?.balance ?? 0) + m.quantity });
  return out;
}
const BUTTON = "inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted";

const StockItemPage = ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = use(params);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const hasAccess = useHasPermission(PERMISSIONS.STOCK_READ);
  const canUpdate = useHasPermission(PERMISSIONS.STOCK_UPDATE);
  const canReturn = useHasPermission(PERMISSIONS.STOCK_RETURN);
  const canDelete = useHasPermission(PERMISSIONS.STOCK_DELETE);

  const { data: item, isLoading, error } = useQuery({ ...trpc.stock.get.queryOptions({ id }), enabled: hasAccess });

  const deleteMutation = useMutation(
    trpc.stock.delete.mutationOptions({
      onSuccess: () => {
        toast({ title: "Stock item deleted" });
        queryClient.invalidateQueries({ queryKey: trpc.stock.list.queryKey() });
        router.push("/stock-register");
      },
      onError: (err) => toast({ title: "Could not delete", description: err.message }),
    }),
  );

  if (!hasAccess) return <NoAccessCard />;

  // Running balance oldest first, shown newest first.
  const ledger = runningBalance(item?.movements ?? []).reverse();
  const unused = item ? item.movements.length === 0 && item._count.gsrItems === 0 : false;

  return (
    <div className="font-poppins h-full">
      <header className="border-b pb-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/stock-register" className="transition hover:text-foreground">
              Stock Register
            </Link>
            <span>/</span>
            <span className="truncate normal-case tracking-normal text-foreground">{item?.name ?? "…"}</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={router.back} className={BUTTON}>
              <ChevronLeft className="size-4" />
              Back
            </button>
            {item && canReturn && (
              <ReturnStockDialog
                item={item}
                trigger={
                  <button type="button" className={BUTTON}>
                    <Undo2 className="size-4" />
                    Return
                  </button>
                }
              />
            )}
            {item && canUpdate && (
              <AdjustStockDialog
                item={item}
                trigger={
                  <button type="button" className={BUTTON}>
                    <SlidersHorizontal className="size-4" />
                    Adjust
                  </button>
                }
              />
            )}
            {item && canUpdate && (
              <StockItemDialog
                item={item}
                trigger={
                  <button type="button" className={BUTTON}>
                    <Pencil className="size-4" />
                    Edit
                  </button>
                }
              />
            )}
            {item && canDelete && unused && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <button type="button" aria-label="Delete stock item" className={`${BUTTON} px-2.5 text-muted-foreground hover:text-red-600`}>
                    <Trash2 className="size-4" />
                  </button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-card">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Delete {item.name}?</AlertDialogTitle>
                    <AlertDialogDescription>It has no movements yet, so it can be removed. This can&apos;t be undone.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter className="gap-2">
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={() => deleteMutation.mutate({ id: item.id })} className="bg-red-700 hover:bg-red-800">
                      Delete
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>

        {item && (
          <div className="mt-4 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Stock item</div>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">{item.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                <StockStatusPill quantity={item.quantity} reorderLevel={item.reorderLevel} />
                <span>Reorder level {item.reorderLevel ?? "not set"}</span>
              </div>
            </div>
            <div className="md:w-64 md:text-right">
              <div className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">On hand</div>
              <div className="mt-1 font-mono text-4xl font-semibold tabular-nums">{qty(item.quantity)}</div>
              <StockLevelMeter quantity={item.quantity} reorderLevel={item.reorderLevel} className="mt-3" />
            </div>
          </div>
        )}
      </header>

      <div className="mx-auto mt-6 max-w-5xl pb-16 sm:mt-8">
        {isLoading ? (
          <Skeleton className="h-[320px] w-full rounded-md" />
        ) : !item ? (
          <div className="rounded-md border bg-card p-12 text-center">
            <AlertCircle className="mx-auto size-10 text-muted-foreground/60" />
            <h2 className="mt-4 text-base font-semibold">Could not load this stock item</h2>
            <p className="mt-1 text-sm text-muted-foreground">{error?.message || "It may have been deleted."}</p>
            <Link href="/stock-register" className={`${BUTTON} mt-5`}>
              <ChevronLeft className="size-4" />
              Back to the register
            </Link>
          </div>
        ) : (
          <section className="rounded-md border bg-card">
            <header className="flex items-center gap-2 border-b px-4 py-3 sm:px-5">
              <h2 className="text-sm font-semibold">Movements</h2>
              <span className="ml-auto text-[11px] text-muted-foreground">Newest first</span>
            </header>
            {ledger.length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-muted-foreground sm:px-5">
                No movements yet. A stock count, receipt, issue, return or adjustment will show here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-sm">
                  <thead>
                    <tr className="border-b text-left text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      <th className="h-9 px-4 font-medium sm:px-5">Date</th>
                      <th className="h-9 px-3 font-medium">Movement</th>
                      <th className="h-9 px-3 font-medium">Reference</th>
                      <th className="h-9 px-3 text-right font-medium">In</th>
                      <th className="h-9 px-3 text-right font-medium">Out</th>
                      <th className="h-9 px-4 text-right font-medium sm:px-5">Balance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {ledger.map((m) => (
                      <tr key={m.id} className="align-top">
                        <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-muted-foreground sm:px-5">
                          {format(new Date(m.date), "d MMM yyyy")}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-medium">{MOVEMENT_LABEL[m.kind]}</div>
                          {m.returnedBy && <div className="text-[11px] text-muted-foreground">from {m.returnedBy.name}</div>}
                          {m.createdBy && (
                            <div className="text-[11px] text-muted-foreground">
                              {m.returnedBy ? "recorded by" : "by"} {m.createdBy.name}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5">
                          {m.gsrForm ? (
                            <Link href={`/gsr/${encodeURIComponent(m.gsrForm.gsrFormNum)}`} className="underline-offset-4 hover:underline">
                              GSR {m.gsrForm.gsrFormNum}
                            </Link>
                          ) : m.procurement ? (
                            <Link href={`/procurement/${m.procurement.id}`} className="underline-offset-4 hover:underline">
                              {m.reference ?? m.procurement.title}
                            </Link>
                          ) : (
                            <span>{m.reference ?? "—"}</span>
                          )}
                          {m.note && <div className="text-[11px] text-muted-foreground">{m.note}</div>}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          {m.quantity > 0 ? qty(m.quantity) : ""}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                          {m.quantity < 0 ? qty(-m.quantity) : ""}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-medium tabular-nums sm:px-5">{qty(m.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};

export default StockItemPage;
