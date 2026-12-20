"use client";

import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft } from "lucide-react";

/** Breadcrumb, title and Back, like the other modules' pages. */
export function SalaryPageHeader({
  crumbs,
  title,
  subtitle,
  actions,
}: {
  crumbs: { label: string; href?: string }[];
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const router = useRouter();
  return (
    <header className="flex flex-col gap-4 border-b pb-6 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
          <Link href="/salary-register" className="transition hover:text-foreground">
            Salary
          </Link>
          {crumbs.map((c) => (
            <React.Fragment key={c.label}>
              <span aria-hidden>/</span>
              {c.href ? (
                <Link href={c.href} className="transition hover:text-foreground">
                  {c.label}
                </Link>
              ) : (
                <span aria-current="page">{c.label}</span>
              )}
            </React.Fragment>
          ))}
        </nav>
        <h1 className="mt-1 text-3xl font-semibold tracking-tight">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted-foreground">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
        {actions}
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
  );
}
