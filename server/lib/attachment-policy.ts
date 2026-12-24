import type { Prisma } from "@prisma/client";
import type { Session } from "next-auth";
import { prisma } from "@/lib/prisma";
import { hasPermission, type Permission } from "@/lib/permissions";
import { detectPdfImage } from "@/lib/image-check";
import { BANDEYRI_GSR_FILE_TYPE, CEA_SIGNED_FILE_TYPE, PO_FILE_TYPES } from "@/lib/procurement";
import { PERIOD_FILE_TYPES, RECURRING_FILE_TYPES } from "@/lib/recurring-payment";
import { PeriodFileRefusal, agreementFileRemoved, periodFileAdded, periodFileRemoved } from "./recurring-payment";
import { ASSET_PHOTO_FILE_TYPE } from "@/lib/assets";
import { NEELAN_FE_FILE_TYPE, neelanPhotosLocked } from "@/lib/neelan";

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
// Files whose first upload completes a stage and whose last removal undoes it:
// a CEA's final signed copy, a procurement's Bandeyri GSR approval, and a
// neelan form's FE-signed copy.
const STAGE_TYPES = new Set<string>([CEA_SIGNED_FILE_TYPE, BANDEYRI_GSR_FILE_TYPE, NEELAN_FE_FILE_TYPE]);
// A recurring payment period's invoice, memo and PO: they move its payment
// request (no PO: requested once the required ones are in) and are fixed
// once it's received or paid.
const PERIOD_TYPES = new Set<string>(PERIOD_FILE_TYPES);

export const isKnownAttachmentType = (type: string) =>
  GENERIC_TYPES.has(type) ||
  PO_TYPES.has(type) ||
  STAGE_TYPES.has(type) ||
  PERIOD_TYPES.has(type) ||
  type === RECURRING_FILE_TYPES.agreement ||
  type === ASSET_PHOTO_FILE_TYPE;

/** PO files: kept once the PO is received (the delete route checks). */
export const isPoFileType = (type: string) => PO_TYPES.has(type);

/** Stage files: their add and remove move the record's stage (see below). */
// The agreement is one too: removing the last one clears its end date. So
// are asset photos: their add and remove re-check the neelan form under a lock.
export const isStageFileType = (type: string) =>
  STAGE_TYPES.has(type) ||
  PERIOD_TYPES.has(type) ||
  type === RECURRING_FILE_TYPES.agreement ||
  type === ASSET_PHOTO_FILE_TYPE;

/** Checked strictly: PDF or image only, size-capped, listed per record. */
export const isStrictFileType = (type: string) =>
  PO_TYPES.has(type) ||
  STAGE_TYPES.has(type) ||
  PERIOD_TYPES.has(type) ||
  type === RECURRING_FILE_TYPES.agreement ||
  type === ASSET_PHOTO_FILE_TYPE;

/** Photos only: PNG or JPEG, never a PDF. */
export const isImageOnlyType = (type: string) => type === ASSET_PHOTO_FILE_TYPE;

export const STRICT_FILE_MAX_BYTES = 20 * 1024 * 1024;

const missing = (perm: Permission): Refusal => ({ status: 403, error: `Missing permission: ${perm}` });

const AGREEMENT_OFF: Refusal = {
  status: 409,
  error: "Switch on the agreement for this recurring payment before uploading it.",
};

/**
 * Checks the session may act on a type's attachments for a record. Null
 * when allowed. The record must exist. Budget staff may read a procurement's
 * (or a recurring payment's) files once its payment request is raised (they
 * work from the invoice).
 */
