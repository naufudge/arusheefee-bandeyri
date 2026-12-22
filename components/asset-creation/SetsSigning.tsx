"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, ListOrdered, Send, ShieldCheck, DatabaseZap } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { SignatureRequiredModal } from "@/components/approval/SignatureRequiredModal";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { formNumRange, repeatedSapNums, sapNumKey, sendProblem } from "@/lib/asset-creation";
import { assetClassOptions } from "@/lib/asset-classes";
import { formatNumberWithCommas } from "@/utils/helpers";
import type { ProcurementSet } from "./types";

const money = (n: number) => formatNumberWithCommas(n) ?? "0.00";
const rangeOf = (s: ProcurementSet) => formNumRange(s.forms.map((f) => f.formNum));

type SignError = { data?: { code?: string } | null; message?: string };

/**
 * The procurement's sets awaiting the signed-in user, signed in one go per
 * stage: the requester sends, the authoriser authorises, the SAP updater
 * completes. Each set still gets its own timeline entry.
 */
export function SetsSigning({
  procurementId,
  sets,
  currentUserId,
}: {
  procurementId: string;
  sets: ProcurementSet[];
  currentUserId: string;
}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [retry, setRetry] = useState<(() => void) | null>(null);

  const toSend = sets.filter((s) => s.status === "DRAFT" && s.requestedById === currentUserId);
  const toAuthorize = sets.filter((s) => s.status === "PENDING_AUTHORIZATION" && s.authorizedById === currentUserId);
  const toSap = sets.filter((s) => s.status === "PENDING_SAP_UPDATE" && s.sapUpdatedById === currentUserId);

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: trpc.assetCreation.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.procurement.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.history.pathKey() });
  };
  // A missing signature opens the signature pad, then signs again.
  const onError = (again: () => void) => (err: SignError) => {
    if (err.data?.code === "PRECONDITION_FAILED" && err.message === "SIGNATURE_REQUIRED") {
      setRetry(() => again);
      setSignatureOpen(true);
      return;
    }
    toast({ title: "Not signed", description: err.message ?? "Something went wrong" });
  };

  if (toSend.length + toAuthorize.length + toSap.length === 0) {
    return (
      <section className="rounded-md border bg-card px-4 py-5 sm:px-6">
        <h2 className="text-sm font-semibold">Sign together</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Nothing here is waiting for your signature. Drafts are sent by their requester, then
          authorised and SAP-updated by the people chosen on them.
        </p>
      </section>
    );
  }

  return (
    <>
      <div className="space-y-6">
        {toSend.length > 0 && (
          <SendPanel
            sets={toSend}
            procurementId={procurementId}
            onDone={refresh}
            onError={onError}
          />
        )}
        {toAuthorize.length > 0 && (
          <AuthorizePanel
            sets={toAuthorize}
            procurementId={procurementId}
            onDone={refresh}
            onError={onError}
          />
        )}
        {toSap.length > 0 && (
          <SapPanel sets={toSap} procurementId={procurementId} onDone={refresh} onError={onError} />
        )}
      </div>
      <SignatureRequiredModal
        open={signatureOpen}
        onOpenChange={(next) => {
          setSignatureOpen(next);
          if (!next) setRetry(null);
        }}
        onUploaded={() => {
          retry?.();
          setRetry(null);
        }}
      />
    </>
  );
}

type PanelProps = {
  sets: ProcurementSet[];
  procurementId: string;
  onDone: () => void;
  onError: (again: () => void) => (err: SignError) => void;
};

function Panel({
  icon: Icon,
  title,
  note,
  children,
  footer,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  note: string;
  children: React.ReactNode;
  footer: React.ReactNode;
}) {
  return (
    <section className="rounded-md border bg-card">
      <header className="flex items-start gap-3 border-b px-4 py-4 sm:px-6">
        <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{note}</p>
        </div>
      </header>
      {children}
      <footer className="flex flex-wrap items-center justify-end gap-3 border-t px-4 py-3 sm:px-6">{footer}</footer>
    </section>
  );
}

