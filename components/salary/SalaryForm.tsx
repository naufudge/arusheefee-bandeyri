"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { AlertTriangle, CalendarIcon, Copy, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { glAccountOptions, useGlAccounts } from "@/hooks/use-gl-accounts";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { formatNumberWithCommas } from "@/utils/helpers";
import { toNumber } from "@/schemas/PriceEvalSchema";
import {
  EMPTY_SALARY_LINE,
  SalaryFormSchema,
  type SalaryFormValues,
} from "@/schemas/SalarySchema";
import {
  parseSalaryPeriod,
  salaryMonthLabel,
  salaryMonthStarted,
  salaryPeriodKey,
  salaryPeriodLabel,
} from "@/lib/salary";

/** The picked day as UTC midnight, so the server stores that exact day. */
const toUtcDay = (d: Date) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));

/** The month a picked (local) date records. */
const monthOf = (d: Date) => ({ year: d.getFullYear(), month: d.getMonth() + 1 });

const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";

export type SalaryFormDefaults = Omit<SalaryFormValues, "date"> & { date?: Date };

/**
 * Where a new month's lines came from: the codes in Salary settings (or
 * last month's codes), and the month any amounts were copied from.
 */
export type SalaryPrefill = { fromSettings: boolean; amountsFrom: string | null };