export async function checkAttachmentAccess(
  session: Session,
  type: string,
  referenceId: string | null,
  action: AttachmentAction,
): Promise<Refusal | null> {
  if (GENERIC_TYPES.has(type)) {
    const perm = GENERIC[action];
    return hasPermission(session, perm) ? null : missing(perm);
  }
  if (!isKnownAttachmentType(type)) return { status: 400, error: "Unsupported referenceType" };
  if (!referenceId) return { status: 400, error: "referenceId is required" };

  if (type === RECURRING_FILE_TYPES.agreement) {
    const rp = await prisma.recurringPayment.findUnique({ where: { id: referenceId }, select: { includesAgreement: true } });
    if (!rp) return { status: 404, error: "Recurring payment not found" };
    if (action === "read") {
      if (hasPermission(session, "recurringpayment:read")) return null;
      // It's in the documents of a requested payment's PV (while switched on).
      if (hasPermission(session, "pv:create") && rp.includesAgreement) {
        const requested = await prisma.recurringPaymentPeriod.count({
          where: { recurringPaymentId: referenceId, paymentRequestedAt: { not: null } },
        });
        if (requested > 0) return null;
      }
      return missing("recurringpayment:read");
    }
    if (!hasPermission(session, "recurringpayment:update")) return missing("recurringpayment:update");
    if (action === "upload" && !rp.includesAgreement) return AGREEMENT_OFF;
    return null;
  }

  if (PERIOD_TYPES.has(type)) {
    const period = await prisma.recurringPaymentPeriod.findUnique({
      where: { id: referenceId },
      select: { poRequired: true, paymentRequestedAt: true },
    });
    if (!period) return { status: 404, error: "Payment not found" };
    if (action === "read") {
      if (hasPermission(session, "recurringpayment:read")) return null;
      if (period.paymentRequestedAt && hasPermission(session, "pv:create")) return null;
      return missing("recurringpayment:read");
    }
    if (type === RECURRING_FILE_TYPES.po) {
      if (!hasPermission(session, "recurringpayment:purchase_order")) return missing("recurringpayment:purchase_order");
      if (action === "upload" && !period.poRequired) return { status: 409, error: "This payment doesn't need a PO." };
      return null;
    }
    return hasPermission(session, "recurringpayment:update") ? null : missing("recurringpayment:update");
  }

  if (type === NEELAN_FE_FILE_TYPE) {
    const form = await prisma.neelanForm.findUnique({ where: { id: referenceId }, select: { status: true } });
    if (!form) return { status: 404, error: "Neelan form not found" };
    if (action === "read") return hasPermission(session, "neelan:read") ? null : missing("neelan:read");
    if (!hasPermission(session, "neelan:update")) return missing("neelan:update");
    return neelanFeCopyRefusal(form.status, action);
  }

  if (type === ASSET_PHOTO_FILE_TYPE) {
    const asset = await prisma.asset.findUnique({
      where: { id: referenceId },
      select: { isDeleted: true, neelanItem: { select: { form: { select: { status: true } } } } },
    });
    if (!asset) return { status: 404, error: "Asset not found" };
    const formStatus = asset.neelanItem?.form.status ?? null;
    if (action === "read") {
      if (hasPermission(session, "asset:read")) return null;
      // Shown on its neelan form, and downloaded for the portal from there.
      if (formStatus && hasPermission(session, "neelan:read")) return null;
      return missing("asset:read");
    }
    const viaNeelan = formStatus !== null && hasPermission(session, "neelan:update");
    if (!hasPermission(session, "asset:update") && !viaNeelan) return missing("asset:update");
    return assetPhotoRefusal(asset.isDeleted, formStatus);
  }

  if (type === CEA_SIGNED_FILE_TYPE) {
    const cea = await prisma.capitalExpenditure.findUnique({ where: { id: referenceId }, select: { status: true } });
    if (!cea) return { status: 404, error: "CEA form not found" };
    if (action === "read") return hasPermission(session, "cea:read") ? null : missing("cea:read");
    if (!hasPermission(session, "cea:update")) return missing("cea:update");
    if (action === "upload" && cea.status === "DRAFT") {
      return { status: 409, error: "Sign the CEA form before uploading its signed copy." };
    }
    return null;
  }

  const p = await prisma.procurement.findUnique({ where: { id: referenceId }, select: { poReceivedAt: true } });
  if (!p) return { status: 404, error: "Procurement not found" };

  if (action === "read") {
    if (hasPermission(session, "procurement:read")) return null;
    if (p.poReceivedAt && hasPermission(session, "pv:create")) return null;
    return missing("procurement:read");
  }
  const perm: Permission = type === BANDEYRI_GSR_FILE_TYPE ? "procurement:bandeyri_gsr" : "procurement:purchase_order";
  return hasPermission(session, perm) ? null : missing(perm);
}

// The FE signs the checked form, so its copy comes after checking; once the
// form is sent for neelan it's part of what was sent.
function neelanFeCopyRefusal(status: string, action: AttachmentAction): Refusal | null {
  if (action === "upload" && status !== "PENDING_FE" && status !== "PENDING_SEND") {
    return { status: 409, error: "Upload the FE-signed copy once the form has been checked, before it's sent for neelan." };
  }
  if (action === "delete" && neelanPhotosLocked(status)) {
    return { status: 409, error: "The form has been sent for neelan, so its FE-signed copy is kept." };
  }
  return null;
}

