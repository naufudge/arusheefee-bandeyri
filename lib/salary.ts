import { MONTH_NAMES } from "@/lib/fiyes";

export { MONTH_NAMES };

/** A salary month, e.g. { year: 2026, month: 12 }. */
export type SalaryMonth = { year: number; month: number };

/** "2026-12" */
export const salaryPeriodKey = ({ year, month }: SalaryMonth) =>
  `${year}-${String(month).padStart(2, "0")}`;

/** The month a salary date pays for: the date's own (UTC) month. */
export const salaryPeriodOf = (date: Date) =>
  salaryPeriodKey({ year: date.getUTCFullYear(), month: date.getUTCMonth() + 1 });

export function parseSalaryPeriod(period: string): SalaryMonth | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(period);
  return m ? { year: Number(m[1]), month: Number(m[2]) } : null;
}

/** "December 2026" */
export const salaryMonthLabel = ({ year, month }: SalaryMonth) =>
  `${MONTH_NAMES[month - 1]} ${year}`;

/** "December 2026", or the raw key if it isn't a month. */
export function salaryPeriodLabel(period: string): string {
  const p = parseSalaryPeriod(period);
  return p ? salaryMonthLabel(p) : period;
}

/** First and last day of the month, at UTC midnight. */
export function salaryMonthRange({ year, month }: SalaryMonth) {
  return {
    first: new Date(Date.UTC(year, month - 1, 1)),
    last: new Date(Date.UTC(year, month, 0)),
  };
}

/** Whether the month has begun, so its salary can be recorded. */
export function salaryMonthStarted({ year, month }: SalaryMonth, now = new Date()) {
  const y = now.getUTCFullYear();
  return year < y || (year === y && month <= now.getUTCMonth() + 1);
}

/** The month before or after, e.g. for "‹ November" / "January ›". */
export function shiftSalaryMonth({ year, month }: SalaryMonth, by: number): SalaryMonth {
  const index = year * 12 + (month - 1) + by;
  return { year: Math.floor(index / 12), month: (index % 12) + 1 };
}
