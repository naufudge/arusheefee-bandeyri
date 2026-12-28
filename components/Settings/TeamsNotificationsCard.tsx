"use client";

import React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Send } from "lucide-react";
import { KindSwitch } from "@/components/procurement/ProcurementDialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { useTRPC } from "@/lib/trpc";

const LABEL = "text-[11px] font-medium uppercase tracking-[0.14em] text-muted-foreground";

/** Teams messages about pending requests: on or off, a test, and any problems. */
export function TeamsNotificationsCard() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const { data, isLoading, error } = useQuery(trpc.settings.teamsNotifications.queryOptions());
  const refresh = () => queryClient.invalidateQueries({ queryKey: trpc.settings.teamsNotifications.queryKey() });

  const toggle = useMutation(
    trpc.settings.setTeamsNotifications.mutationOptions({
      onSuccess: ({ enabled }) => {
        toast({
          title: enabled ? "Teams messages are on" : "Teams messages are off",
          description: enabled ? "People will be messaged about requests waiting for them." : "Nobody will be messaged.",
        });
        refresh();
      },
      onError: (err) => toast({ title: "Could not save", description: err.message }),
    }),
  );
  const test = useMutation(
    trpc.settings.sendTeamsTest.mutationOptions({
      onSuccess: () => {
        toast({ title: "Test message sent", description: "Check your chats in Teams." });
        refresh();
      },
      onError: (err) => toast({ title: "Test message not sent", description: err.message }),
    }),
  );

  const ready = data != null && data.missing.length === 0;

  return (
    <section className="mt-6 max-w-2xl rounded-md border bg-card">
      <header className="flex items-center gap-2 border-b px-5 py-3">
        <BellRing className="size-4 text-muted-foreground" />
        <h2 className="text-sm font-semibold">Teams notifications</h2>
      </header>
      <div className="space-y-4 px-5 py-5">
        <p className="text-sm text-muted-foreground">
          Messages people in Teams when a request starts waiting for them, with a link to it.
        </p>
        {isLoading ? (
          <Skeleton className="h-16 w-full" />
        ) : !data ? (
          <p className="text-sm text-red-600">{error?.message ?? "Couldn't load this setting."}</p>
        ) : (
          <>
            {!ready && (
              <div className="rounded-md border border-dashed px-4 py-3 text-sm">
                <p>The bot isn&apos;t set up on this server yet. Missing from its settings:</p>
                <ul className="mt-1.5 list-disc space-y-0.5 pl-5 font-mono text-xs text-muted-foreground">
                  {data.missing.map((name) => (
                    <li key={name}>{name}</li>
                  ))}
                </ul>
              </div>
            )}
            {/* Still shown when on but no longer set up, so it can be switched off. */}
            {(ready || data.enabled) && (
              <div className="grid">
                <KindSwitch
                  on={data.enabled}
                  onToggle={() => !toggle.isPending && toggle.mutate({ enabled: !data.enabled })}
                  title="Message people about pending requests"
                  text="Sent within about a minute. The first message lists everything already waiting for that person."
                />
              </div>
            )}
            {ready && (
              <button
                type="button"
                onClick={() => test.mutate()}
                disabled={test.isPending}
                className="inline-flex h-9 items-center gap-2 rounded-md border bg-background px-4 text-sm font-medium transition hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Send className="size-4" />
                {test.isPending ? "Sending…" : "Send me a test message"}
              </button>
            )}
            {data.error && (
              <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300">
                {data.error}
              </p>
            )}
            {ready && data.unreachable.length > 0 && (
              <div className="grid gap-1.5">
                <span className={LABEL}>Can&apos;t be messaged</span>
                <ul className="divide-y rounded-md border text-sm">
                  {data.unreachable.map((p) => (
                    <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 px-3 py-2">
                      <span>{p.name}</span>
                      <span className="text-xs text-muted-foreground">{p.reason}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs text-muted-foreground">
                  They have requests waiting. The portal tries again every hour.
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