// A disposed asset is read-only, and a sent form's photos are what went to
// the portal.
function assetPhotoRefusal(isDeleted: boolean, formStatus: string | null): Refusal | null {
  if (isDeleted) return { status: 409, error: "This asset has been removed from the register, so its photos are kept." };
  if (formStatus && neelanPhotosLocked(formStatus)) {
    return { status: 409, error: "This asset's neelan form has been sent, so its photos are kept." };
  }
  return null;
}

// Locks the asset's neelan form (if any) and re-checks, inside a photo's
// add or remove. sendForNeelan locks the same row before counting photos.
async function assetPhotoChanged(tx: Prisma.TransactionClient, assetId: string) {
  const asset = await tx.asset.findUnique({
    where: { id: assetId },
    select: { isDeleted: true, neelanItem: { select: { formId: true } } },
  });
  if (!asset) throw new StageFileRefusal({ status: 404, error: "Asset not found" });
  let formStatus: string | null = null;
  if (asset.neelanItem) {
    // A row lock that leaves updatedAt alone: a photo isn't an edit of the form.
    await tx.$queryRaw`SELECT 1 FROM "neelan_forms" WHERE "id" = ${asset.neelanItem.formId} FOR UPDATE`;
    const form = await tx.neelanForm.findUnique({ where: { id: asset.neelanItem.formId }, select: { status: true } });
    formStatus = form?.status ?? null;
  }
  const refusal = assetPhotoRefusal(asset.isDeleted, formStatus);
  if (refusal) throw new StageFileRefusal(refusal);
}

/** Thrown inside a stage file's transaction when the record can't take it. */
export class StageFileRefusal extends Error {
  constructor(readonly refusal: Refusal) {
    super(refusal.error);
  }
}

async function asStageRefusal(run: () => Promise<void>) {
  try {
    await run();
  } catch (e) {
    if (e instanceof PeriodFileRefusal) throw new StageFileRefusal({ status: e.status, error: e.message });
    throw e;
  }
}

/**
 * In the upload's transaction, after the row is created: locks the record,
 * re-checks it can take the file, and with the first file completes the stage
 * (a CEA → COMPLETED; a procurement's Bandeyri GSR approval set), recording
 * the event.
 */
export async function stageFileAdded(
  tx: Prisma.TransactionClient,
  type: string,
  referenceId: string,
  actorId: string,
  label: string,
) {
  if (PERIOD_TYPES.has(type)) return asStageRefusal(() => periodFileAdded(tx, type, referenceId, actorId, label));
  if (type === RECURRING_FILE_TYPES.agreement) {
    // Locked and re-checked: the switch may have gone off since the first
    // check. A row lock, so updatedAt (the edit version) is left alone.
    await tx.$queryRaw`SELECT 1 FROM "recurring_payments" WHERE "id" = ${referenceId} FOR UPDATE`;
    const rp = await tx.recurringPayment.findUnique({ where: { id: referenceId }, select: { includesAgreement: true } });
    if (!rp) throw new StageFileRefusal({ status: 404, error: "Recurring payment not found" });
    if (!rp.includesAgreement) throw new StageFileRefusal(AGREEMENT_OFF);
    return;
  }
  if (type === ASSET_PHOTO_FILE_TYPE) return assetPhotoChanged(tx, referenceId);
  const now = new Date();
  if (type === NEELAN_FE_FILE_TYPE) {
    await tx.neelanForm.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
    const form = await tx.neelanForm.findUnique({ where: { id: referenceId }, select: { status: true } });
    if (!form) throw new StageFileRefusal({ status: 404, error: "Neelan form not found" });
    const refusal = neelanFeCopyRefusal(form.status, "upload");
    if (refusal) throw new StageFileRefusal(refusal);
    const { count } = await tx.neelanForm.updateMany({
      where: { id: referenceId, status: "PENDING_FE" },
      data: { status: "PENDING_SEND", feApprovedAt: now },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "NEELAN_FE_APPROVED", neelanFormId: referenceId, actorId, comment: label },
      });
    }
    return;
  }
  if (type === CEA_SIGNED_FILE_TYPE) {
    // Unconditional, so it always locks; then the status is current.
    await tx.capitalExpenditure.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
    const cea = await tx.capitalExpenditure.findUnique({ where: { id: referenceId }, select: { status: true } });
    if (!cea) throw new StageFileRefusal({ status: 404, error: "CEA form not found" });
    if (cea.status === "DRAFT") {
      throw new StageFileRefusal({ status: 409, error: "Sign the CEA form before uploading its signed copy." });
    }
    const { count } = await tx.capitalExpenditure.updateMany({
      where: { id: referenceId, status: "SIGNED" },
      data: { status: "COMPLETED", completedAt: now },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "CEA_COMPLETED", capitalExpenditureId: referenceId, actorId, comment: label },
      });
    }
    return;
  }
  if (type === BANDEYRI_GSR_FILE_TYPE) {
    await tx.procurement.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
    const { count } = await tx.procurement.updateMany({
      where: { id: referenceId, bandeyriGsrApprovedAt: null },
      data: { bandeyriGsrApprovedAt: now },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "BANDEYRI_GSR_APPROVED", procurementId: referenceId, actorId, comment: label },
      });
    }
  }
}

