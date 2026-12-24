"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { zodResolver } from "@hookform/resolvers/zod";
import { useForm, useWatch } from "react-hook-form";
import { z } from "zod";
import { useToast } from "@/hooks/use-toast";
import { Form } from "@/components/ui/form";
import { GsrSchema } from "@/schemas/GsrSchema";
import { GsrInputField, GsrStaffDropDownField } from "@/components/gsr/GsrInputField";
import { RtlDhivehiInput } from "@/components/gsr/RtlDhivehiInput";
import GsrItemsForm from "@/components/gsr/GsrItemsForm";
import { cn } from "@/lib/utils";
import { GSR_STOCK_PURPOSE_LABEL } from "@/lib/stock";
import { Staff } from "@/types";
import { useTRPC } from "@/lib/trpc";
import { useCurrentStaff } from "@/hooks/use-current-staff";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";

interface GsrFormProps {
  // Accept either the form schema type or the tRPC response type.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  gsr?: any;
  /** Set when opened from a procurement: the new record joins it. */
  procurementId?: string;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function useGsrForm(gsr?: any) {
  let formConfig = {};
  if (gsr) {
    const items = (gsr.items || []).map(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (it: any) => ({
        particulars: it.particulars,
        requestedQty: it.requestedQty,
        issuedQty: it.issuedQty ?? null,
        rqdDate: it.rqdDate ? new Date(it.rqdDate) : null,
        remarks: it.remarks ?? "",
        stockItemId: it.stockItemId ?? null,
      }),
    );

    const vals = {
      gsrFormNum: gsr.gsrFormNum,
      section: gsr.section,
      date: new Date(gsr.date),
      stockPurpose: gsr.stockPurpose ?? "NONE",
      items: items.length
        ? items
        : [
            {
              particulars: "",
              requestedQty: 0,
              issuedQty: null,
              rqdDate: null,
              remarks: "",
              stockItemId: null,
            },
          ],
      requestedBy: {
        name: gsr.requestedBy?.name || "",
        designation: gsr.requestedBy?.designation || "",
      },
      authorizedBy: {
        name: gsr.authorizedBy?.name || "",
        designation: gsr.authorizedBy?.designation || "",
      },
      receivedBy: {
        name: gsr.receivedBy?.name || "",
        designation: gsr.receivedBy?.designation || "",
      },
    };

    formConfig = {
      resolver: zodResolver(GsrSchema),
      defaultValues: vals,
      values: vals,
    };
  } else {
    formConfig = {
      resolver: zodResolver(GsrSchema),
      defaultValues: {
        gsrFormNum: "",
        section: "",
        date: new Date(),
        stockPurpose: "NONE",
        items: [
          {
            particulars: "",
            requestedQty: 0,
            issuedQty: null,
            rqdDate: null,
            remarks: "",
            stockItemId: null,
          },
        ],
        requestedBy: { name: "", designation: "" },
        authorizedBy: { name: "", designation: "" },
        receivedBy: { name: "", designation: "" },
      },
    };
  }
  return useForm<z.infer<typeof GsrSchema>>(formConfig);
}

const GsrForm: React.FC<GsrFormProps> = ({ gsr, procurementId }) => {
  const { toast } = useToast();
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const [submitting, setSubmitting] = useState(false);

  const { data: staffData } = useQuery(trpc.staff.list.queryOptions());
  const staff: Staff[] | undefined = staffData?.map((s) => ({
    _id: s.id,
    name: s.name,
    designation: s.designation,
  }));

  const form = useGsrForm(gsr);
  const control = form.control;
  const setValue = form.setValue;
  const getValues = form.getValues;
  const purpose = useWatch({ control, name: "stockPurpose" });
  const receivedByName = useWatch({ control, name: "receivedBy.name" });

  // A stock purchase's requisition is always Purchase for stock, and only a
  // stock purchase takes one; the server checks this too.
  const linkedProcurementId: string | undefined = procurementId ?? gsr?.procurement?.id;
  const { data: linkedProcurement } = useQuery({
    ...trpc.procurement.getById.queryOptions({ id: linkedProcurementId ?? "" }),
    enabled: Boolean(linkedProcurementId),
  });
  const stockProcurement = linkedProcurement?.isStock ?? false;
  useEffect(() => {
    if (stockProcurement && getValues("stockPurpose") !== "PURCHASE") setValue("stockPurpose", "PURCHASE");
  }, [stockProcurement, getValues, setValue]);
  // A completed issue has already taken its items out of stock: its lines are final.
  const issued = gsr?.status === "COMPLETED" && gsr?.stockPurpose === "ISSUE";
  const { data: stockOptions } = useQuery({
    ...trpc.stock.options.queryOptions(),
    enabled: purpose !== "NONE",
  });

  const choosePurpose = (next: "NONE" | "ISSUE" | "PURCHASE") => {
    if (next === getValues("stockPurpose")) return;
    setValue("stockPurpose", next, { shouldDirty: true });
    // Links belong to one requisition type.
    getValues("items").forEach((_, i) => setValue(`items.${i}.stockItemId`, null));
  };

  // New forms start with the logged-in staff member as "Requested by". Only
  // an empty field is filled, so a manual pick is never overwritten, and it
  // stays an ordinary selection the user can change.
  const currentStaff = useCurrentStaff(staffData);
  useEffect(() => {
    if (gsr || !currentStaff) return;
    if (getValues("requestedBy.name")) return;
    setValue("requestedBy.name", currentStaff.name);
    setValue("requestedBy.designation", currentStaff.designation ?? "");
  }, [gsr, currentStaff, getValues, setValue]);

  // Map a selected staff name back to its id for the API.
  const findStaffId = (staffName: string | undefined): string | null => {
    if (!staffName || !staffData) return null;
    return staffData.find((s) => s.name === staffName)?.id ?? null;
  };

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: trpc.gsr.list.queryKey() });

  const createMutation = useMutation(
    trpc.gsr.create.mutationOptions({
      onSuccess: (data) => {
        toast({ title: "Success", description: "GSR form created." });
        invalidate();
        router.push(
          procurementId
            ? `/procurement/${procurementId}`
            : `/gsr/${encodeURIComponent(data.gsrFormNum)}`,
        );
      },
      onError: (error) => {
        toast({
          title: "Could not create GSR form",
          description: error.message || "An unknown error occurred.",
        });
        setSubmitting(false);
      },
    }),
  );

  const updateMutation = useMutation(
    trpc.gsr.update.mutationOptions({
      onSuccess: (data) => {
        toast({
          title: "Success",
          description: `GSR form ${data.gsrFormNum} updated.`,
        });
        invalidate();
        queryClient.invalidateQueries({
          queryKey: trpc.gsr.getByNum.queryKey({
            gsrFormNum: data.gsrFormNum,
          }),
        });
        router.push(`/gsr/${encodeURIComponent(data.gsrFormNum)}`);
      },
      onError: (error) => {
        toast({
          title: "Could not update GSR form",
          description: error.message || "An unknown error occurred.",
        });
        setSubmitting(false);
      },
    }),
  );

  const onSubmit = (values: z.infer<typeof GsrSchema>) => {
    setSubmitting(true);

    const payload = {
      gsrFormNum: values.gsrFormNum,
      section: values.section,
      date: values.date,
      requestedById: findStaffId(values.requestedBy?.name),
      authorizedById: findStaffId(values.authorizedBy?.name),
      receivedById: findStaffId(values.receivedBy?.name),
      stockPurpose: values.stockPurpose,
      items: values.items.map((item) => ({
        particulars: item.particulars,
        requestedQty: item.requestedQty,
        issuedQty: item.issuedQty ?? null,
        rqdDate: item.rqdDate ?? null,
        remarks: item.remarks || null,
        stockItemId: values.stockPurpose === "NONE" ? null : (item.stockItemId ?? null),
      })),
    };

    if (!gsr) {
      createMutation.mutate({ ...payload, procurementId: procurementId ?? null });
    } else {
      // The fields follow the loaded record, so its version goes with them:
      // a save from a page that missed someone else's change is refused.
      updateMutation.mutate({ ...payload, loadedAt: gsr.updatedAt });
    }
  };

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
        {/* Form details */}
        <section className="rounded-md border bg-card p-6">
          <div className="mb-5 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
            Form Details
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <GsrInputField
              control={control}
              name={"gsrFormNum"}
              label="Form Number"
              placeholder="e.g. (FRM)433-CA/433/2026/101"
              description="Entered manually; must be unique."
              disabled={!!gsr}
            />
            <GsrInputField control={control} name={"date"} label="Date" />
          </div>

          <div className="mt-4">
            <RtlDhivehiInput
              control={control}
              name={"section"}
              label="Section (Dhivehi)"
              placeholder="އެޑްމިން، ފައިނޭންސް އެންޑް އައި.ޓީ."
            />
          </div>
        </section>

        {/* Line items */}
        <section>
          <div className="mb-4">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Requisition Items
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Goods or services being requested
            </p>
          </div>
          <div className="mb-4 rounded-md border bg-card p-4">
            <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Requisition type
            </div>
            <div className="mt-3 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Requisition type">
              {(
                [
                  ["NONE", "Goods or services, not from stock"],
                  ["ISSUE", "Items taken out of stock when the form completes"],
                  ["PURCHASE", "Bought through a procurement and received into stock"],
                ] as const
              ).map(([value, sub]) => {
                const disabled =
                  issued || (stockProcurement ? value !== "PURCHASE" : Boolean(linkedProcurementId) && value === "PURCHASE");
                return (
                  <button
                    key={value}
                    type="button"
                    role="radio"
                    aria-checked={purpose === value}
                    disabled={disabled}
                    onClick={() => choosePurpose(value)}
                    className={cn(
                      "flex flex-col items-start gap-0.5 rounded-md border px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-50",
                      purpose === value ? "border-foreground bg-muted/60" : "hover:bg-muted/40",
                    )}
                  >
                    <span className="text-sm font-medium">{GSR_STOCK_PURPOSE_LABEL[value]}</span>
                    <span className="text-xs text-muted-foreground">{sub}</span>
                  </button>
                );
              })}
            </div>
            {issued ? (
              <p className="mt-3 text-xs text-amber-800 dark:text-amber-300">
                Stock has been issued for this form, so its items and quantities can&apos;t change.
              </p>
            ) : stockProcurement ? (
              <p className="mt-3 text-xs text-muted-foreground">This requisition is for a stock purchase.</p>
            ) : linkedProcurementId ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Purchase for stock needs a procurement marked for stock.
              </p>
            ) : null}
          </div>
          <GsrItemsForm control={control} setValue={setValue} stockOptions={stockOptions ?? []} />
        </section>

        {/* Approvers */}
        <section>
          <div className="mb-4">
            <h2 className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
              Approvers
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Staff who requested, authorize, and receive this form. Form
              Received By is optional.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-4">
            <div className="rounded-md border bg-card p-6">
              <div className="mb-4 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Requested By
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <GsrStaffDropDownField
                  control={control}
                  name="requestedBy"
                  label="Name"
                  staffs={staff ?? []}
                  formSetValue={setValue}
                />
                <GsrInputField
                  control={control}
                  name={"requestedBy.designation"}
                  label="Designation"
                  disabled
                />
              </div>
            </div>

            <div className="rounded-md border bg-card p-6">
              <div className="mb-4 text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Authorized By
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <GsrStaffDropDownField
                  control={control}
                  name="authorizedBy"
                  label="Name"
                  staffs={staff ?? []}
                  formSetValue={setValue}
                />
                <GsrInputField
                  control={control}
                  name={"authorizedBy.designation"}
                  label="Designation"
                  disabled
                />
              </div>
            </div>

            <div className="rounded-md border bg-card p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Form Received By{" "}
                  <span className="ml-1 normal-case tracking-normal text-muted-foreground/70">
                    (optional)
                  </span>
                </div>
                {receivedByName && (
                  <button
                    type="button"
                    onClick={() => {
                      setValue("receivedBy.name", "", { shouldDirty: true });
                      setValue("receivedBy.designation", "", {
                        shouldDirty: true,
                      });
                    }}
                    className="text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground transition hover:text-foreground"
                  >
                    Clear
                  </button>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <GsrStaffDropDownField
                  control={control}
                  name="receivedBy"
                  label="Name"
                  staffs={staff ?? []}
                  formSetValue={setValue}
                />
                <GsrInputField
                  control={control}
                  name={"receivedBy.designation"}
                  label="Designation"
                  disabled
                />
              </div>
            </div>
          </div>
        </section>

        <div className="flex items-center justify-end gap-3 border-t pt-6">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-foreground px-6 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {gsr ? "Save changes" : "Create"}
          </button>
        </div>
      </form>
    </Form>
  );
};

export default GsrForm;
