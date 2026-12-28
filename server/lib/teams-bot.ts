import type { PendingItem } from "./pending";

// The Teams bot: signs in as the bot, opens a chat with a person and posts a
// card. It only sends, so the portal needs no address for Teams to call.

const SERVICE_URL = "https://smba.trafficmanager.net/teams";
const TIMEOUT_MS = 10_000;
/** Links listed on one card; the rest are counted. */
export const MAX_CARD_ITEMS = 10;

export type TeamsConfig = { clientId: string; clientSecret: string; tenantId: string; portalUrl: string };

/**
 * The bot's settings, or the names of those missing. The portal's address must
 * be its public one: messages link to it, and this keeps a local copy from
 * messaging real staff.
 */
export function teamsConfig(): { config: TeamsConfig } | { missing: string[] } {
  const clientId = process.env.TEAMS_BOT_CLIENT_ID?.trim();
  const clientSecret = process.env.TEAMS_BOT_CLIENT_SECRET?.trim();
  const tenantId = process.env.AUTH_MICROSOFT_TENANT_ID?.trim();
  const portalUrl = publicOrigin(process.env.NEXTAUTH_URL);
  const missing = [
    !clientId && "TEAMS_BOT_CLIENT_ID",
    !clientSecret && "TEAMS_BOT_CLIENT_SECRET",
    !tenantId && "AUTH_MICROSOFT_TENANT_ID",
    !portalUrl && "NEXTAUTH_URL (the portal's public https address)",
  ].filter((name): name is string => Boolean(name));
  if (!clientId || !clientSecret || !tenantId || !portalUrl) return { missing };
  return { config: { clientId, clientSecret, tenantId, portalUrl } };
}

function publicOrigin(value: string | undefined): string | null {
  try {
    const url = new URL(value ?? "");
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]";
    return url.protocol === "https:" && !local ? url.origin : null;
  } catch {
    return null;
  }
}

/**
 * Why a message didn't go:
 * - `auth`: the bot's own sign-in was refused, so nobody can be messaged;
 * - `busy`: Teams is down, slow or limiting messages, so try later;
 * - `person`: this person can't be messaged (`message` is stored and shown);
 * - `gone`: the saved chat no longer exists and must be opened again.
 */
export class TeamsError extends Error {
  constructor(
    readonly kind: "auth" | "busy" | "person" | "gone",
    message: string,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

const AUTH_FAILED = "Microsoft refused the bot's sign-in. Its client secret may be wrong or expired.";
const NO_ANSWER = "Teams isn't accepting messages right now. They'll be sent when it does.";
export const NOT_INSTALLED = "Doesn't have the Teams app";
const BLOCKED = "Removed or blocked the Teams app";

let token: { value: string; clientId: string; expiresAt: number } | null = null;

async function call(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new TeamsError("busy", NO_ANSWER);
  }
}

async function botToken(config: TeamsConfig): Promise<string> {
  if (token && token.clientId === config.clientId && Date.now() < token.expiresAt) return token.value;
  const res = await call(`https://login.microsoftonline.com/${config.tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      scope: "https://api.botframework.com/.default",
    }),
  });
  if (res.status === 429 || res.status >= 500) throw busy(res);
  if (!res.ok) {
    console.error(`[teams] bot sign-in ${res.status}`);
    throw new TeamsError("auth", AUTH_FAILED);
  }
  const data = (await res.json()) as { access_token: string; expires_in: number };
  token = { value: data.access_token, clientId: config.clientId, expiresAt: Date.now() + (data.expires_in - 60) * 1000 };
  return token.value;
}

function busy(res: Response): TeamsError {
  const header = res.headers.get("retry-after");
  const seconds = header ? Number(header) : NaN;
  const ms = Number.isFinite(seconds) ? seconds * 1000 : header ? Date.parse(header) - Date.now() : NaN;
  return new TeamsError("busy", NO_ANSWER, ms > 0 ? ms : undefined);
}

async function post(config: TeamsConfig, path: string, body: object, onRefused: (status: number) => TeamsError) {
  const res = await call(`${SERVICE_URL}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${await botToken(config)}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.ok) return (await res.json().catch(() => ({}))) as { id?: string };
  // Status only: the response can repeat the message.
  console.warn(`[teams] ${path.includes("/activities") ? "send" : "open chat"} ${res.status}`);
  if (res.status === 401) {
    token = null;
    throw new TeamsError("auth", AUTH_FAILED);
  }
  // Microsoft lists 412 with 429, 502 and 504 as ones to retry.
  if (res.status === 412 || res.status === 429 || res.status >= 500) throw busy(res);
  throw onRefused(res.status);
}

/** Opens (or finds) the bot's chat with a person. Needs the app installed for them. */
export async function openChat(config: TeamsConfig, azureOid: string): Promise<string> {
  const chat = await post(
    config,
    "/v3/conversations",
    {
      bot: { id: config.clientId },
      members: [{ id: azureOid }],
      isGroup: false,
      tenantId: config.tenantId,
      channelData: { tenant: { id: config.tenantId } },
    },
    (status) => new TeamsError("person", status === 403 ? NOT_INSTALLED : `Teams couldn't open a chat (${status})`),
  );
  if (!chat.id) throw new TeamsError("busy", NO_ANSWER);
  return chat.id;
}

export type TeamsMessage = { summary: string; card: object };

export async function sendMessage(config: TeamsConfig, conversationId: string, message: TeamsMessage): Promise<void> {
  await post(
    config,
    `/v3/conversations/${encodeURIComponent(conversationId)}/activities`,
    {
      type: "message",
      // The text of the pop-up; the card itself isn't shown there.
      summary: message.summary,
      attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", content: message.card }],
    },
    (status) =>
      status === 404
        ? new TeamsError("gone", "The chat no longer exists")
        : new TeamsError("person", status === 403 ? BLOCKED : `Teams refused the message (${status})`),
  );
}

// ---------- Cards ----------

type Run = { text: string; weight?: "Bolder"; isSubtle?: boolean; url?: string };

const clip = (text: string) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > 150 ? `${line.slice(0, 149)}…` : line;
};

