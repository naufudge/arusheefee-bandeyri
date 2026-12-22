import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { deleteFile, getFileStream } from "@/lib/sharepoint";
import {
  checkAttachmentAccess,
  downloadHeaders,
  isKnownAttachmentType,
  isPoFileType,
  isStageFileType,
  StageFileRefusal,
  stageFileRemoved,
} from "@/server/lib/attachment-policy";
import { docsSourceFromParams, sourceAllowsAttachment } from "@/server/lib/procurement";

// The reference types this route serves are those in
// server/lib/attachment-policy.ts. Rows of any other type (signatures, …)
// are reported as not found.

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const attachment = await prisma.attachment.findUnique({
    where: { id: numericId },
  });
  if (
    !attachment ||
    !attachment.sharepointFileName ||
    !isKnownAttachmentType(attachment.reference_type)
  ) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const refusal = await checkAttachmentAccess(session, attachment.reference_type, attachment.reference_id, "read");
  // Opened as a PV's (or payment request's) reference document (?pv=, …):
  // their reader may open those (sourceAllowsAttachment).
  const source = refusal ? docsSourceFromParams(request.nextUrl.searchParams) : null;
  const viaDocs = !!source && (await sourceAllowsAttachment(prisma, session, source, attachment));
  if (refusal && !viaDocs) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  try {
    const stream = await getFileStream(attachment.sharepointFileName);
    const headers = downloadHeaders(
      attachment.mimeType ?? stream.contentType,
      attachment.originalName ?? attachment.sharepointFileName,
      attachment.reference_type,
    );
    if (stream.contentLength) headers.set("Content-Length", stream.contentLength);
    return new Response(stream.body, { headers });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Download failed";
    // 424, not 502: Cloudflare swaps a 502 for its own page, hiding the reason.
    return NextResponse.json(
      { error: "Failed to fetch file", detail: message },
      { status: 424 },
    );
  }
}

export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const numericId = Number(id);
  if (!Number.isInteger(numericId)) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const attachment = await prisma.attachment.findUnique({
    where: { id: numericId },
  });
  if (!attachment || !isKnownAttachmentType(attachment.reference_type)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  // Generic attachments aren't tied to the parent record's workflow lock:
  // they're evidence, managed separately from voucher data.
  const refusal = await checkAttachmentAccess(session, attachment.reference_type, attachment.reference_id, "delete");
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  // A PO file goes only while the PO isn't received (receiving needs them).
  // Locking the procurement row means a receipt can't commit in between.
  if (isPoFileType(attachment.reference_type)) {
    const removed = await prisma.$transaction(async (tx) => {
      const { count } = await tx.procurement.updateMany({
        where: { id: attachment.reference_id, poReceivedAt: null },
        data: { updatedAt: new Date() },
      });
      if (count === 0) return false;
      await tx.attachment.delete({ where: { id: numericId } });
      return true;
    });
    if (!removed) {
      return NextResponse.json(
        { error: "The purchase order has been received, so its files are kept. Undo the receipt to remove one." },
        { status: 409 },
      );
    }
    // After commit; a file left behind in SharePoint is harmless.
    if (attachment.sharepointFileName) {
      await deleteFile(attachment.sharepointFileName).catch((err) =>
        console.error("[attachment DELETE] SharePoint delete failed:", err instanceof Error ? err.message : err),
      );
    }
    return NextResponse.json({ success: true });
  }

  // A stage file: removing the last one undoes the stage (a CEA back to
  // signed, a procurement's Bandeyri GSR approval cleared, a recurring
  // payment's automatic request withdrawn) in the same write. A record whose
  // files are fixed refuses, and the row stays.
  if (isStageFileType(attachment.reference_type)) {
    try {
      await prisma.$transaction(async (tx) => {
        await tx.attachment.delete({ where: { id: numericId } });
        await stageFileRemoved(
          tx,
          attachment.reference_type,
          attachment.reference_id,
          session.user.id,
          attachment.description || attachment.originalName || "a file",
        );
      });
    } catch (err) {
      if (err instanceof StageFileRefusal) {
        return NextResponse.json({ error: err.refusal.error }, { status: err.refusal.status });
      }
      throw err;
    }
    if (attachment.sharepointFileName) {
      await deleteFile(attachment.sharepointFileName).catch((err) =>
        console.error("[attachment DELETE] SharePoint delete failed:", err instanceof Error ? err.message : err),
      );
    }
    return NextResponse.json({ success: true });
  }

  // Try SharePoint first; if it fails, log but still delete the row so we
  // don't end up with a DB row whose file the user can't reach. An orphan
  // file in SharePoint is the lesser evil.
  if (attachment.sharepointFileName) {
    try {
      await deleteFile(attachment.sharepointFileName);
    } catch (err) {
      console.error(
        "[attachment DELETE] SharePoint delete failed, removing DB row anyway:",
        err instanceof Error ? err.message : err,
      );
    }
  }

  await prisma.attachment.delete({ where: { id: numericId } });
  return NextResponse.json({ success: true });
}
