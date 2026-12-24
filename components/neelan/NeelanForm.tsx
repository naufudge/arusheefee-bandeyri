"use client";

import React, { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ImageOff, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { formatNumberWithCommas } from "@/utils/helpers";
import { NeelanFormSchema, type NeelanFormValues, type NeelanItemFormValues } from "@/schemas/NeelanSchema";
import { NEELAN_ROLES, assetSnapshot } from "@/lib/neelan";
import { AssetPickerDialog, type AssetOption } from "./AssetPickerDialog";
import type { NeelanDetail } from "./types";

const SECTION_LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";
const DHIVEHI_INPUT = "font-faruma text-[15px]";

// Reasons NL01 forms usually give, offered as suggestions.
const COMMON_REASONS = [
  "ބާވެ ހަލާކުވެފައި",
  "ހަލާކުވެފައި",
  "ދުވަސްވެ، ޓެކްނޮލޮޖީ ތަފާތު ވުމުން ބޭނުން ނުކުރެވޭ",
  "މަރާމާތުކޮށްގެން ބޭނުން ނުކުރެވޭ",
];

export interface NeelanFeDefaults {
  nameEn: string;
  nameDv: string;
  designationEn: string;
  designationDv: string;
}

const text = (s: string | null | undefined) => s ?? "";

function itemFromOption(a: AssetOption): NeelanItemFormValues {
  const snap = assetSnapshot(a, new Date());
  return {
    assetId: a.id,
    assetNum: a.assetNum,
    assetName: a.assetName,
    value: snap.value,
    usageDv: snap.usageDv,
    sapNo: snap.sapNo,
    assetCode: snap.assetCode,
    photoCount: a.photoCount,
    nameDv: "",
    reason: "",
  };
}

function buildDefaults(form: NeelanDetail | undefined, fe: NeelanFeDefaults | undefined): NeelanFormValues {
  if (form) {
    return {
      num: form.num,
      kind: form.kind,
      lotNumber: text(form.lotNumber),
      feNameEn: text(form.feNameEn),
      feNameDv: text(form.feNameDv),
      feDesignationEn: text(form.feDesignationEn),
      feDesignationDv: text(form.feDesignationDv),
      preparedById: form.preparedById,
      checkedById: form.checkedById ?? "",
      sentById: form.sentById ?? "",
      items: form.items.map((it) => ({
        assetId: it.assetId,
        assetNum: it.asset.assetNum,
        assetName: it.asset.assetName,
        value: it.value,
        usageDv: it.usageDv,
        sapNo: it.sapNo,
        assetCode: it.assetCode,
        photoCount: it.photos.length,
        nameDv: it.nameDv,
        reason: it.reason,
      })),
    };
  }
  return {
    num: "",
    kind: "NEELAN",
    lotNumber: "",
    feNameEn: fe?.nameEn ?? "",
    feNameDv: fe?.nameDv ?? "",
    feDesignationEn: fe?.designationEn ?? "",
    feDesignationDv: fe?.designationDv ?? "",
    preparedById: "",
    checkedById: "",
    sentById: "",
    items: [],
  };
}

export function NeelanForm({ form: existing, feDefaults }: { form?: NeelanDetail; feDefaults?: NeelanFeDefaults }) {
  const isEdit = Boolean(existing);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  // Built once: the form keeps the user's edits if the queries refetch. The
  // version it was opened at goes with the save, so a stale save is refused.
  const [defaults] = useState(() => buildDefaults(existing, feDefaults));
  const [loadedAt] = useState(() => existing?.updatedAt);
  const form = useForm<NeelanFormValues>({ resolver: zodResolver(NeelanFormSchema), defaultValues: defaults });
  const { control, setValue, getValues } = form;
  const { fields, append, remove } = useFieldArray({ control, name: "items", keyName: "key" });

  const { data: staff } = useQuery(trpc.staff.list.queryOptions());
  const currentStaff = useCurrentStaff(staff);
  const staffOptions = useMemo(
    () => (staff ?? []).filter((s) => s.designation?.trim()).map((s) => ({ value: s.id, label: s.name })),
    [staff],
  );

  // New form: suggest the next number and pre-select the preparer.
  const { data: nextNum } = useQuery({
    ...trpc.neelan.nextNumber.queryOptions({ year: new Date().getFullYear() }),
    enabled: !isEdit,
  });
  useEffect(() => {
    if (!isEdit && nextNum && !getValues("num")) setValue("num", nextNum);
  }, [isEdit, nextNum, getValues, setValue]);
  useEffect(() => {
    if (!isEdit && currentStaff && !getValues("preparedById")) setValue("preparedById", currentStaff.id);
  }, [isEdit, currentStaff, getValues, setValue]);

  const items = useWatch({ control, name: "items" });
  const kind = useWatch({ control, name: "kind" });
  const signerIds = useWatch({ control, name: ["preparedById", "checkedById", "sentById"] });

  const [pickerOpen, setPickerOpen] = useState(false);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [bulkReason, setBulkReason] = useState("");
  const addedIds = useMemo(() => new Set(items.map((it) => it.assetId)), [items]);

  const applyReason = () => {
    const reason = bulkReason.trim();
    if (!reason) return;
    items.forEach((it, i) => {
      if (ticked.has(it.assetId)) setValue(`items.${i}.reason`, reason, { shouldDirty: true });
    });
    setBulkReason("");
    setTicked(new Set());
  };

  // ----- Save -----
  const onSaved = (result: { num: string }) => {
    queryClient.invalidateQueries({ queryKey: trpc.neelan.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.asset.pathKey() });
    toast({ title: isEdit ? "Changes saved" : "Neelan form created" });
    router.push(`/neelan/${encodeURIComponent(result.num)}`);
  };
  const onError = (err: { message: string }) => toast({ title: "Could not save", description: err.message });
  const createMutation = useMutation(trpc.neelan.create.mutationOptions({ onSuccess: onSaved, onError }));
  const updateMutation = useMutation(trpc.neelan.update.mutationOptions({ onSuccess: onSaved, onError }));
  const saving = createMutation.isPending || updateMutation.isPending;

  const onSubmit = (values: NeelanFormValues) => {
    const optional = (s: string) => s.trim() || null;
    const payload = {
      kind: values.kind,
      lotNumber: optional(values.lotNumber),
      feNameEn: optional(values.feNameEn),
      feNameDv: optional(values.feNameDv),
      feDesignationEn: optional(values.feDesignationEn),
      feDesignationDv: optional(values.feDesignationDv),
      preparedById: values.preparedById,
      checkedById: values.checkedById || null,
      sentById: values.sentById || null,
      items: values.items.map((it) => ({ assetId: it.assetId, nameDv: it.nameDv.trim(), reason: it.reason.trim() })),
    };
    if (existing && loadedAt) updateMutation.mutate({ num: existing.num, loadedAt, ...payload });
    else createMutation.mutate({ num: values.num.trim(), ...payload });
  };

  const noPhoto = items.filter((it) => it.photoCount === 0).length;

  return (
    <Form {...form}>
      <form onSubmit={(e) => form.handleSubmit(onSubmit)(e)} className="space-y-8">
        <datalist id="neelan-reasons">
          {COMMON_REASONS.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>

        {/* ---------- Details ---------- */}
        <section className="rounded-md border bg-card p-5 sm:p-6">
          <div className={cn(SECTION_LABEL, "mb-5")}>Details</div>
          <div className="grid grid-cols-1 gap-5 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
            <FormItem>
              <FormLabel>Sending for</FormLabel>
              <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Neelan or disposal">
                {(
                  [
                    ["NEELAN", "Neelan", "ނީލަން ކިޔުމަށް"],
                    ["DISPOSAL", "Disposal", "ނައްތާލުމަށް"],
                  ] as const
                ).map(([value, en, dv]) => (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={kind === value}
                    onClick={() => setValue("kind", value, { shouldDirty: true })}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-md border px-3 py-2 text-left transition",
                      kind === value ? "border-foreground bg-muted" : "hover:bg-muted/60",
                    )}
                  >
                    <span className="text-sm font-medium">{en}</span>
                    <span dir="rtl" className="font-faruma text-[13px] text-muted-foreground">
                      {dv}
                    </span>
                  </button>
                ))}
              </div>
            </FormItem>
            <FormField
              control={control}
              name="num"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Form number</FormLabel>
                  <FormControl>
                    <Input {...field} disabled={isEdit} className="font-mono" placeholder="NL-2026-1" />
                  </FormControl>
                  {!isEdit && <FormDescription className="text-xs">Suggested; editable.</FormDescription>}
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="lotNumber"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>Lot number</FormLabel>
                  <FormControl>
                    <Input {...field} className="font-mono" placeholder="Optional" />
                  </FormControl>
                  <FormDescription className="text-xs">Can also be set after the form is sent.</FormDescription>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        </section>

        {/* ---------- Assets ---------- */}
        <section className="rounded-md border bg-card">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4 sm:px-6">
            <div>
              <div className={SECTION_LABEL}>Assets</div>
              <p className="mt-1 text-xs text-muted-foreground">
                Enter each asset&apos;s name and the reason in Dhivehi, as NL01 prints them. Value, years in use,
                SAP number and asset code come from the asset register.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
            >
              <Plus className="size-4" />
              Add assets
            </button>
          </header>

          {fields.length === 0 ? (
            <div className="px-6 py-10 text-center">
              <p className="text-sm text-muted-foreground">No assets yet. Add them from the asset register.</p>
              {form.formState.errors.items?.message && (
                <p className="mt-2 text-sm text-red-600">{form.formState.errors.items.message}</p>
              )}
            </div>
          ) : (
            <>
              {/* Same reason for several assets at once */}
              <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-5 py-3 sm:px-6">
                <input
                  type="checkbox"
                  aria-label={ticked.size === items.length ? "Untick all assets" : "Tick all assets"}
                  checked={ticked.size > 0 && ticked.size === items.length}
                  onChange={() =>
                    setTicked(ticked.size === items.length ? new Set() : new Set(items.map((it) => it.assetId)))
                  }
                  className="size-4 accent-foreground"
                />
                <span className="text-xs text-muted-foreground">
                  {ticked.size ? `${ticked.size} ticked` : "Tick assets to give them the same reason"}
                </span>
                {ticked.size > 0 && (
                  <div className="flex w-full items-center gap-2 sm:ml-auto sm:w-auto">
                    <Input
                      value={bulkReason}
                      onChange={(e) => setBulkReason(e.target.value)}
                      list="neelan-reasons"
                      dir="rtl"
                      lang="dv"
                      placeholder="ސަބަބު"
                      className={cn(DHIVEHI_INPUT, "h-9 sm:w-80")}
                    />
                    <button
                      type="button"
                      onClick={applyReason}
                      disabled={!bulkReason.trim()}
                      className="inline-flex h-9 shrink-0 items-center rounded-md bg-foreground px-3 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:opacity-50"
                    >
                      Set reason
                    </button>
                  </div>
                )}
              </div>

              <ol className="divide-y">
                {fields.map((f, i) => {
                  const it = items[i] ?? f;
                  return (
                    <li key={f.key} className="px-5 py-4 sm:px-6">
                      <div className="flex items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Tick ${it.assetNum}`}
                          checked={ticked.has(it.assetId)}
                          onChange={() =>
                            setTicked((prev) => {
                              const next = new Set(prev);
                              if (next.has(it.assetId)) next.delete(it.assetId);
                              else next.add(it.assetId);
                              return next;
                            })
                          }
                          className="mt-1 size-4 accent-foreground"
                        />
                        <span className="mt-0.5 w-6 shrink-0 font-mono text-xs text-muted-foreground">{i + 1}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <div className="min-w-0">
                              <span className="font-mono text-sm font-medium">{it.assetNum}</span>
                              <span className="ml-2 text-sm text-muted-foreground">{it.assetName}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                remove(i);
                                setTicked((prev) => {
                                  const next = new Set(prev);
                                  next.delete(it.assetId);
                                  return next;
                                });
                              }}
                              aria-label={`Remove ${it.assetNum}`}
                              className="inline-flex items-center gap-1 text-xs text-muted-foreground transition hover:text-red-600"
                            >
                              <Trash2 className="size-3.5" />
                              Remove
                            </button>
                          </div>
                          <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                            <div>
                              <dt className="inline">Value </dt>
                              <dd className="inline font-mono text-foreground">
                                {it.value != null ? `MVR ${formatNumberWithCommas(it.value)}` : "unknown"}
                              </dd>
                            </div>
                            <div dir="rtl" className="font-faruma text-[12px] text-foreground">{it.usageDv}</div>
                            <div>
                              <dt className="inline">SAP </dt>
                              <dd dir="auto" className="inline font-faruma text-foreground">{it.sapNo}</dd>
                            </div>
                            <div>
                              <dt className="inline">Code </dt>
                              <dd dir="auto" className="inline font-faruma text-foreground">{it.assetCode}</dd>
                            </div>
                            {it.photoCount === 0 && (
                              <div className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                                <ImageOff className="size-3" />
                                No photo yet
                              </div>
                            )}
                          </dl>
                          <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                            <FormField
                              control={control}
                              name={`items.${i}.nameDv`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="flex items-baseline justify-between gap-2 text-xs">
                                    <span>Item (Dhivehi)</span>
                                    <span dir="rtl" className="font-faruma text-[12px] font-normal text-muted-foreground">
                                      ތަކެތީގެ ބާވަތް
                                    </span>
                                  </FormLabel>
                                  <FormControl>
                                    <Input {...field} dir="rtl" lang="dv" className={DHIVEHI_INPUT} placeholder="ލެޕްޓޮޕް" />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                            <FormField
                              control={control}
                              name={`items.${i}.reason`}
                              render={({ field }) => (
                                <FormItem>
                                  <FormLabel className="flex items-baseline justify-between gap-2 text-xs">
                                    <span>Reason</span>
                                    <span dir="rtl" className="font-faruma text-[12px] font-normal text-muted-foreground">
                                      ހުށަހަޅާ ސަބަބު
                                    </span>
                                  </FormLabel>
                                  <FormControl>
                                    <Input
                                      {...field}
                                      list="neelan-reasons"
                                      dir="rtl"
                                      lang="dv"
                                      className={DHIVEHI_INPUT}
                                      placeholder="ބާވެ ހަލާކުވެފައި"
                                    />
                                  </FormControl>
                                  <FormMessage />
                                </FormItem>
                              )}
                            />
                          </div>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t px-5 py-3 text-xs text-muted-foreground sm:px-6">
                <span>
                  {fields.length} {fields.length === 1 ? "asset" : "assets"}
                </span>
                {noPhoto > 0 && (
                  <span className="text-amber-700 dark:text-amber-400">
                    {noPhoto} without a photo. Add them on the form&apos;s page before it&apos;s sent for neelan.
                  </span>
                )}
              </div>
            </>
          )}
        </section>

        <AssetPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          addedIds={addedIds}
          formNum={existing?.num}
          onAdd={(assets) => append(assets.map(itemFromOption))}
        />

        {/* ---------- Signatories ---------- */}
        <section>
          <div className="mb-4">
            <h2 className={SECTION_LABEL}>Signatories</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Prepared by, Checked by and Sent for neelan by sign in the app; the office stamp prints with the last
              signature. The Financial Executive signs the printed form, and its copy is uploaded on the form&apos;s page.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {(
              [
                ["preparedById", NEELAN_ROLES[0]],
                ["checkedById", NEELAN_ROLES[1]],
                ["sentById", NEELAN_ROLES[2]],
              ] as const
            ).map(([name, role], idx) => {
              const chosen = staff?.find((s) => s.id === signerIds[idx]);
              const noDhivehi = chosen && (!chosen.dhivehiName?.trim() || !chosen.dhivehiDesignation?.trim());
              return (
                <div key={name} className="flex flex-col rounded-md border bg-card p-5">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <span className={SECTION_LABEL}>{role.en}</span>
                    <span dir="rtl" className="truncate font-faruma text-[12px] text-muted-foreground">
                      {role.dv}
                    </span>
                  </div>
                  <FormField
                    control={control}
                    name={name}
                    render={({ field }) => (
                      <FormItem>
                        <FormControl>
                          <SearchableSelect
                            value={field.value}
                            onValueChange={field.onChange}
                            options={staffOptions}
                            placeholder="Select staff"
                            searchPlaceholder="Search staff…"
                            emptyMessage="No staff available"
                            contentClassName="w-[min(22rem,90vw)]"
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  {chosen && (
                    <div className="mt-3 space-y-0.5 text-xs">
                      <div className="text-muted-foreground">{chosen.designation}</div>
                      {noDhivehi ? (
                        <div className="flex items-start gap-1.5 text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="mt-0.5 size-3 shrink-0" />
                          No Dhivehi name or designation yet. Add them in Settings → Staff before sending.
                        </div>
                      ) : (
                        <div dir="rtl" className="font-faruma text-[13px]">
                          {chosen.dhivehiName} · {chosen.dhivehiDesignation}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="mt-4 rounded-md border bg-card p-5">
            <div className="mb-1 flex items-baseline justify-between gap-2">
              <span className={SECTION_LABEL}>Financial Executive</span>
              <span dir="rtl" className="font-faruma text-[12px] text-muted-foreground">
                ތަކެތި ބަދަލުކުރުމަށް ހުއްދަ ދެއްވި
              </span>
            </div>
            <p className="mb-4 text-xs text-muted-foreground">
              {isEdit ? "As printed on this form." : "From Settings → General; change it for this form if needed."}
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ["feNameEn", "Name", false, "English"],
                  ["feNameDv", "Name (Dhivehi)", true, "ނަން"],
                  ["feDesignationEn", "Designation", false, "English"],
                  ["feDesignationDv", "Designation (Dhivehi)", true, "މަޤާމު"],
                ] as const
              ).map(([name, label, dv, placeholder]) => (
                <FormField
                  key={name}
                  control={control}
                  name={name}
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>{label}</FormLabel>
                      <FormControl>
                        <Input
                          {...field}
                          dir={dv ? "rtl" : undefined}
                          lang={dv ? "dv" : undefined}
                          className={dv ? DHIVEHI_INPUT : undefined}
                          placeholder={placeholder}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              ))}
            </div>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 border-t pt-6">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-foreground px-6 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create form"}
          </button>
        </div>
      </form>
    </Form>
  );
}
