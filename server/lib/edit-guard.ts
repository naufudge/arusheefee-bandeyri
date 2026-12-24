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
interface GuardableMany {
  updateMany(args: { where: object; data: { updatedAt: Date } }): PromiseLike<{ count: number }>;
  findMany(args: { where: object; select: { id: true; updatedAt: true } }): PromiseLike<{ id: string; updatedAt: Date }[]>;
}

// Maldives time (UTC+5), as the office reads it.
const clock = (d: Date) =>
  new Date(d.getTime() + 5 * 3600_000).toISOString().replace(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d).*$/, "$3/$2/$1 $4:$5");

const changed = (what: string, at: Date) =>
  new TRPCError({
    code: "CONFLICT",
    message: `This ${what} was changed by someone else at ${clock(at)}, after you opened it. Your edits weren't saved: reload the page to see the latest version, then make your changes again.`,
  });
const gone = (what: string) => new TRPCError({ code: "NOT_FOUND", message: `This ${what} no longer exists.` });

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
  if (!now) throw gone(what);
  throw changed(what, now.updatedAt);
}

/**
 * assertUnchangedSince for a bulk save: one statement checks and locks every
 * row. `rows` must have distinct ids; `where` narrows them all (e.g. active only).
 */
export async function assertAllUnchangedSince(
  delegate: GuardableMany,
  rows: { id: string; loadedAt: Date; what: string }[],
  where: object = {},
): Promise<void> {
  const stamp = new Date();
  const { count } = await delegate.updateMany({
    where: { ...where, OR: rows.map((r) => ({ id: r.id, updatedAt: r.loadedAt })) },
    data: { updatedAt: stamp },
  });
  if (count === rows.length) return;
  // The rows that matched now carry the stamp; the others changed or are gone.
  const now = await delegate.findMany({ where: { ...where, id: { in: rows.map((r) => r.id) } }, select: { id: true, updatedAt: true } });
  const at = new Map(now.map((n) => [n.id, n.updatedAt]));
  for (const r of rows) {
    const u = at.get(r.id);
    if (!u) throw gone(r.what);
    if (u.getTime() !== stamp.getTime()) throw changed(r.what, u);
  }
  throw changed(rows[0].what, stamp);
}
