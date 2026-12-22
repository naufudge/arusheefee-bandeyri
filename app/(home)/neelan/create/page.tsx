"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft } from "lucide-react";
import { NeelanForm } from "@/components/neelan/NeelanForm";
import { Skeleton } from "@/components/ui/skeleton";
import { NoAccessCard } from "@/components/shared/PermissionGate";
import { useHasPermission } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/lib/permissions";
import { useTRPC } from "@/lib/trpc";

const CreateNeelanPage = () => {
  const router = useRouter();
  const trpc = useTRPC();
  const hasAccess = useHasPermission(PERMISSIONS.NEELAN_CREATE);
  // The FE comes from Settings → General; the form builds its defaults once.
  const fe = useQuery({ ...trpc.settings.ceaFe.queryOptions(), enabled: hasAccess });

  if (!hasAccess) return <NoAccessCard />;

  return (
    <div className="font-poppins h-full">
      <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
            <Link href="/neelan-register" className="transition hover:text-foreground">
              Register
            </Link>
            <span>/</span>
            <span>New</span>
          </div>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">New Neelan Form</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            NL01: assets submitted for neelan (auction) or disposal through the Ministry of Finance portal.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={router.back}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border bg-background px-3 text-sm font-medium transition hover:bg-muted"
          >
            <ChevronLeft className="size-4" />
            Back
          </button>
        </div>
      </header>

      <div className="mx-auto mt-8 max-w-6xl pb-16">
        {fe.isLoading ? (
          <div className="space-y-4">
            <Skeleton className="h-[120px] w-full rounded-md" />
            <Skeleton className="h-[280px] w-full rounded-md" />
          </div>
        ) : (
          <NeelanForm feDefaults={fe.data} />
        )}
      </div>
    </div>
  );
};

export default CreateNeelanPage;
