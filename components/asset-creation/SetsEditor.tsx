"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useFieldArray, useForm, useWatch, type FieldPath, type UseFormReturn } from "react-hook-form";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { CalendarIcon, ExternalLink } from "lucide-react";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { AssetCategorySelect } from "@/components/asset/AssetCategorySelect";
import { AssetDateField } from "@/components/asset/AssetDateField";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { AC_ROLES, ASSET_CODING_FIELDS, formNumRange } from "@/lib/asset-creation";
import { assetClassByCode, assetClassOptions } from "@/lib/asset-classes";
import { getTypePath } from "@/lib/assetNumber";
import { findSubcategoryForType } from "@/lib/constants/assetCategories";
import { toNumber } from "@/schemas/PriceEvalSchema";
import type { ProcurementSet } from "./types";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";

type Shared = {
  agencyName: string;
  businessArea: string;
  costCentre: string;
  fund: string;
  functionalArea: string;
  location: string;
  useOfAsset: string;
  requestedAssetClass: string;
  vendor: string;
  manufacturer: string;
  countryOfOrigin: string;
  brand: string;
  purchasedNew: "" | "yes" | "no";
  datePrecision: "YEAR" | "FULL";
  year: string;
  date: Date | null;
  commenceDate: Date | null;
  usefulLifeYears: string;
  usefulLifeReason: string;
  category: string;
  subcategory: string;
  assetType: string;
  assetSubtype: string;
  requestedById: string;
  authorizedById: string;
  sapUpdatedById: string;
};

type Row = { id: string; description1: string; description2: string; originalValue: string };
type Values = Shared & { rows: Row[] };
type SharedKey = keyof Shared;

// Fields edited as one: changing any part applies the whole group.
const GROUPS: SharedKey[][] = [
  ["datePrecision", "year", "date"],
  ["category", "subcategory", "assetType", "assetSubtype"],
];
const GROUPED = new Set<SharedKey>(GROUPS.flat());
const groupOf = (key: SharedKey) => GROUPS.find((g) => g.includes(key)) ?? [key];
const SHARED_KEYS = [
  "agencyName", "businessArea", "costCentre", "fund", "functionalArea",
  "location", "useOfAsset", "requestedAssetClass", "vendor", "manufacturer",
  "countryOfOrigin", "brand", "purchasedNew", "datePrecision", "year", "date",
  "commenceDate", "usefulLifeYears", "usefulLifeReason", "category", "subcategory",
  "assetType", "assetSubtype", "requestedById", "authorizedById", "sapUpdatedById",
] as const satisfies readonly SharedKey[];
const BLANK: Shared = {
  agencyName: "", businessArea: "", costCentre: "", fund: "", functionalArea: "",
  location: "", useOfAsset: "", requestedAssetClass: "", vendor: "", manufacturer: "",
  countryOfOrigin: "", brand: "", purchasedNew: "", datePrecision: "YEAR", year: "",
  date: null, commenceDate: null, usefulLifeYears: "", usefulLifeReason: "",
  category: "", subcategory: "", assetType: "", assetSubtype: "",
  requestedById: "", authorizedById: "", sapUpdatedById: "",
};

const numText = (n: number | null | undefined) => (n == null ? "" : String(n));
const clean = (s: string) => (s.trim() === "" ? null : s.trim());

