import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { hasPermission, type Permission } from "@/lib/permissions";
import { detectPdfImage } from "@/lib/image-check";
import { PO_FILE_TYPES } from "@/lib/procurement";

// Who may read, upload and delete each reference type's attachments
// (app/api/attachment). Types not listed (signatures, …) have their own
// routes and are refused there.

export type AttachmentAction = "read" | "upload" | "delete";

/** A refusal to send back: the HTTP status and message. */
export type Refusal = { status: number; error: string };

// The original types: the generic attachment permissions, nothing more.
const GENERIC: Record<AttachmentAction, Permission> = {
  read: "attachment:read",
  upload: "attachment:upload",
  delete: "attachment:delete",
};
const GENERIC_TYPES = new Set(["pv", "petty_cash", "price_evaluation"]);

// A procurement's PO and invoices: managed under its purchase order.
const PO_TYPES = new Set<string>([PO_FILE_TYPES.po, PO_FILE_TYPES.invoice]);

export const isKnownAttachmentType = (type: string) => GENERIC_TYPES.has(type) || PO_TYPES.has(type);

/** PO files are checked strictly: PDF or image only, size-capped, listed per procurement. */
export const isPoFileType = (type: string) => PO_TYPES.has(type);

export const PO_FILE_MAX_BYTES = 20 * 1024 * 1024;

/**
 * Checks the session may act on a type's attachments for a record. Null
 * when allowed. For PO files the procurement must exist; Budget staff may read
 * them once the PO is received (they work from the invoice).
 */
export async function checkAttachmentAccess(
  session: Session,
  type: string,
  referenceId: string | null,
  action: AttachmentAction,
): Promise<Refusal | null> {
  if (GENERIC_TYPES.has(type)) {
    const perm = GENERIC[action];
    return hasPermission(session, perm) ? null : { status: 403, error: `Missing permission: ${perm}` };
  }
  if (!PO_TYPES.has(type)) return { status: 400, error: "Unsupported referenceType" };
  if (!referenceId) return { status: 400, error: "referenceId is required" };

  const p = await prisma.procurement.findUnique({ where: { id: referenceId }, select: { poReceivedAt: true } });
  if (!p) return { status: 404, error: "Procurement not found" };

  if (action === "read") {
    if (hasPermission(session, "procurement:read")) return null;
    if (p.poReceivedAt && hasPermission(session, "pv:create")) return null;
    return { status: 403, error: "Missing permission: procurement:read" };
  }
  if (!hasPermission(session, "procurement:purchase_order")) {
    return { status: 403, error: "Missing permission: procurement:purchase_order" };
  }
  return null;
}

/** The file's real type from its first bytes: PDF, PNG or JPEG, else null. */
export function sniffFileType(bytes: Uint8Array): "application/pdf" | "image/png" | "image/jpeg" | null {
  // "%PDF-"
  if (bytes.length >= 5 && [0x25, 0x50, 0x44, 0x46, 0x2d].every((b, i) => bytes[i] === b)) {
    return "application/pdf";
  }
  return detectPdfImage(bytes);
}

// Types a browser may render in the page; anything else downloads, so an
// uploaded HTML or SVG file can't run script on this site.
const INLINE_TYPES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/avif",
]);

/** Download headers: inline only for safe types, never sniffed, any filename. */
export function downloadHeaders(mimeType: string, filename: string): Headers {
  const type = mimeType.toLowerCase().split(";")[0].trim();
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  return new Headers({
    "Content-Type": mimeType,
    "Content-Disposition": `${INLINE_TYPES.has(type) ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "X-Content-Type-Options": "nosniff",
  });
}