// Text runs never read Markdown, so typed names and titles stay plain text.
const line = (runs: Run[], spacing: "Default" | "Small" | "Medium" = "Default") => ({
  type: "RichTextBlock",
  spacing,
  inlines: runs.map(({ text, url, ...style }) => ({
    type: "TextRun",
    text,
    ...style,
    ...(url ? { selectAction: { type: "Action.OpenUrl", url } } : {}),
  })),
});

const card = (body: object[], button: { title: string; url: string }) => ({
  $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
  type: "AdaptiveCard",
  version: "1.4",
  body,
  actions: [{ type: "Action.OpenUrl", ...button }],
});

const heading = (text: string) => ({ type: "TextBlock", text, weight: "Bolder", size: "Medium", wrap: true });

/** One card for everything newly waiting on a person. */
export function pendingMessage(items: PendingItem[], portalUrl: string): TeamsMessage {
  if (items.length === 1) {
    const [it] = items;
    const name = `${it.kind} ${clip(it.ref)}`;
    return {
      summary: `${name} needs: ${it.action.toLowerCase()}`,
      card: card(
        [
          heading(`${it.kind} waiting for you`),
          line([{ text: clip(it.ref), url: portalUrl + it.href }]),
          line([{ text: "Needs: ", isSubtle: true }, { text: it.action }], "Small"),
          ...(it.from ? [line([{ text: "From: ", isSubtle: true }, { text: clip(it.from) }], "Small")] : []),
        ],
        { title: "Open request", url: portalUrl + it.href },
      ),
    };
  }
  const title = `${items.length} requests are waiting for you`;
  const more = items.length - MAX_CARD_ITEMS;
  return {
    summary: title,
    card: card(
      [
        heading(title),
        ...items.slice(0, MAX_CARD_ITEMS).flatMap((it) => [
          line([{ text: `${it.kind} ${clip(it.ref)}`, url: portalUrl + it.href }], "Medium"),
          line([{ text: it.from ? `${it.action}, from ${clip(it.from)}` : it.action, isSubtle: true }], "Small"),
        ]),
        ...(more > 0 ? [line([{ text: `and ${more} more`, isSubtle: true }], "Medium")] : []),
      ],
      { title: "Open Pending Approvals", url: `${portalUrl}/pending-approvals` },
    ),
  };
}

export function testMessage(portalUrl: string): TeamsMessage {
  return {
    summary: "Test message from Arusheefee Bandeyri",
    card: card(
      [
        heading("Teams messages are working"),
        line([{ text: "This is a test from the portal's settings. Requests waiting for you will arrive here." }]),
      ],
      { title: "Open Pending Approvals", url: `${portalUrl}/pending-approvals` },
    ),
  };
}