// One set in the editor's shape.
function sharedOf(s: ProcurementSet): Shared {
  const acquired = s.acquisitionDate ? new Date(s.acquisitionDate) : null;
  const category = s.registerCategory ?? "";
  const leaf = s.registerAssetType ?? "";
  const subcategory =
    s.registerSubcategory ?? (category && leaf ? (findSubcategoryForType(category, leaf) ?? "") : "");
  const path = category && subcategory && leaf ? getTypePath(category, subcategory, leaf) : null;
  return {
    agencyName: s.agencyName,
    businessArea: s.businessArea,
    costCentre: s.costCentre,
    fund: s.fund,
    functionalArea: s.functionalArea,
    location: s.location,
    useOfAsset: s.useOfAsset ?? "",
    requestedAssetClass: s.requestedAssetClass,
    vendor: s.vendor ?? "",
    manufacturer: s.manufacturer ?? "",
    countryOfOrigin: s.countryOfOrigin ?? "",
    brand: s.brand ?? "",
    purchasedNew: s.purchasedNew ? "yes" : "no",
    datePrecision: s.acquisitionPrecision,
    year: s.acquisitionPrecision === "YEAR" && acquired ? String(acquired.getUTCFullYear()) : "",
    date: s.acquisitionPrecision === "FULL" ? acquired : null,
    commenceDate: s.commenceDate ? new Date(s.commenceDate) : null,
    usefulLifeYears: numText(s.usefulLifeYears),
    usefulLifeReason: s.usefulLifeReason ?? "",
    category,
    subcategory,
    assetType: path?.typeName ?? leaf,
    assetSubtype: path?.variantName ?? "",
    requestedById: s.requestedById ?? "",
    authorizedById: s.authorizedById ?? "",
    sapUpdatedById: s.sapUpdatedById ?? "",
  };
}

const sameValue = (a: unknown, b: unknown) =>
  (a instanceof Date ? a.getTime() : a) === (b instanceof Date ? b.getTime() : b);

/** What the chosen sets share, and which fields differ between them. */
function common(sets: ProcurementSet[]): { values: Shared; mixed: Set<SharedKey> } {
  const shapes = sets.map(sharedOf);
  const values = { ...BLANK };
  const mixed = new Set<SharedKey>();
  if (shapes.length === 0) return { values, mixed };
  for (const key of SHARED_KEYS) {
    if (GROUPED.has(key)) continue;
    const first = shapes[0][key];
    if (shapes.every((s) => sameValue(s[key], first))) (values as Record<SharedKey, unknown>)[key] = first;
    else mixed.add(key);
  }
  for (const group of GROUPS) {
    const alike = shapes.every((s) => group.every((k) => sameValue(s[k], shapes[0][k])));
    for (const k of group) {
      if (alike) (values as Record<SharedKey, unknown>)[k] = shapes[0][k];
      else mixed.add(k);
    }
  }
  return { values, mixed };
}

/**
 * A procurement's draft sets edited together: shared details go onto every
 * ticked set (only the fields changed here), and each set keeps its own
 * description and value in its row. Each set can still be opened on its own.
 */
