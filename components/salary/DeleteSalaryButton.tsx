"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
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
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";
import { salaryPeriodLabel } from "@/lib/salary";

export function DeleteSalaryButton({ period, lineCount }: { period: string; lineCount: number }) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const label = salaryPeriodLabel(period);

  const deleteMutation = useMutation(
    trpc.salary.delete.mutationOptions({
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: trpc.salary.pathKey() });
        queryClient.invalidateQueries({ queryKey: trpc.analytics.pathKey() });
        toast({ title: `${label} salary deleted` });
        router.push("/salary-register");
      },
      onError: (err) => toast({ title: "Could not delete", description: err.message }),
    }),
  );

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium text-red-700 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
        >
          <Trash2 className="size-4" />
          Delete
        </button>
      </AlertDialogTrigger>
      <AlertDialogContent className="bg-card">
        <AlertDialogHeader>
          <AlertDialogTitle>Delete the {label} salary?</AlertDialogTitle>
          <AlertDialogDescription>
            Its {lineCount} GL {lineCount === 1 ? "line is" : "lines are"} removed from the PV register
            export and Analytics. This can&apos;t be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={deleteMutation.isPending}
            onClick={(e) => {
              // Keep the dialog open until the server answers.
              e.preventDefault();
              deleteMutation.mutate({ period });
            }}
            className="bg-red-600 text-white hover:bg-red-700"
          >
            {deleteMutation.isPending ? "Deleting…" : "Delete salary"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