/**
 * In the delete's transaction, after the row is removed: locks the record
 * and, when no file of the type is left, undoes the stage and records it.
 */
export async function stageFileRemoved(
  tx: Prisma.TransactionClient,
  type: string,
  referenceId: string,
  actorId: string,
  label: string,
) {
  if (PERIOD_TYPES.has(type)) return asStageRefusal(() => periodFileRemoved(tx, referenceId, actorId, label));
  if (type === RECURRING_FILE_TYPES.agreement) return agreementFileRemoved(tx, referenceId);
  if (type === ASSET_PHOTO_FILE_TYPE) return assetPhotoChanged(tx, referenceId);
  const now = new Date();
  if (type === NEELAN_FE_FILE_TYPE) {
    await tx.neelanForm.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
    const form = await tx.neelanForm.findUnique({ where: { id: referenceId }, select: { status: true } });
    if (!form) throw new StageFileRefusal({ status: 404, error: "Neelan form not found" });
    const refusal = neelanFeCopyRefusal(form.status, "delete");
    if (refusal) throw new StageFileRefusal(refusal);
    const left = await tx.attachment.count({ where: { reference_type: type, reference_id: referenceId } });
    if (left > 0) return;
    const { count } = await tx.neelanForm.updateMany({
      where: { id: referenceId, status: "PENDING_SEND" },
      data: { status: "PENDING_FE", feApprovedAt: null },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "NEELAN_FE_COPY_REMOVED", neelanFormId: referenceId, actorId, comment: label },
      });
    }
    return;
  }
  if (type === CEA_SIGNED_FILE_TYPE) {
    await tx.capitalExpenditure.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
  } else {
    await tx.procurement.updateMany({ where: { id: referenceId }, data: { updatedAt: now } });
  }
  const left = await tx.attachment.count({ where: { reference_type: type, reference_id: referenceId } });
  if (left > 0) return;

  if (type === CEA_SIGNED_FILE_TYPE) {
    const { count } = await tx.capitalExpenditure.updateMany({
      where: { id: referenceId, status: "COMPLETED" },
      data: { status: "SIGNED", completedAt: null },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "CEA_SIGNED_COPY_REMOVED", capitalExpenditureId: referenceId, actorId, comment: label },
      });
    }
    return;
  }
  if (type === BANDEYRI_GSR_FILE_TYPE) {
    const { count } = await tx.procurement.updateMany({
      where: { id: referenceId, bandeyriGsrApprovedAt: { not: null } },
      data: { bandeyriGsrApprovedAt: null },
    });
    if (count > 0) {
      await tx.approvalEvent.create({
        data: { kind: "BANDEYRI_GSR_REMOVED", procurementId: referenceId, actorId, comment: label },
      });
    }
  }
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
export function downloadHeaders(mimeType: string, filename: string, referenceType?: string): Headers {
  const type = mimeType.toLowerCase().split(";")[0].trim();
  const ascii = filename.replace(/[^\x20-\x7e]/g, "_").replace(/["\\]/g, "_");
  const headers = new Headers({
    "Content-Type": mimeType,
    "Content-Disposition": `${INLINE_TYPES.has(type) ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    "X-Content-Type-Options": "nosniff",
  });
  // A photo's file never changes under its id, so thumbnails load once.
  if (referenceType === ASSET_PHOTO_FILE_TYPE) headers.set("Cache-Control", "private, max-age=86400");
  return headers;
}