// Ticks, all on to start; the last tick can be taken off.
function useTicks(ids: string[]) {
  const [ticked, setTicked] = useState<Set<string>>(() => new Set(ids));
  const live = ids.filter((id) => ticked.has(id));
  const toggle = (id: string) => {
    const next = new Set(ticked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setTicked(next);
  };
  return { live, isTicked: (id: string) => ticked.has(id), toggle };
}

function SetLine({
  set,
  ticked,
  onToggle,
  children,
  disabled,
}: {
  set: ProcurementSet;
  ticked: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
  disabled?: boolean;
}) {
  const value = set.originalValue != null ? set.originalValue * set.forms.length : null;
  return (
    <li className="flex items-start gap-3 px-4 py-3 sm:px-6">
      <input
        type="checkbox"
        checked={ticked}
        onChange={onToggle}
        disabled={disabled}
        aria-label={`Include ${rangeOf(set)}`}
        className="mt-1 size-4 accent-foreground disabled:opacity-40"
      />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <Link href={`/asset-creation/${encodeURIComponent(set.forms[0]?.formNum ?? "")}`} className="font-mono text-sm font-medium hover:underline">
            {rangeOf(set)}
          </Link>
          <span className="truncate text-sm" dir="auto">{set.description1}</span>
          {value != null && <span className="font-mono text-xs text-muted-foreground tabular-nums">MVR {money(value)}</span>}
        </div>
        {children}
      </div>
    </li>
  );
}

function SendPanel({ sets, procurementId, onDone, onError }: PanelProps) {
  const trpc = useTRPC();
  const { toast } = useToast();
  // The same check the server makes on each send.
  const problems = useMemo(() => new Map(sets.map((s) => [s.id, sendProblem(s)])), [sets]);
  const ready = sets.filter((s) => !problems.get(s.id));
  const { live, isTicked, toggle } = useTicks(ready.map((s) => s.id));

  const mutation = useMutation(
    trpc.assetCreation.sendMany.mutationOptions({
      onSuccess: (r) => {
        toast({ title: `Sent ${r.count} for authorisation` });
        onDone();
      },
      onError: onError(() => mutation.mutate({ procurementId, ids: live })),
    }),
  );

  return (
    <Panel
      icon={Send}
      title="Send for authorisation"
      note="You're the requester on these drafts. Sending signs them as the requester."
      footer={
        <>
          {ready.length < sets.length && (
            <span className="mr-auto text-xs text-amber-800 dark:text-amber-300">
              {sets.length - ready.length} not ready yet: fill them in above, then send.
            </span>
          )}
          <Button onClick={() => mutation.mutate({ procurementId, ids: live })} disabled={live.length === 0 || mutation.isPending}>
            <Send className="size-4" />
            {mutation.isPending ? "Sending…" : live.length > 0 ? `Send ${live.length} for authorisation` : "Send for authorisation"}
          </Button>
        </>
      }
    >
      <ul className="divide-y">
        {sets.map((s) => {
          const problem = problems.get(s.id);
          return (
            <SetLine key={s.id} set={s} ticked={!problem && isTicked(s.id)} onToggle={() => toggle(s.id)} disabled={Boolean(problem)}>
              {problem ? (
                <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-800 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                  {problem}
                </p>
              ) : (
                <p className="mt-1 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                  <CheckCircle2 className="size-3.5" />
                  Ready to send
                </p>
              )}
            </SetLine>
          );
        })}
      </ul>
    </Panel>
  );
}

function AuthorizePanel({ sets, procurementId, onDone, onError }: PanelProps) {
  const trpc = useTRPC();
  const { toast } = useToast();
  const { live, isTicked, toggle } = useTicks(sets.map((s) => s.id));
  const mutation = useMutation(
    trpc.assetCreation.authorizeMany.mutationOptions({
      onSuccess: (r) => {
        toast({ title: `Authorised ${r.count}` });
        onDone();
      },
      onError: onError(() => mutation.mutate({ procurementId, ids: live })),
    }),
  );
  return (
    <Panel
      icon={ShieldCheck}
      title="Authorise"
      note="You're the authoriser on these. To send one back, open it and reject it there."
      footer={
        <Button onClick={() => mutation.mutate({ procurementId, ids: live })} disabled={live.length === 0 || mutation.isPending}>
          <ShieldCheck className="size-4" />
          {mutation.isPending ? "Authorising…" : live.length > 0 ? `Authorise ${live.length}` : "Authorise"}
        </Button>
      }
    >
      <ul className="divide-y">
        {sets.map((s) => (
          <SetLine key={s.id} set={s} ticked={isTicked(s.id)} onToggle={() => toggle(s.id)}>
            <p className="mt-1 text-xs text-muted-foreground">
              {s.requestedAssetClass} · {s.location} · requested by {s.requestedBy?.name ?? "—"}
            </p>
          </SetLine>
        ))}
      </ul>
    </Panel>
  );
}

/** "100045" → "100046": the next number, keeping leading zeros. */
function nextSapNum(num: string): string | null {
  const m = /^(.*?)(\d+)$/.exec(num.trim());
  if (!m) return null;
  const next = String(Number(m[2]) + 1).padStart(m[2].length, "0");
  return `${m[1]}${next}`;
}

function SapPanel({ sets, procurementId, onDone, onError }: PanelProps) {
  const trpc = useTRPC();
  const { toast } = useToast();
  const classOptions = useMemo(() => assetClassOptions(), []);
  const { live, isTicked, toggle } = useTicks(sets.map((s) => s.id));
  const [classes, setClasses] = useState<Record<string, string>>(() =>
    Object.fromEntries(sets.map((s) => [s.id, s.assetClass ?? s.requestedAssetClass])),
  );
  const [nums, setNums] = useState<Record<string, string>>(() =>
    Object.fromEntries(sets.flatMap((s) => s.forms.map((f) => [f.id, f.sapAssetNum ?? ""]))),
  );

  // Every form of the ticked sets, in order, for filling in sequence.
  const ordered = sets.filter((s) => isTicked(s.id)).flatMap((s) => s.forms);
  const fillDown = () => {
    const next = { ...nums };
    let last: string | null = null;
    for (const f of ordered) {
      if (next[f.id]?.trim()) last = next[f.id].trim();
      else if (last) {
        const n = nextSapNum(last);
        if (n) {
          next[f.id] = n;
          last = n;
        }
      }
    }
    setNums(next);
  };
  const missing = ordered.filter((f) => !nums[f.id]?.trim()).length;
  const repeated = repeatedSapNums(ordered.map((f) => nums[f.id] ?? ""));

  const payload = () => ({
    procurementId,
    sets: sets
      .filter((s) => live.includes(s.id))
      .map((s) => ({
        id: s.id,
        assetClass: classes[s.id],
        sapAssetNums: s.forms.map((f) => ({ formId: f.id, sapAssetNum: (nums[f.id] ?? "").trim() })),
      })),
  });
  const mutation = useMutation(
    trpc.assetCreation.sapUpdateMany.mutationOptions({
      onSuccess: (r) => {
        toast({
          title: `Completed ${r.count}`,
          description:
            r.registered > 0
              ? `${r.registered} register ${r.registered === 1 ? "entry" : "entries"} added.`
              : r.awaitingPo > 0
                ? "Register entries are added when the purchase order is received."
                : undefined,
        });
        onDone();
      },
      onError: onError(() => mutation.mutate(payload())),
    }),
  );

  return (
    <Panel
      icon={DatabaseZap}
      title="SAP asset master update"
      note="Enter each form's SAP asset number and confirm the class, then complete them all in one go."
      footer={
        <>
          {(missing > 0 || repeated.size > 0) && (
            <span className="mr-auto text-xs text-muted-foreground">
              {missing > 0 && `${missing} SAP ${missing === 1 ? "number" : "numbers"} still to enter`}
              {missing > 0 && repeated.size > 0 && " · "}
              {repeated.size > 0 && (
                <span className="text-red-600 dark:text-red-400">
                  {repeated.size} {repeated.size === 1 ? "number is" : "numbers are"} entered more than once
                </span>
              )}
            </span>
          )}
          <Button type="button" variant="outline" onClick={fillDown} disabled={ordered.length < 2}>
            <ListOrdered className="size-4" />
            Fill the rest in sequence
          </Button>
          <Button onClick={() => mutation.mutate(payload())} disabled={live.length === 0 || missing > 0 || repeated.size > 0 || mutation.isPending}>
            <DatabaseZap className="size-4" />
            {mutation.isPending ? "Completing…" : live.length > 0 ? `Complete ${live.length}` : "Complete"}
          </Button>
        </>
      }
    >
      <ul className="divide-y">
        {sets.map((s) => (
          <SetLine key={s.id} set={s} ticked={isTicked(s.id)} onToggle={() => toggle(s.id)}>
            <div className={cn("mt-3 grid gap-3 sm:grid-cols-[16rem_minmax(0,1fr)]", !isTicked(s.id) && "opacity-50")}>
              <div>
                <span className="mb-1 block text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                  Confirmed class
                </span>
                <SearchableSelect
                  value={classes[s.id]}
                  onValueChange={(v) => setClasses({ ...classes, [s.id]: v })}
                  options={classOptions}
                  searchPlaceholder="Search class…"
                  contentClassName="w-[min(30rem,90vw)]"
                  className="h-9"
                  aria-label={`Confirmed class for ${rangeOf(s)}`}
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {s.forms.map((f) => {
                  const twice = isTicked(s.id) && repeated.has(sapNumKey(nums[f.id] ?? ""));
                  return (
                    <label key={f.id} className="flex items-center gap-2">
                      <span className="w-28 shrink-0 font-mono text-xs text-muted-foreground">{f.formNum}</span>
                      <Input
                        value={nums[f.id] ?? ""}
                        onChange={(e) => setNums({ ...nums, [f.id]: e.target.value })}
                        placeholder="SAP asset no."
                        aria-label={`SAP asset number for form ${f.formNum}`}
                        aria-invalid={twice || undefined}
                        className={cn("h-9 font-mono", twice && "border-red-500 focus-visible:ring-red-500")}
                      />
                    </label>
                  );
                })}
              </div>
            </div>
          </SetLine>
        ))}
      </ul>
    </Panel>
  );
}
