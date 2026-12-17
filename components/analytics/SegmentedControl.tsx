"use client";

import { cn } from "@/lib/utils";

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly T[];
  labels: Record<T, string>;
  value: T;
  onValueChange: (value: T) => void;
}

/** A row of mutually exclusive filter buttons. */
export function SegmentedControl<T extends string>({
  label,
  options,
  labels,
  value,
  onValueChange,
}: SegmentedControlProps<T>) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-xs uppercase tracking-wider text-muted-foreground">
        {label}
      </span>
      <div
        role="group"
        aria-label={label}
        className="inline-flex h-9 items-center rounded-md border bg-background p-0.5"
      >
        {options.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={option === value}
            onClick={() => onValueChange(option)}
            className={cn(
              "h-full rounded-[5px] px-3 text-sm font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              option === value
                ? "bg-foreground text-background"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {labels[option]}
          </button>
        ))}
      </div>
    </div>
  );
}
