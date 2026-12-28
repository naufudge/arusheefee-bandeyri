import type { PrismaClient } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { listPending, type PendingItem } from "./pending";
import {
  TeamsError,
  openChat,
  pendingMessage,
  sendMessage,
  teamsConfig,
  testMessage,
  type TeamsConfig,
  type TeamsMessage,
} from "./teams-bot";

// Messages people in Teams when a request starts waiting on them. A check
// every minute compares what's pending with what was already sent, so no
// approval depends on Teams and anything unsent goes out on a later check.
// Single server only, like lib/sharepoint.ts: two would send twice.

export const TEAMS_ENABLED_KEY = "teams_notifications";
const TEAMS_ERROR_KEY = "teams_notifications_error";

const CHECK_EVERY_MS = 60_000;
/** How long before trying someone who couldn't be messaged again. */
const RETRY_PERSON_MS = 60 * 60_000;
const MAX_WAIT_MS = 15 * 60_000;

async function setError(db: PrismaClient, message: string) {
  await db.appSetting.upsert({
    where: { key: TEAMS_ERROR_KEY },
    create: { key: TEAMS_ERROR_KEY, value: message },
    update: { value: message },
  });
}

const clearError = (db: PrismaClient) => db.appSetting.deleteMany({ where: { key: TEAMS_ERROR_KEY } });

/** Sends to one person, opening the chat first if needed. Throws TeamsError. */
async function deliver(db: PrismaClient, config: TeamsConfig, staff: { id: string; azureOid: string }, message: TeamsMessage) {
  const saved = await db.teamsRecipient.findUnique({ where: { staffId: staff.id } });
  let conversationId = saved?.conversationId ?? null;
  const save = (data: { conversationId?: string | null; error: string | null; failedAt: Date | null }) =>
    db.teamsRecipient.upsert({ where: { staffId: staff.id }, create: { staffId: staff.id, ...data }, update: data });

  try {
    if (conversationId) {
      try {
        await sendMessage(config, conversationId, message);
      } catch (e) {
        if (!(e instanceof TeamsError && e.kind === "gone")) throw e;
        conversationId = null;
      }
    }
    if (!conversationId) {
      conversationId = await openChat(config, staff.azureOid);
      // Kept even if the send fails, so a retry doesn't open it again.
      await save({ conversationId, error: null, failedAt: null });
      await sendMessage(config, conversationId, message);
    } else if (saved?.error) {
      await save({ error: null, failedAt: null });
    }
  } catch (e) {
    if (e instanceof TeamsError && (e.kind === "person" || e.kind === "gone")) {
      await save({ error: e.message, failedAt: new Date() });
    }
    throw e;
  }
}

/**
 * One check. Returns how long Teams asked to wait before the next, if it did.
 */
export async function checkTeamsNotifications(db: PrismaClient = prisma): Promise<{ waitMs?: number }> {
  const setup = teamsConfig();
  if ("missing" in setup) return {};
  const settings = await db.appSetting.findMany({ where: { key: { in: [TEAMS_ENABLED_KEY, TEAMS_ERROR_KEY] } } });
  const setting = (key: string) => settings.find((s) => s.key === key)?.value;
  if (setting(TEAMS_ENABLED_KEY) !== "on") return {};
  let hadError = Boolean(setting(TEAMS_ERROR_KEY));

  const items = await listPending(db);
  const people = await db.staff.findMany({
    where: { id: { in: [...new Set(items.map((i) => i.staffId))] }, isActive: true, azureOid: { not: null } },
    select: { id: true, azureOid: true, teamsRecipient: { select: { failedAt: true } } },
  });
  const byStaff = new Map(people.map((p) => [p.id, new Map<string, PendingItem>()]));
  for (const i of items) byStaff.get(i.staffId)?.set(i.key, i);

  // Forget what no longer waits, so a request that comes back is sent again.
  const rows = await db.teamsNotification.findMany({ select: { id: true, staffId: true, itemKey: true, sentAt: true } });
  const stale = rows.filter((r) => !byStaff.get(r.staffId)?.has(r.itemKey)).map((r) => r.id);
  if (stale.length) await db.teamsNotification.deleteMany({ where: { id: { in: stale } } });
  const sent = new Set(rows.filter((r) => r.sentAt).map((r) => `${r.staffId} ${r.itemKey}`));
  const known = new Set(rows.map((r) => `${r.staffId} ${r.itemKey}`));
  const fresh = [...byStaff].flatMap(([staffId, own]) =>
    [...own.keys()].filter((itemKey) => !known.has(`${staffId} ${itemKey}`)).map((itemKey) => ({ staffId, itemKey })),
  );
  if (fresh.length) await db.teamsNotification.createMany({ data: fresh, skipDuplicates: true });

  for (const p of people) {
    const unsent = [...(byStaff.get(p.id)?.values() ?? [])].filter((i) => !sent.has(`${p.id} ${i.key}`));
    const failedAt = p.teamsRecipient?.failedAt;
    if (unsent.length === 0 || (failedAt && Date.now() - failedAt.getTime() < RETRY_PERSON_MS)) continue;
    try {
      await deliver(db, setup.config, { id: p.id, azureOid: p.azureOid! }, pendingMessage(unsent, setup.config.portalUrl));
      await db.teamsNotification.updateMany({
        where: { staffId: p.id, itemKey: { in: unsent.map((i) => i.key) } },
        data: { sentAt: new Date() },
      });
      if (hadError) await clearError(db);
      hadError = false;
    } catch (e) {
      if (!(e instanceof TeamsError)) throw e;
      if (e.kind === "person" || e.kind === "gone") continue;
      // Nobody can be messaged: stop, and leave the rest for the next check.
      if (setting(TEAMS_ERROR_KEY) !== e.message) await setError(db, e.message);
      return { waitMs: e.retryAfterMs };
    }
  }
  return {};
}

