"use client";

import * as React from "react";
import { Check, ChevronsUpDown, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export type GlAccountOption = { code: number; name: string };

interface GlAccountFilterProps {
  accounts: GlAccountOption[];
  /** Picked codes. Empty means every account. */
  value: number[];
  onValueChange: (codes: number[]) => void;
  disabled?: boolean;
}

/**
 * Multi-select of GL accounts, built like SearchableSelect: type to filter,
 * arrows to move, Enter to tick. Nothing ticked means all accounts, so a
 * new year never opens with a stale pick hiding its data.
 */
export function GlAccountFilter({
  accounts,
  value,
  onValueChange,
  disabled,
}: GlAccountFilterProps) {
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const listRef = React.useRef<HTMLUListElement>(null);
  const listId = React.useId();
  const picked = React.useMemo(() => new Set(value), [value]);

  const filtered = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return accounts;
    return accounts.filter((a) =>
      `${a.code} ${a.name}`.toLowerCase().includes(q),
    );
  }, [accounts, query]);

  const only = value.length === 1 ? accounts.find((a) => a.code === value[0]) : undefined;

  function handleOpenChange(next: boolean) {
    if (next) {
      setQuery("");
      setActive(0);
    }
    setOpen(next);
  }

  function toggle(code: number) {
    onValueChange(
      picked.has(code) ? value.filter((c) => c !== code) : [...value, code],
    );
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const option = filtered[active];
      if (option) toggle(option.code);
    }
  }

  // Keep the keyboard-highlighted row in view while arrowing.
  React.useEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  return (
    <Popover open={open} onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-label="GL accounts"
          disabled={disabled}
          className="inline-flex h-9 w-full min-w-[200px] items-center justify-between gap-2 rounded-md border bg-background px-3 text-left text-sm font-medium transition hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 sm:w-[260px]"
        >
          <span className="flex-1 truncate">
            {value.length === 0 ? (
              "All accounts"
            ) : only ? (
              <>
                <span className="font-mono tabular-nums">{only.code}</span>
                <span className="font-normal text-muted-foreground"> · {only.name}</span>
              </>
            ) : value.length === 1 ? (
              <span className="font-mono tabular-nums">{value[0]}</span>
            ) : (
              `${value.length} accounts`
            )}
          </span>
          <ChevronsUpDown className="size-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" sideOffset={4} className="w-[340px] p-0">
        <div className="relative border-b">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Search code or name…"
            aria-label="Search GL accounts"
            className="w-full bg-transparent py-2 pl-8 pr-3 text-sm outline-none placeholder:text-muted-foreground"
          />
        </div>

        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-multiselectable="true"
          className="max-h-72 overflow-auto py-1 text-sm"
        >
          {accounts.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              No accounts have spending in this view
            </li>
          ) : filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              No matches for &quot;{query}&quot;
            </li>
          ) : (
            filtered.map((account, i) => {
              const isPicked = picked.has(account.code);
              return (
                <li
                  key={account.code}
                  role="option"
                  aria-selected={isPicked}
                  data-index={i}
                  onMouseEnter={() => setActive(i)}
                  // Keep focus in the search box so arrows + Enter keep working.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(account.code)}
                  className={cn(
                    "flex cursor-pointer items-center gap-2.5 px-3 py-2",
                    i === active && "bg-muted",
                  )}
                >
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-[4px] border",
                      isPicked
                        ? "border-foreground bg-foreground text-background"
                        : "border-input",
                    )}
                  >
                    {isPicked && <Check className="size-3" strokeWidth={3} />}
                  </span>
                  <span className="truncate">
                    <span className="font-mono tabular-nums">{account.code}</span>
                    <span className="text-muted-foreground"> · {account.name}</span>
                  </span>
                </li>
              );
            })
          )}
        </ul>

        <div className="flex items-center justify-between gap-2 border-t px-2 py-1.5">
          <button
            type="button"
            disabled={!query.trim() || filtered.length === 0}
            onClick={() =>
              onValueChange([
                ...value,
                ...filtered.map((a) => a.code).filter((c) => !picked.has(c)),
              ])
            }
            className="rounded px-2 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            Tick matches
          </button>
          <button
            type="button"
            disabled={value.length === 0}
            onClick={() => onValueChange([])}
            className="rounded px-2 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
          >
            Show all accounts
          </button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
