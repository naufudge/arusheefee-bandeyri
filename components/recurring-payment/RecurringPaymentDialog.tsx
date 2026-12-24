"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { KindSwitch } from "@/components/procurement/ProcurementDialog";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { FREQUENCY_LABEL, type BillingFrequency } from "@/lib/recurring-payment";
import { LABEL } from "./bits";

type Existing = {
  id: string;
  name: string;
  frequency: BillingFrequency;
  active: boolean;
  includesAgreement: boolean;
  invoiceRequired: boolean;
  memoRequired: boolean;
  poRequired: boolean;
  pvTemplate: { id: string; name: string } | null;
  /** With payments, the frequency is fixed. */
  paymentCount: number;
  updatedAt: string;
};

/** Set up a recurring payment (then open it), or edit one. */
export function RecurringPaymentDialog({ trigger, recurring }: { trigger: React.ReactNode; recurring?: Existing }) {
  const isEdit = Boolean(recurring);
  const router = useRouter();
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [frequency, setFrequency] = useState<BillingFrequency>("MONTHLY");
  const [active, setActive] = useState(true);
  const [includesAgreement, setIncludesAgreement] = useState(false);
  const [invoiceRequired, setInvoiceRequired] = useState(false);
  const [memoRequired, setMemoRequired] = useState(false);
  const [poRequired, setPoRequired] = useState(false);
  const [pvTemplateId, setPvTemplateId] = useState<string | null>(null);
  // The version the dialog opened at: a save after someone else's is refused.
  const [loadedAt, setLoadedAt] = useState<string | null>(null);

  const { data: templates, isLoading: templatesLoading } = useQuery({
    ...trpc.templates.options.queryOptions(),
    enabled: open,
  });

  function onOpenChange(next: boolean) {
    if (next) {
      setName(recurring?.name ?? "");
      setFrequency(recurring?.frequency ?? "MONTHLY");
      setActive(recurring?.active ?? true);
      setIncludesAgreement(recurring?.includesAgreement ?? false);
      setInvoiceRequired(recurring?.invoiceRequired ?? false);
      setMemoRequired(recurring?.memoRequired ?? false);
      setPoRequired(recurring?.poRequired ?? false);
      setPvTemplateId(recurring?.pvTemplate?.id ?? null);
      setLoadedAt(recurring?.updatedAt ?? null);
    }
    setOpen(next);
  }

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: trpc.recurringPayment.pathKey() });
  };
  const onError = (err: { message: string }) => toast({ title: "Could not save", description: err.message });
  const createMutation = useMutation(
    trpc.recurringPayment.create.mutationOptions({
      onSuccess: ({ id }) => {
        refresh();
        setOpen(false);
        router.push(`/recurring-payment/${id}`);
      },
      onError,
    }),
  );
  const updateMutation = useMutation(
    trpc.recurringPayment.update.mutationOptions({
      onSuccess: () => {
        toast({ title: "Recurring payment updated" });
        refresh();
        setOpen(false);
      },
      onError,
    }),
  );
  const saving = createMutation.isPending || updateMutation.isPending;
  const frequencyFixed = Boolean(recurring && recurring.paymentCount > 0);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return toast({ title: "Give the recurring payment a name" });
    const payload = {
      name: name.trim(),
      frequency,
      active,
      includesAgreement,
      invoiceRequired,
      memoRequired,
      poRequired,
      pvTemplateId,
    };
    if (recurring && loadedAt) updateMutation.mutate({ id: recurring.id, ...payload, loadedAt });
    else createMutation.mutate(payload);
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[92vh] max-w-lg gap-0 overflow-y-auto p-0 sm:rounded-md">
        <form onSubmit={submit}>
          <div className="border-b px-6 py-5">
            <div className={LABEL}>{isEdit ? "Edit" : "New"}</div>
            <DialogTitle className="mt-1 text-xl font-semibold tracking-tight">
              {isEdit ? "Edit recurring payment" : "Set up a recurring payment"}
            </DialogTitle>
            <DialogDescription className="mt-1 text-sm text-muted-foreground">
              {isEdit
                ? "Changes to what's required apply to payments created from now on."
                : "Name it and say what each payment needs. You then create its payment for each month or year."}
            </DialogDescription>
          </div>

          <div className="grid gap-5 px-6 py-6">
            <div className="grid gap-1.5">
              <label htmlFor="rp-name" className={LABEL}>
                Name
              </label>
              <Input
                id="rp-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Internet (Dhiraagu)"
                maxLength={200}
                className="h-9 text-sm"
              />
            </div>

            <div className="grid gap-1.5">
              <span className={LABEL}>Billing frequency</span>
              <div className="inline-flex w-fit rounded-md border p-0.5" role="radiogroup" aria-label="Billing frequency">
                {(["MONTHLY", "ANNUAL"] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={frequency === f}
                    disabled={frequencyFixed && frequency !== f}
                    onClick={() => setFrequency(f)}
                    className={cn(
                      "h-8 rounded px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40",
                      frequency === f ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {FREQUENCY_LABEL[f]}
                  </button>
                ))}
              </div>
              <span className="text-xs text-muted-foreground">
                {frequencyFixed
                  ? "Fixed: it already has payments."
                  : "From the month (or year) it's set up in, any period without a payment shows as missing on the dashboard."}
              </span>
            </div>

            <div className="grid gap-2">
              <span className={LABEL}>Agreement</span>
              <KindSwitch
                on={includesAgreement}
                onToggle={() => setIncludesAgreement((v) => !v)}
                title="It has an agreement"
                text="Uploaded once, on this recurring payment. Each payment shows it as a stage and its PV carries it, and you're warned before it ends."
              />
              {recurring?.includesAgreement && !includesAgreement && (
                <span className="text-xs text-amber-700 dark:text-amber-400">
                  An agreement already uploaded is kept, but it&apos;s hidden and left out of PVs until you switch this back on.
                </span>
              )}
            </div>

            <div className="grid gap-2">
              <span className={LABEL}>Each payment needs</span>
              <KindSwitch
                on={invoiceRequired}
                onToggle={() => setInvoiceRequired((v) => !v)}
                title="An invoice or bill"
                text="Uploaded on the payment before it can be paid."
              />
              <KindSwitch
                on={memoRequired}
                onToggle={() => setMemoRequired((v) => !v)}
                title="An internal memo"
                text="Uploaded on the payment before it can be paid."
              />
              <KindSwitch
                on={poRequired}
                onToggle={() => setPoRequired((v) => !v)}
                title="A purchase order"
                text="Receiving the PO sends it for payment. Without one, it's sent once the documents above are in."
              />
            </div>

            <div className="grid gap-1.5">
              <span className={LABEL}>
                PV template <span className="ml-1 normal-case tracking-normal">(optional)</span>
              </span>
              <div className="flex items-center gap-2">
                <SearchableSelect
                  modal
                  value={pvTemplateId ?? ""}
                  onValueChange={(v) => setPvTemplateId(v || null)}
                  options={(templates ?? []).map((t) => ({ value: t.id, label: t.name }))}
                  placeholder={templatesLoading ? "Loading templates…" : "No template"}
                  searchPlaceholder="Search templates…"
                  emptyMessage="No PV templates saved"
                  className="h-9 flex-1"
                  aria-label="PV template"
                />
                {pvTemplateId && (
                  <button
                    type="button"
                    onClick={() => setPvTemplateId(null)}
                    aria-label="Clear PV template"
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-muted-foreground transition hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-4" />
                  </button>
                )}
              </div>
              <span className="text-xs text-muted-foreground">A PV created from its payment requests starts filled from this template.</span>
            </div>

            {isEdit && (
              <KindSwitch
                on={active}
                onToggle={() => setActive((v) => !v)}
                title="Active"
                text="Payments are expected. Switch off when it ends (e.g. the contract ended): it then never shows as missing."
              />
            )}
          </div>

          <div className="flex items-center justify-end gap-3 border-t bg-muted/30 px-6 py-4">
            <button type="button" onClick={() => setOpen(false)} className="text-sm font-medium text-muted-foreground transition hover:text-foreground">
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Saving…" : isEdit ? "Save changes" : "Create"}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