/** Settings → General: the bot's state, and who it can't reach. Never any values. */
export async function teamsStatus(db: PrismaClient) {
  const setup = teamsConfig();
  const [settings, failed, items] = await Promise.all([
    db.appSetting.findMany({ where: { key: { in: [TEAMS_ENABLED_KEY, TEAMS_ERROR_KEY] } } }),
    db.teamsRecipient.findMany({
      where: { error: { not: null }, staff: { isActive: true, teamsNotifications: { some: { sentAt: null } } } },
      select: { error: true, staff: { select: { id: true, name: true } } },
    }),
    listPending(db),
  ]);
  const setting = (key: string) => settings.find((s) => s.key === key)?.value ?? null;
  const unlinked = await db.staff.findMany({
    where: { id: { in: [...new Set(items.map((i) => i.staffId))] }, isActive: true, azureOid: null },
    select: { id: true, name: true },
  });
  return {
    missing: "missing" in setup ? setup.missing : [],
    enabled: setting(TEAMS_ENABLED_KEY) === "on",
    error: setting(TEAMS_ERROR_KEY),
    unreachable: [
      ...failed.map((f) => ({ id: f.staff.id, name: f.staff.name, reason: f.error ?? "" })),
      ...unlinked.map((s) => ({ ...s, reason: "Hasn't signed in with a Microsoft account" })),
    ].sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** Sends the signed-in user a test, whether or not messages are switched on. */
export async function sendTeamsTest(db: PrismaClient, staffId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
  const setup = teamsConfig();
  if ("missing" in setup) return { ok: false, reason: `The bot isn't set up yet. Missing: ${setup.missing.join(", ")}.` };
  const staff = await db.staff.findUnique({ where: { id: staffId }, select: { id: true, azureOid: true } });
  if (!staff?.azureOid) return { ok: false, reason: "Your staff record isn't linked to a Microsoft account. Sign out and back in, then try again." };
  try {
    await deliver(db, setup.config, { id: staff.id, azureOid: staff.azureOid }, testMessage(setup.config.portalUrl));
    await clearError(db);
    return { ok: true };
  } catch (e) {
    if (!(e instanceof TeamsError)) throw e;
    return { ok: false, reason: e.kind === "person" ? `Teams couldn't message you: ${e.message.toLowerCase()}.` : e.message };
  }
}

/** Starts the checks with the server (instrumentation.ts), if the bot is set up. */
export function startTeamsNotifications() {
  const started = globalThis as unknown as { teamsNotifications?: boolean };
  if (started.teamsNotifications || "missing" in teamsConfig()) return;
  started.teamsNotifications = true;
  // Each check is timed from the end of the last, so they never overlap.
  const next = (ms: number) =>
    setTimeout(async () => {
      let waitMs = 0;
      try {
        waitMs = (await checkTeamsNotifications()).waitMs ?? 0;
      } catch (e) {
        console.error("[teams] check failed:", e instanceof Error ? e.message : e);
      }
      next(Math.min(Math.max(CHECK_EVERY_MS, waitMs), MAX_WAIT_MS));
    }, ms);
  next(10_000);
}
