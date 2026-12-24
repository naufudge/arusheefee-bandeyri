import { z } from "zod";
import { TRPCError } from "@trpc/server";

// Stale-save guard: an edit form sends the record's updatedAt as it was when
// the form opened, and the save is refused if the record has changed since.
// Otherwise a form left open for hours silently overwrites newer changes.

/** The record's updatedAt when the edit form loaded it. Every update schema takes it. */
export const loadedAtSchema = z.union([z.string(), z.date()]).pipe(z.coerce.date());

// Any Prisma model delegate (or transaction delegate). Method syntax keeps
// the parameter check bivariant, so every model's delegate fits.
interface Guardable {
  updateMany(args: { where: object; data: { updatedAt: Date } }): PromiseLike<{ count: number }>;
  findFirst(args: { where: object; select: { updatedAt: true } }): PromiseLike<{ updatedAt: Date } | null>;
}

// Maldives time (UTC+5), as the office reads it.
const clock = (d: Date) =>
  new Date(d.getTime() + 5 * 3600_000).toISOString().replace(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d).*$/, "$3/$2/$1 $4:$5");

/**
 * Call first inside the save's transaction. Bumps updatedAt only if it still
 * equals `loadedAt`, which also locks the row until the transaction ends;
 * otherwise throws CONFLICT saying when it was changed.
 */
export async function assertUnchangedSince(
  delegate: Guardable,
  where: object,
  loadedAt: Date,
  what: string,
): Promise<void> {
  const { count } = await delegate.updateMany({ where: { ...where, updatedAt: loadedAt }, data: { updatedAt: new Date() } });
  if (count > 0) return;
  const now = await delegate.findFirst({ where, select: { updatedAt: true } });
  if (!now) throw new TRPCError({ code: "NOT_FOUND", message: `This ${what} no longer exists.` });
  throw new TRPCError({
    code: "CONFLICT",
    message: `This ${what} was changed by someone else at ${clock(now.updatedAt)}, after you opened it. Your edits weren't saved: reload the page to see the latest version, then make your changes again.`,
  });
}