export function SetsEditor({
  procurementId,
  drafts,
  ticked,
  onTick,
}: {
  procurementId: string;
  drafts: ProcurementSet[];
  /** Ticks kept by the page, so they survive the remount after a save. */
  ticked?: string[] | null;
  onTick?: (ids: string[]) => void;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [selected, setSelected] = useState<Set<string>>(
    () => new Set(drafts.filter((d) => !ticked || ticked.includes(d.id)).map((d) => d.id)),
  );
  // Each set's version when the editor opened (it remounts after a save):
  // saving over someone else's newer change is refused.
  const [versions] = useState(() => drafts.map((d) => ({ id: d.id, loadedAt: d.updatedAt })));
  const chosen = drafts.filter((d) => selected.has(d.id));
  const { values: initial, mixed } = common(chosen);

  const form = useForm<Values>({
    defaultValues: {
      ...initial,
      rows: drafts.map((d) => ({
        id: d.id,
        description1: d.description1,
        description2: d.description2 ?? "",
        originalValue: numText(d.originalValue),
      })),
    },
  });
  const { control, register, formState, setValue, getValues, resetField, setError, clearErrors } = form;
  const { fields } = useFieldArray({ control, name: "rows", keyName: "key" });
  const dirty = formState.dirtyFields;
  // A group counts as changed when any part of it is, since it's applied whole.
  const isChanged = (key: SharedKey) => groupOf(key).some((k) => dirty[k]);

  const { data: staff } = useQuery(trpc.staff.list.queryOptions());
  const currentStaff = useCurrentStaff(staff);
  const staffOptions = useMemo(
    () => (staff ?? []).filter((s) => s.designation?.trim()).map((s) => ({ value: s.id, label: s.name })),
    [staff],
  );
  const classOptions = useMemo(() => assetClassOptions(), []);

  // The requester defaults to whoever is filling them in, as on one form.
  const requesterMixed = mixed.has("requestedById");
  useEffect(() => {
    if (currentStaff && !getValues("requestedById") && !requesterMixed) {
      setValue("requestedById", currentStaff.id, { shouldDirty: true });
    }
  }, [currentStaff, getValues, setValue, requesterMixed]);

  // Ticking changes what the forms share; fields not yet changed show it.
  const choose = (next: Set<string>) => {
    setSelected(next);
    onTick?.([...next]);
    const { values } = common(drafts.filter((d) => next.has(d.id)));
    for (const key of SHARED_KEYS) {
      if (!isChanged(key)) resetField(key, { defaultValue: values[key] as never });
    }
  };

  const saveMutation = useMutation(
    trpc.assetCreation.bulkUpdate.mutationOptions({
      onSuccess: (r) => {
        toast({ title: `Saved ${r.updated} ${r.updated === 1 ? "form" : "forms"}` });
        queryClient.invalidateQueries({ queryKey: trpc.assetCreation.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.procurement.pathKey() });
      },
      onError: (err) => toast({ title: "Could not save", description: err.message }),
    }),
  );

  const changedShared = [
    ...SHARED_KEYS.filter((k) => !GROUPED.has(k) && dirty[k]),
    ...GROUPS.filter((g) => g.some((k) => dirty[k])).map((g) => g[0]),
  ];
  const changedRows = (dirty.rows ?? []).map((r, i) => (r && Object.values(r).some(Boolean) ? i : -1)).filter((i) => i >= 0);
  const nothingToSave = (changedShared.length === 0 || chosen.length === 0) && changedRows.length === 0;

  const onSave = () => {
    clearErrors();
    const v = getValues();
    const shared: Record<string, unknown> = {};
    let invalid = false;
    const need = (key: FieldPath<Values>, message: string) => {
      setError(key, { message });
      invalid = true;
    };

    if (chosen.length > 0) {
      for (const key of ["agencyName", "businessArea", "costCentre", "fund", "functionalArea", "location"] as const) {
        if (dirty[key]) {
          if (!v[key].trim()) need(key, "Required");
          else shared[key] = v[key].trim();
        }
      }
      for (const key of ["useOfAsset", "vendor", "manufacturer", "countryOfOrigin", "brand", "usefulLifeReason"] as const) {
        if (dirty[key]) shared[key] = clean(v[key]);
      }
      if (dirty.requestedAssetClass) {
        if (!assetClassByCode(v.requestedAssetClass)) need("requestedAssetClass", "Choose the asset class");
        else shared.requestedAssetClass = v.requestedAssetClass;
      }
      if (dirty.purchasedNew && v.purchasedNew) shared.purchasedNew = v.purchasedNew === "yes";
      if (isChanged("datePrecision")) {
        if (v.datePrecision === "YEAR" && v.year && !/^\d{4}$/.test(v.year)) need("year", "Enter a 4-digit year");
        shared.acquisitionPrecision = v.datePrecision;
        shared.acquisitionDate =
          v.datePrecision === "YEAR"
            ? /^\d{4}$/.test(v.year) ? new Date(Date.UTC(Number(v.year), 0, 1)) : null
            : (v.date ?? null);
      }
      if (dirty.commenceDate) shared.commenceDate = v.commenceDate ?? null;
      if (dirty.usefulLifeYears) {
        const years = toNumber(v.usefulLifeYears);
        if (v.usefulLifeYears.trim() && (years === null || !Number.isInteger(years) || years < 0 || years > 100)) {
          need("usefulLifeYears", "Whole years, 0–100");
        } else shared.usefulLifeYears = years;
      }
      if (isChanged("category")) {
        const leaf = v.assetSubtype.trim() || v.assetType.trim();
        shared.registerCategory = clean(v.category);
        shared.registerSubcategory = clean(v.subcategory);
        shared.registerAssetType = leaf || null;
      }
      for (const role of AC_ROLES) {
        const key = `${role.key}Id` as const;
        if (dirty[key]) shared[key] = v[key] || null;
      }
    }

    const rows = changedRows.map((i) => {
      const row = v.rows[i];
      if (!row.description1.trim()) need(`rows.${i}.description1`, "Enter the description");
      const value = toNumber(row.originalValue);
      if (row.originalValue.trim() && (value === null || value < 0)) need(`rows.${i}.originalValue`, "Enter an amount");
      return {
        id: row.id,
        description1: row.description1.trim(),
        description2: clean(row.description2),
        originalValue: row.originalValue.trim() ? value : null,
      };
    });
    if (invalid) return;

    const sharedIds = Object.keys(shared).length > 0 ? chosen.map((d) => d.id) : [];
    const ids = [...new Set([...sharedIds, ...rows.map((r) => r.id)])];
    if (ids.length === 0) return;
    saveMutation.mutate({ procurementId, ids, shared, rows, versions: versions.filter((v) => ids.includes(v.id)) });
  };

  const allTicked = selected.size === drafts.length;
  const hint = (key: SharedKey) =>
    mixed.has(key) && !isChanged(key) ? (
      <p className="mt-1 text-[11px] text-amber-700 dark:text-amber-300">Differs between the ticked forms; left as each has it.</p>
    ) : null;
  // A changed field is outlined, so it's clear what will be applied.
  const changed = (key: SharedKey) => (isChanged(key) ? "ring-2 ring-sky-500/40" : "");

  const classCode = useWatch({ control, name: "requestedAssetClass" });
  const signers = useWatch({ control, name: ["requestedById", "authorizedById", "sapUpdatedById"] });
  const assetClass = assetClassByCode(classCode);

  return (
    <section className="rounded-md border bg-card">
      <header className="border-b px-4 py-4 sm:px-6">
        <h2 className="text-sm font-semibold">Edit drafts together</h2>
        <p className="mt-1 max-w-3xl text-xs text-muted-foreground">
          Tick the forms the shared details apply to. Only fields you change here are applied, so
          anything you leave stays as each form has it. Each form&apos;s description and value are
          edited in its row.
        </p>
      </header>

      {/* Each set: tick, its own details, and a link to edit it on its own. */}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="w-10 px-4 py-2">
                <input
                  type="checkbox"
                  aria-label={allTicked ? "Untick all forms" : "Tick all forms"}
                  checked={allTicked}
                  onChange={() => choose(allTicked ? new Set() : new Set(drafts.map((d) => d.id)))}
                  className="size-4 accent-foreground"
                />
              </th>
              <th className={cn(LABEL, "px-2 py-2")}>Forms</th>
              <th className={cn(LABEL, "px-2 py-2")}>Description</th>
              <th className={cn(LABEL, "px-2 py-2")}>Description 2</th>
              <th className={cn(LABEL, "px-2 py-2 text-right")}>Value per form</th>
              <th className="px-4 py-2" />
            </tr>
          </thead>
          <tbody>
            {fields.map((field, i) => {
              const set = drafts[i];
              const nums = set.forms.map((f) => f.formNum);
              return (
                <tr key={field.key} className={cn("border-b align-top last:border-0", selected.has(set.id) && "bg-sky-50/40 dark:bg-sky-950/10")}>
                  <td className="px-4 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Apply shared details to ${formNumRange(nums)}`}
                      checked={selected.has(set.id)}
                      onChange={() => {
                        const next = new Set(selected);
                        if (next.has(set.id)) next.delete(set.id);
                        else next.add(set.id);
                        choose(next);
                      }}
                      className="size-4 accent-foreground"
                    />
                  </td>
                  <td className="px-2 py-3">
                    <div className="font-mono text-xs font-medium">{formNumRange(nums)}</div>
                    <div className="text-[11px] text-muted-foreground">
                      {nums.length} {nums.length === 1 ? "form" : "forms"} · {set.requestedAssetClass || "no class yet"}
                    </div>
                  </td>
                  <td className="px-2 py-2">
                    <Input {...register(`rows.${i}.description1`)} aria-label="Description" className="h-9" dir="auto" />
                    <RowError form={form} name={`rows.${i}.description1`} />
                  </td>
                  <td className="px-2 py-2">
                    <Input {...register(`rows.${i}.description2`)} aria-label="Description 2" className="h-9" dir="auto" />
                  </td>
                  <td className="px-2 py-2">
                    <Input
                      {...register(`rows.${i}.originalValue`)}
                      aria-label="Value per form (MVR)"
                      inputMode="decimal"
                      className="h-9 text-right font-mono tabular-nums"
                    />
                    <RowError form={form} name={`rows.${i}.originalValue`} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      href={`/asset-creation/edit/${encodeURIComponent(nums[0])}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                      title="Edit this form on its own"
                    >
                      Edit alone
                      <ExternalLink className="size-3" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Shared details, applied to the ticked forms. */}
      <div className="space-y-8 border-t px-4 py-6 sm:px-6">
        <div className={cn(chosen.length === 0 && "pointer-events-none opacity-50")} aria-disabled={chosen.length === 0}>
          <h3 className={LABEL}>
            Shared details · {chosen.length} {chosen.length === 1 ? "form" : "forms"} ticked
          </h3>

          <div className="mt-4 grid gap-5 md:grid-cols-3">
            <Field label="Asset class" error={formState.errors.requestedAssetClass?.message} hint={hint("requestedAssetClass")}>
              <SearchableSelect
                value={classCode}
                onValueChange={(v) => setValue("requestedAssetClass", v, { shouldDirty: true })}
                options={classOptions}
                placeholder={mixed.has("requestedAssetClass") ? "Mixed" : "Choose the class"}
                searchPlaceholder="Search class or GL…"
                contentClassName="w-[min(30rem,90vw)]"
                className={cn("h-10", changed("requestedAssetClass"))}
              />
              {assetClass && (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  GL {assetClass.glCode} · default life {assetClass.defaultLife} years
                </p>
              )}
            </Field>
            <Field label="Location" error={formState.errors.location?.message} hint={hint("location")}>
              <Input {...register("location")} placeholder={mixed.has("location") ? "Mixed" : "Where it will be used"} className={changed("location")} />
            </Field>
            <Field label="Use of asset" hint={hint("useOfAsset")}>
              <Input {...register("useOfAsset")} placeholder={mixed.has("useOfAsset") ? "Mixed" : ""} className={changed("useOfAsset")} />
            </Field>

            <Field label="Vendor" hint={hint("vendor")}>
              <Input {...register("vendor")} placeholder={mixed.has("vendor") ? "Mixed" : ""} className={changed("vendor")} />
            </Field>
            <Field label="Manufacturer" hint={hint("manufacturer")}>
              <Input {...register("manufacturer")} placeholder={mixed.has("manufacturer") ? "Mixed" : ""} className={changed("manufacturer")} />
            </Field>
            <Field label="Brand" hint={hint("brand")}>
              <Input {...register("brand")} placeholder={mixed.has("brand") ? "Mixed" : ""} className={changed("brand")} />
            </Field>
            <Field label="Country of origin" hint={hint("countryOfOrigin")}>
              <Input {...register("countryOfOrigin")} placeholder={mixed.has("countryOfOrigin") ? "Mixed" : ""} className={changed("countryOfOrigin")} />
            </Field>
            <Field label="Purchased new" hint={hint("purchasedNew")}>
              <select
                {...register("purchasedNew")}
                className={cn("flex h-10 w-full rounded-md border border-input bg-background px-3 text-sm", changed("purchasedNew"))}
              >
                <option value="">{mixed.has("purchasedNew") ? "Mixed" : "—"}</option>
                <option value="yes">Yes</option>
                <option value="no">No</option>
              </select>
            </Field>
            <Field label="Commencement date" hint={hint("commenceDate")}>
              <CommenceDate form={form} mixed={mixed.has("commenceDate")} className={changed("commenceDate")} />
            </Field>
          </div>

          <div className="mt-5 grid gap-5 md:grid-cols-3">
            <div className={cn("rounded-md md:col-span-1", changed("datePrecision"))}>
              <AssetDateField form={form} label="Acquisition date" />
              {hint("datePrecision")}
            </div>
            <Field label="Useful life (years)" error={formState.errors.usefulLifeYears?.message} hint={hint("usefulLifeYears")}>
              <Input
                {...register("usefulLifeYears")}
                inputMode="numeric"
                placeholder={mixed.has("usefulLifeYears") ? "Mixed" : assetClass ? `Class default: ${assetClass.defaultLife}` : ""}
                className={changed("usefulLifeYears")}
              />
            </Field>
            <Field label="Reason for a different life" hint={hint("usefulLifeReason")}>
              <Input {...register("usefulLifeReason")} placeholder={mixed.has("usefulLifeReason") ? "Mixed" : ""} className={changed("usefulLifeReason")} />
            </Field>
          </div>

          <div className={cn("mt-6 rounded-md", changed("category"))}>
            <div className={cn(LABEL, "mb-3")}>Asset register</div>
            <AssetCategorySelect form={form} />
            {hint("category")}
          </div>

          <div className="mt-6">
            <div className={cn(LABEL, "mb-3")}>Signatories</div>
            <div className="grid gap-5 md:grid-cols-3">
              {AC_ROLES.map((role, index) => {
                const key = `${role.key}Id` as const;
                return (
                  <Field key={key} label={role.label} hint={hint(key)}>
                    <StaffSelect
                      value={signers[index]}
                      onChange={(v) => setValue(key, v, { shouldDirty: true })}
                      options={staffOptions}
                      placeholder={mixed.has(key) ? "Mixed" : "Choose a person"}
                      className={changed(key)}
                    />
                  </Field>
                );
              })}
            </div>
          </div>

          <details className="mt-6 rounded-md border px-4 py-3">
            <summary className="cursor-pointer text-sm font-medium">SAP coding</summary>
            <div className="mt-4 grid gap-5 md:grid-cols-3">
              {ASSET_CODING_FIELDS.map((f) => (
                <Field key={f.key} label={f.label} error={formState.errors[f.key]?.message} hint={hint(f.key)}>
                  <Input {...register(f.key)} placeholder={mixed.has(f.key) ? "Mixed" : f.placeholder} className={cn("font-mono", changed(f.key))} />
                </Field>
              ))}
            </div>
          </details>
        </div>
      </div>

      <footer className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 rounded-b-md border-t bg-card/95 px-4 py-3 backdrop-blur sm:px-6">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {nothingToSave
            ? "Change a shared field or a row to save."
            : [
                changedShared.length > 0 && chosen.length > 0 &&
                  `${changedShared.length} shared ${changedShared.length === 1 ? "change" : "changes"} → ${chosen.length} ticked ${chosen.length === 1 ? "form" : "forms"}`,
                changedRows.length > 0 && `${changedRows.length} ${changedRows.length === 1 ? "row" : "rows"} edited`,
              ]
                .filter(Boolean)
                .join(" · ")}
        </p>
        <Button type="button" onClick={onSave} disabled={nothingToSave || saveMutation.isPending}>
          {saveMutation.isPending ? "Saving…" : "Save changes"}
        </Button>
      </footer>
    </section>
  );
}

function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={label}>
      <span className={cn(LABEL, "mb-1.5 block")}>{label}</span>
      {children}
      {error ? <p className="mt-1 text-xs font-medium text-destructive">{error}</p> : hint}
    </div>
  );
}

function RowError({ form, name }: { form: UseFormReturn<Values>; name: FieldPath<Values> }) {
  const message = form.getFieldState(name, form.formState).error?.message;
  return message ? <p className="mt-1 text-xs font-medium text-destructive">{message}</p> : null;
}

function StaffSelect({
  value,
  onChange,
  options,
  placeholder,
  className,
}: {
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
  placeholder: string;
  className?: string;
}) {
  return (
    <SearchableSelect
      value={value}
      onValueChange={onChange}
      options={options}
      placeholder={placeholder}
      searchPlaceholder="Search staff…"
      className={cn("h-10", className)}
    />
  );
}

function CommenceDate({
  form,
  mixed,
  className,
}: {
  form: UseFormReturn<Values>;
  mixed: boolean;
  className?: string;
}) {
  const value = useWatch({ control: form.control, name: "commenceDate" });
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant="outline" className={cn("w-full justify-between pl-3 text-left font-normal", !value && "text-muted-foreground", className)}>
          <span className="truncate">{value ? format(value, "d MMM yyyy") : mixed ? "Mixed" : "Pick a date"}</span>
          <CalendarIcon className="ml-2 size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={value ?? undefined}
          onSelect={(d) => form.setValue("commenceDate", d ?? null, { shouldDirty: true })}
          initialFocus
        />
      </PopoverContent>
    </Popover>
  );
}
