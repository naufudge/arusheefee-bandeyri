import type { PVStatus } from "@prisma/client";

// Parking & clearing: what's recorded on a PV after it's approved. Shared by
// the server, the window and the register so they agree on the rules.

type Numbered = { documentNum?: string | null };

/** Parking and clearing details are entered once a PV is approved. */
export const canTrack = (status: PVStatus) => status === "APPROVED" || status === "POSTED";

export const hasDocumentNum = (invoice: Numbered) => Boolean(invoice.documentNum?.trim());

export const missingDocumentNums = (invoices: Numbered[]) => invoices.filter((i) => !hasDocumentNum(i)).length;

/** Parked with a number on every invoice: what posting needs. */
export const readyToPost = (pv: { parkedDate: Date | string | null; invoices: Numbered[] }) =>
  pv.parkedDate !== null && missingDocumentNums(pv.invoices) === 0;

/** Approved, and still to be parked. */
export const isToPark = (pv: { status: PVStatus; parkedDate: Date | string | null; invoices: Numbered[] }) =>
  pv.status === "APPROVED" && !readyToPost(pv);

/** "yyyy-mm-dd" in Maldives time, whichever way the date was stored. */
export const maldivesDay = (d: Date | string) => new Date(new Date(d).getTime() + 5 * 3600_000).toISOString().slice(0, 10);
