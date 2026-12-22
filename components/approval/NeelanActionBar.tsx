"use client";

import React, { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Archive, CheckCircle2, Gavel, Send, Undo2, XCircle } from "lucide-react";
import type { NeelanStatus } from "@prisma/client";
import { useTRPC } from "@/lib/trpc";
import { useToast } from "@/hooks/use-toast";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { RejectDialog } from "./RejectDialog";
import { SignatureRequiredModal } from "./SignatureRequiredModal";

const APPROVE_CLS = "bg-emerald-600 text-white hover:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-700";
const REJECT_CLS = "bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700";

interface NeelanActionBarProps {
  num: string;
  status: NeelanStatus;
  currentUserId: string;
  preparedById: string;
  checkedById: string | null;
  sentById: string | null;
  /** Why the last signature can't happen yet (photos missing), or null. */
  photoProblem: string | null;
  itemCount: number;
}

export function NeelanActionBar({
  num,
  status,
  currentUserId,
  preparedById,
  checkedById,
  sentById,
  photoProblem,
  itemCount,
}: NeelanActionBarProps) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const canUpdate = useHasPermission(PERMISSIONS.NEELAN_UPDATE);
  const canComplete = useHasPermission(PERMISSIONS.NEELAN_COMPLETE);

  const [dialog, setDialog] = useState<"reject" | "return" | "complete" | null>(null);
  const [signatureOpen, setSignatureOpen] = useState(false);
  const [retry, setRetry] = useState<(() => void) | null>(null);

  function invalidate() {
    queryClient.invalidateQueries({ queryKey: trpc.neelan.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.asset.pathKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pendingCount.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.pending.queryKey() });
    queryClient.invalidateQueries({ queryKey: trpc.approvals.history.pathKey() });
  }

  // A missing signature opens the signature pad, then retries the action.
  function onSignError(again: () => void) {
    return (err: { data?: { code?: string } | null; message?: string }) => {
      if (err.data?.code === "PRECONDITION_FAILED" && err.message === "SIGNATURE_REQUIRED") {
        setRetry(() => again);
        setSignatureOpen(true);
        return;
      }
      toast({ title: "Action failed", description: err.message ?? "Unknown error" });
    };
  }
  const done = (title: string, description?: string) => () => {
    toast({ title, description });
    setDialog(null);
    invalidate();
  };
  const failed = (title: string) => (err: { message: string }) => toast({ title, description: err.message });

  const sendMutation = useMutation(
    trpc.neelan.send.mutationOptions({
      onSuccess: done("Signed and sent for checking"),
      onError: onSignError(() => sendMutation.mutate({ num })),
    }),
  );
  const callbackMutation = useMutation(
    trpc.neelan.callback.mutationOptions({ onSuccess: done("Called back to draft"), onError: failed("Callback failed") }),
  );
  const checkMutation = useMutation(
    trpc.neelan.check.mutationOptions({
      onSuccess: done("Checked", "Print the form for the FE, then upload the signed copy here."),
      onError: onSignError(() => checkMutation.mutate({ num })),
    }),
  );
  const returnMutation = useMutation(
    trpc.neelan.returnToDraft.mutationOptions({ onSuccess: done("Returned to draft"), onError: failed("Could not return it") }),
  );
  const rejectMutation = useMutation(
    trpc.neelan.reject.mutationOptions({ onSuccess: done("Rejected — back in draft"), onError: failed("Reject failed") }),
  );
  const sendForNeelanMutation = useMutation(
    trpc.neelan.sendForNeelan.mutationOptions({
      onSuccess: done("Sent for neelan", "The office stamp is now on the form."),
      onError: onSignError(() => sendForNeelanMutation.mutate({ num })),
    }),
  );
  const completeMutation = useMutation(
    trpc.neelan.markCompleted.mutationOptions({
      onSuccess: done("Completed", `${itemCount === 1 ? "Its asset has" : `Its ${itemCount} assets have`} left the asset register.`),
      onError: failed("Could not complete it"),
    }),
  );

  const showSend = status === "DRAFT" && preparedById === currentUserId;
  const showCallback = status === "PENDING_CHECK" && (preparedById === currentUserId || canUpdate);
  const showCheck = status === "PENDING_CHECK" && checkedById === currentUserId;
  const showReturn =
    status === "PENDING_FE" && (preparedById === currentUserId || checkedById === currentUserId || canUpdate);
  const showSendForNeelan = status === "PENDING_SEND" && sentById === currentUserId;
  const showComplete = status === "SENT" && canComplete;
  const canReject = showCheck || showSendForNeelan;

  const busy =
    sendMutation.isPending ||
    callbackMutation.isPending ||
    checkMutation.isPending ||
    returnMutation.isPending ||
    rejectMutation.isPending ||
    sendForNeelanMutation.isPending ||
    completeMutation.isPending;

  if (!showSend && !showCallback && !showCheck && !showReturn && !showSendForNeelan && !showComplete) return null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {showSend && (
          <Button type="button" size="sm" onClick={() => sendMutation.mutate({ num })} disabled={busy} className={APPROVE_CLS}>
            <Send className="size-3.5" />
            Sign &amp; send for checking
          </Button>
        )}
        {showCheck && (
          <Button type="button" size="sm" onClick={() => checkMutation.mutate({ num })} disabled={busy} className={APPROVE_CLS}>
            <CheckCircle2 className="size-3.5" />
            Check
          </Button>
        )}
        {showSendForNeelan && (
          <Button
            type="button"
            size="sm"
            onClick={() => sendForNeelanMutation.mutate({ num })}
            disabled={busy || photoProblem !== null}
            title={photoProblem ?? undefined}
            className={APPROVE_CLS}
          >
            <Gavel className="size-3.5" />
            Sign &amp; send for neelan
          </Button>
        )}
        {showComplete && (
          <Button type="button" size="sm" onClick={() => setDialog("complete")} disabled={busy} className={APPROVE_CLS}>
            <Archive className="size-3.5" />
            Mark completed
          </Button>
        )}
        {canReject && (
          <Button type="button" size="sm" onClick={() => setDialog("reject")} disabled={busy} className={REJECT_CLS}>
            <XCircle className="size-3.5" />
            Reject
          </Button>
        )}
        {showCallback && (
          <Button type="button" size="sm" variant="outline" onClick={() => callbackMutation.mutate({ num })} disabled={busy}>
            <Undo2 className="size-3.5" />
            Call back
          </Button>
        )}
        {showReturn && (
          <Button type="button" size="sm" variant="outline" onClick={() => setDialog("return")} disabled={busy}>
            <Undo2 className="size-3.5" />
            Return to draft
          </Button>
        )}
        {showSendForNeelan && photoProblem && (
          <span className="text-xs text-amber-700 dark:text-amber-400">{photoProblem}</span>
        )}
      </div>

      <RejectDialog
        open={dialog === "reject"}
        onOpenChange={(open) => setDialog(open ? "reject" : null)}
        title="Reject this neelan form?"
        description={
          status === "PENDING_SEND"
            ? "It returns to draft for the preparer and every signature is cleared. The FE-signed copy is removed too, since the form will change and the FE signs it again."
            : "It returns to draft for the preparer, and the preparer's signature is cleared."
        }
        onConfirm={(comment) => rejectMutation.mutate({ num, comment })}
        isPending={rejectMutation.isPending}
      />
      <RejectDialog
        open={dialog === "return"}
        onOpenChange={(open) => setDialog(open ? "return" : null)}
        title="Return this form to draft?"
        description="For when the FE doesn't approve the printout. The preparer's and checker's signatures are cleared."
        confirmLabel="Return to draft"
        pendingLabel="Returning…"
        placeholder="Why the FE didn't approve it (optional)"
        onConfirm={(comment) => returnMutation.mutate({ num, comment })}
        isPending={returnMutation.isPending}
      />
      <RejectDialog
        open={dialog === "complete"}
        onOpenChange={(open) => setDialog(open ? "complete" : null)}
        title="Mark this neelan form completed?"
        description={`Do this once the auction or disposal is done. ${
          itemCount === 1 ? "Its asset is" : `Its ${itemCount} assets are`
        } removed from the asset register and its exports. This can't be undone in the app.`}
        confirmLabel="Mark completed"
        pendingLabel="Completing…"
        placeholder="Note, e.g. auction date or outcome (optional)"
        confirmClassName="bg-emerald-700 hover:bg-emerald-800"
        onConfirm={(comment) => completeMutation.mutate({ num, comment })}
        isPending={completeMutation.isPending}
      />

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
