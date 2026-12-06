import React from "react";
import Link from "next/link";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Control, UseFormSetValue, useFieldArray, useWatch } from "react-hook-form";
import { FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { GsrValues } from "@/schemas/GsrSchema";
import { GsrInputField } from "@/components/gsr/GsrInputField";
import { RtlDhivehiInput } from "@/components/gsr/RtlDhivehiInput";

export type StockOption = { id: string; name: string; quantity: number };

interface GsrItemsFormProps {
  control: Control<GsrValues>;
  setValue: UseFormSetValue<GsrValues>;
  /** Stock items for Issue from stock / Purchase for stock lines. */
  stockOptions: StockOption[];
  className?: string;
}

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";

const GsrItemsForm: React.FC<GsrItemsFormProps> = ({ control, setValue, stockOptions, className }) => {
  const { fields, append, remove } = useFieldArray({
    control,
    name: "items",
  });
  const purpose = useWatch({ control, name: "stockPurpose" });
  const items = useWatch({ control, name: "items" });
  const byId = new Map(stockOptions.map((s) => [s.id, s]));
  const options = stockOptions.map((s) => ({ value: s.id, label: s.name, hint: `${s.quantity} in stock` }));

  return (
    <div className={className}>
      {fields.map((item, index) => {
        const picked = items?.[index]?.stockItemId ? byId.get(items[index].stockItemId!) : undefined;
        const requested = Number(items?.[index]?.requestedQty) || 0;
        return (
          <div
            key={item.id}
            className="mb-4 grid grid-cols-1 items-start gap-4 rounded-md border bg-card p-5 sm:grid-cols-12"
          >
            <div className="col-span-1 flex items-center justify-between sm:col-span-12">
              <span className={LABEL}>Item #{(index + 1).toString().padStart(2, "0")}</span>
              {index !== 0 && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => remove(index)}
                  className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-red-600"
                >
                  <Trash2 className="size-3.5" />
                  Remove
                </Button>
              )}
            </div>

            {/* Row 1 — what's requested: a stock item for an issue, else free text */}
            {purpose === "ISSUE" ? (
              <FormField
                control={control}
                name={`items.${index}.stockItemId`}
                render={({ field }) => (
                  <FormItem className="sm:col-span-12">
                    <FormLabel>Stock item</FormLabel>
                    <FormControl>
                      <SearchableSelect
                        value={field.value ?? ""}
                        onValueChange={(v) => {
                          field.onChange(v);
                          // The line carries the item's name, as the server records it.
                          setValue(`items.${index}.particulars`, byId.get(v)?.name ?? "", { shouldValidate: true });
                        }}
                        options={options}
                        placeholder="Pick a stock item"
                        searchPlaceholder="Search stock items…"
                        emptyMessage="No stock items yet"
                        className="h-10"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            ) : (
              <GsrInputField
                control={control}
                name={`items.${index}.particulars`}
                label="Particulars"
                placeholder="e.g. Wired USB Headphones"
                className="sm:col-span-12"
              />
            )}
            {purpose === "PURCHASE" && (
              <FormField
                control={control}
                name={`items.${index}.stockItemId`}
                render={({ field }) => (
                  <FormItem className="sm:col-span-12">
                    <div className="flex items-center justify-between gap-2">
                      <FormLabel>
                        Stock item <span className="font-normal text-muted-foreground">(optional)</span>
                      </FormLabel>
                      {field.value && (
                        <button
                          type="button"
                          onClick={() => field.onChange(null)}
                          className="text-xs font-medium text-muted-foreground hover:text-foreground"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <FormControl>
                      <SearchableSelect
                        value={field.value ?? ""}
                        onValueChange={field.onChange}
                        options={options}
                        placeholder="New item: chosen when the delivery is received"
                        searchPlaceholder="Search stock items…"
                        emptyMessage="No stock items yet"
                        className="h-10"
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            )}

            {/* Row 2 — quantities + required date */}
            <div className="sm:col-span-4">
              <GsrInputField
                control={control}
                name={`items.${index}.requestedQty`}
                label="Requested Qty"
                type="number"
                placeholder="1"
              />
              {purpose === "ISSUE" && picked && (
                <p
                  className={`mt-1.5 text-xs tabular-nums ${
                    requested > picked.quantity ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"
                  }`}
                >
                  {requested > picked.quantity
                    ? `Only ${picked.quantity} in stock`
                    : `of ${picked.quantity} available`}{" "}
                  ·{" "}
                  <Link href={`/stock/${picked.id}`} className="underline-offset-4 hover:underline" target="_blank">
                    view item
                  </Link>
                </p>
              )}
            </div>
            <GsrInputField
              control={control}
              name={`items.${index}.issuedQty`}
              label="Issued Qty"
              type="number"
              placeholder={purpose === "ISSUE" ? "Same as requested" : "0"}
              className="sm:col-span-4"
            />
            <GsrInputField
              control={control}
              name={`items.${index}.rqdDate`}
              label="Required Date"
              className="sm:col-span-4"
            />
            {/* Row 3 — remarks (full width) */}
            <RtlDhivehiInput
              control={control}
              name={`items.${index}.remarks`}
              label="Remarks (Dhivehi)"
              multiline
              className="sm:col-span-12"
            />
          </div>
        );
      })}
      <button
        type="button"
        onClick={() =>
          append({
            particulars: "",
            requestedQty: 0,
            issuedQty: null,
            rqdDate: null,
            remarks: "",
            stockItemId: null,
          })
        }
        className="mt-1 inline-flex h-9 items-center gap-1.5 rounded-md border border-dashed bg-background px-4 text-sm font-medium text-muted-foreground transition hover:border-solid hover:bg-muted hover:text-foreground"
      >
        <Plus className="size-4" />
        Add item
      </button>
    </div>
  );
};

export default GsrItemsForm;