export function SalaryForm({
  defaults,
  period,
  loadedAt,
  openOn,
  prefill,
}: {
  defaults: SalaryFormDefaults;
  /** Set when editing: the entry's month, which the date must stay in. */
  period?: string;
  /** Editing: the entry's updatedAt when loaded, so a stale save is refused. */
  loadedAt?: string;
  /** Creating: the month the date picker opens on. */
  openOn?: string;
  /** Creating: where the starting lines came from. */
  prefill?: SalaryPrefill | null;
}) {
  const isEdit = period !== undefined;
  // Frozen at mount: the fields keep the user's edits through refetches, so
  // the version they started from is what goes with the save.
  const [version] = useState(loadedAt);
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const form = useForm<SalaryFormValues>({
    resolver: zodResolver(SalaryFormSchema),
    defaultValues: defaults as SalaryFormValues,
  });
  const { control } = form;
  const { fields, append, remove, replace } = useFieldArray({ control, name: "lines" });
  const date = useWatch({ control, name: "date" });
  const lines = useWatch({ control, name: "lines" });

  const [showPrefill, setShowPrefill] = useState(Boolean(prefill));

  // Every account in the chart, like PV GL lines.
  const { data: glAccounts, isLoading: glLoading } = useGlAccounts();
  const allOptions = useMemo(() => glAccountOptions(glAccounts ?? []), [glAccounts]);

  // The month being recorded, and whether it's free (create only).
  const chosen = date ? monthOf(date) : null;
  const chosenKey = chosen ? salaryPeriodKey(chosen) : null;
  const { data: yearEntries } = useQuery({
    ...trpc.salary.list.queryOptions({ year: chosen?.year ?? new Date().getFullYear() }),
    enabled: !isEdit && chosen !== null,
  });
  const taken = !isEdit && chosenKey !== null && (yearEntries ?? []).some((e) => e.period === chosenKey);
  const notStarted = !isEdit && chosen !== null && !salaryMonthStarted(chosen);

  // Edit: only days in the entry's month can be picked.
  const fixedMonth = period ? parseSalaryPeriod(period) : null;
  const monthBounds = fixedMonth
    ? {
        fromDate: new Date(fixedMonth.year, fixedMonth.month - 1, 1),
        toDate: new Date(fixedMonth.year, fixedMonth.month, 0),
      }
    : {};
  // The picker opens on the chosen date, else the entry's or requested month.
  const startMonth = fixedMonth ?? (openOn ? parseSalaryPeriod(openOn) : null);
  const pickerMonth = date ?? (startMonth ? new Date(startMonth.year, startMonth.month - 1, 1) : undefined);

  const totalCents = (lines ?? []).reduce((sum, l) => {
    const n = toNumber(l?.amount);
    return sum + (n !== null && n > 0 ? Math.round(n * 100) : 0);
  }, 0);
  const pickedCount = (lines ?? []).filter((l) => l?.code).length;

  const onSaved = (result: { period: string }) => {
    queryClient.invalidateQueries({ queryKey: trpc.salary.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.analytics.pathKey() });
    toast({ title: isEdit ? "Changes saved" : `${salaryPeriodLabel(result.period)} salary recorded` });
    router.push(`/salary/${result.period}`);
  };
  const onError = (err: { message: string }) =>
    toast({ title: "Could not save", description: err.message });
  const createMutation = useMutation(trpc.salary.create.mutationOptions({ onSuccess: onSaved, onError }));
  const updateMutation = useMutation(trpc.salary.update.mutationOptions({ onSuccess: onSaved, onError }));
  const saving = createMutation.isPending || updateMutation.isPending;

  const onSubmit = (values: SalaryFormValues) => {
    const input = {
      date: toUtcDay(values.date),
      ltNumber: values.ltNumber.trim(),
      lines: values.lines.map((l) => ({ code: l.code, amount: toNumber(l.amount) ?? 0 })),
    };
    if (period && version) updateMutation.mutate({ ...input, period, loadedAt: version });
    else createMutation.mutate(input);
  };

  // Focus a row's GL picker once React has drawn it.
  const focusLine = (index: number) =>
    requestAnimationFrame(() => form.setFocus(`lines.${index}.code`));

  const addLine = () => {
    append({ ...EMPTY_SALARY_LINE });
    focusLine(fields.length);
  };

  const linesError = form.formState.errors.lines?.root?.message ?? form.formState.errors.lines?.message;

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6" noValidate>
        {/* Payment */}
        <section className="rounded-md border bg-card p-4 sm:p-6">
          <h2 className="text-sm font-semibold">Payment</h2>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <FormField
              control={control}
              name="date"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <Popover>
                    <PopoverTrigger asChild>
                      <FormControl>
                        <Button
                          variant="outline"
                          className={cn(
                            "w-full justify-between pl-3 text-left font-normal",
                            !field.value && "text-muted-foreground",
                          )}
                        >
                          <span className="truncate">
                            {field.value ? format(field.value, "d MMMM yyyy") : "Pick the payment date"}
                          </span>
                          <CalendarIcon className="ml-2 size-4 opacity-50" />
                        </Button>
                      </FormControl>
                    </PopoverTrigger>
                    <PopoverContent className="w-auto p-0" align="start">
                      <Calendar
                        mode="single"
                        selected={field.value ?? undefined}
                        onSelect={field.onChange}
                        defaultMonth={pickerMonth}
                        {...monthBounds}
                        initialFocus
                      />
                    </PopoverContent>
                  </Popover>
                  <FormDescription className="text-xs">
                    {chosen ? (
                      <>
                        Records the{" "}
                        <span className="font-medium text-foreground">{salaryMonthLabel(chosen)}</span>{" "}
                        salary
                        {isEdit && ". The date can move within this month."}
                      </>
                    ) : (
                      "The month comes from this date. One entry per month."
                    )}
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />

            <FormField
              control={control}
              name="ltNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>LT number</FormLabel>
                  <FormControl>
                    <Input {...field} autoComplete="off" placeholder="e.g. 1506/LT/2026/0123" />
                  </FormControl>
                  <FormDescription className="text-xs">
                    The local transfer number for this month&apos;s salary.
                  </FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>

          {taken && chosen && (
            <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              <span>
                {salaryMonthLabel(chosen)} is already recorded.{" "}
                <Link href={`/salary/${chosenKey}`} className="font-medium underline underline-offset-4">
                  Open it to make changes
                </Link>
                , or pick a date in another month.
              </span>
            </p>
          )}
          {notStarted && chosen && (
            <p role="alert" className="mt-4 flex items-start gap-2 text-sm text-amber-800 dark:text-amber-300">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" />
              {salaryMonthLabel(chosen)} hasn&apos;t started yet, so its salary can&apos;t be recorded.
            </p>
          )}
        </section>

        {/* GL codes */}
        <section className="rounded-md border bg-card p-4 sm:p-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold">Amount by GL code</h2>
            <span className="text-xs text-muted-foreground">Each GL code once</span>
          </div>

          {showPrefill && prefill && (
            <div className="mt-4 flex flex-col gap-3 rounded-md border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900 sm:flex-row sm:items-center dark:border-sky-900/60 dark:bg-sky-950/40 dark:text-sky-200">
              <Copy className="hidden size-4 shrink-0 sm:block" />
              <p className="flex-1">
                {prefill.fromSettings ? "Started with the GL codes in Salary settings" : "Copied the GL codes"}
                {prefill.amountsFrom ? (
                  <>
                    {prefill.fromSettings ? ", with the amounts from " : " and amounts from "}
                    <span className="font-medium">{salaryPeriodLabel(prefill.amountsFrom)}</span>. Check
                    this month&apos;s amounts before saving.
                  </>
                ) : (
                  ". Enter this month's amounts."
                )}
              </p>
              {prefill.amountsFrom && (
                <button
                  type="button"
                  onClick={() => {
                    // Keep the codes; this month's amounts are typed fresh.
                    replace((lines ?? []).map((l) => ({ code: l?.code ?? 0, amount: "" })));
                    setShowPrefill(false);
                    requestAnimationFrame(() => form.setFocus("lines.0.amount"));
                  }}
                  className="self-start rounded-md border border-current/20 px-2.5 py-1 text-xs font-medium transition hover:bg-white/60 sm:self-auto dark:hover:bg-white/10"
                >
                  Clear amounts
                </button>
              )}
            </div>
          )}

          <div className="mt-4 hidden grid-cols-[minmax(0,1fr)_12rem_2.5rem] gap-3 px-0.5 text-[10px] font-medium uppercase tracking-wider text-muted-foreground sm:grid">
            <span>GL code</span>
            <span className="text-right">Amount (MVR)</span>
            <span />
          </div>

          <ol className="mt-2 space-y-3 sm:space-y-2">
            {fields.map((field, index) => {
              // Codes picked on other rows aren't offered again.
              const usedElsewhere = new Set(
                (lines ?? []).filter((_, i) => i !== index).map((l) => String(l?.code)),
              );
              const options = allOptions.filter((o) => !usedElsewhere.has(o.value));
              const rowCode = lines?.[index]?.code;
              return (
                <li
                  key={field.id}
                  className="grid grid-cols-[minmax(0,1fr)_2.5rem] gap-x-3 gap-y-2 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_12rem_2.5rem] sm:items-start sm:border-0 sm:p-0"
                >
                  <FormField
                    control={control}
                    name={`lines.${index}.code`}
                    render={({ field: codeField }) => (
                      // No stack spacing: the hidden label would push the
                      // field below the row's remove button.
                      <FormItem className="col-span-2 space-y-0 sm:col-span-1">
                        <FormLabel className="sr-only">GL code {index + 1}</FormLabel>
                        <FormControl>
                          <SearchableSelect
                            ref={codeField.ref}
                            // 0 is the "no code yet" default.
                            value={codeField.value ? String(codeField.value) : ""}
                            onValueChange={(v) => codeField.onChange(Number(v))}
                            options={options}
                            disabled={glLoading}
                            placeholder={glLoading ? "Loading GL accounts…" : "Pick a GL code"}
                            searchPlaceholder="Search code or name…"
                            emptyMessage="No GL accounts yet. Add them in Settings → GL Accounts."
                            contentClassName="w-[min(32rem,90vw)]"
                          />
                        </FormControl>
                        <FormMessage className="mt-1.5" />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={control}
                    name={`lines.${index}.amount`}
                    render={({ field: amountField }) => (
                      <FormItem className="space-y-0">
                        <FormLabel className="sr-only">Amount for GL code {index + 1}</FormLabel>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">
                            MVR
                          </span>
                          <FormControl>
                            <Input
                              {...amountField}
                              inputMode="decimal"
                              autoComplete="off"
                              placeholder="Enter amount"
                              className="pl-12 text-right font-mono tabular-nums"
                            />
                          </FormControl>
                        </div>
                        <FormMessage className="mt-1.5" />
                      </FormItem>
                    )}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={fields.length === 1}
                    onClick={() => remove(index)}
                    aria-label={rowCode ? `Remove GL ${rowCode}` : `Remove row ${index + 1}`}
                    title={fields.length === 1 ? "At least one GL code is needed" : "Remove this GL code"}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="size-4" />
                  </Button>
                </li>
              );
            })}
          </ol>

          {linesError && <p className="mt-2 text-sm font-medium text-destructive">{linesError}</p>}

          <Button type="button" variant="outline" size="sm" onClick={addLine} className="mt-4 gap-1.5">
            <Plus className="size-4" />
            Add GL code
          </Button>
        </section>

        {/* Total and save, kept in view while typing */}
        <div className="sticky bottom-0 z-10 -mx-1 rounded-md border bg-background/95 px-4 py-3 shadow-[0_-4px_12px_-8px_rgba(0,0,0,0.15)] backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div aria-live="polite">
              <div className="text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Total</div>
              <div className="font-mono text-xl font-semibold tabular-nums">
                <span className="mr-1.5 text-sm font-medium text-muted-foreground">MVR</span>
                {money(totalCents / 100)}
              </div>
              <div className="text-xs text-muted-foreground">
                {pickedCount} {pickedCount === 1 ? "GL code" : "GL codes"}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" onClick={() => router.back()} disabled={saving}>
                Cancel
              </Button>
              <Button type="submit" disabled={saving || taken || notStarted}>
                {saving ? "Saving…" : isEdit ? "Save changes" : "Record salary"}
              </Button>
            </div>
          </div>
        </div>
      </form>
    </Form>
  );
}
