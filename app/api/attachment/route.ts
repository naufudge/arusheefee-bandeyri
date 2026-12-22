import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import {
  buildSharePointFileName,
  deleteFile,
  uploadFile,
} from "@/lib/sharepoint";
import {
  STRICT_FILE_MAX_BYTES,
  StageFileRefusal,
  checkAttachmentAccess,
  isImageOnlyType,
  isStageFileType,
  isStrictFileType,
  sniffFileType,
  stageFileAdded,
} from "@/server/lib/attachment-policy";
import { docsSourceFromParams, sourceAllowsAttachment } from "@/server/lib/procurement";
import { makeSetsIfReady } from "@/server/lib/asset-creation-sets";
import { BANDEYRI_GSR_FILE_TYPE } from "@/lib/procurement";

// Which reference types this route serves, and who may use them, is in
// server/lib/attachment-policy.ts. Anything else (signatures, …) has its
// own route, so it's refused here rather than left unchecked.

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Metadata travels as URL query params; the file is the raw request body.
  // Going this route (rather than multipart/form-data) sidesteps Next.js's
  // request.formData() multipart parser, which fails on bodies > ~4 MB.
  const { searchParams } = new URL(request.url);
  const referenceType = searchParams.get("referenceType");
  const referenceId = searchParams.get("referenceId");
  const description = searchParams.get("description");
  const originalName = searchParams.get("filename");

  if (!referenceType?.trim()) {
    return NextResponse.json({ error: "referenceType is required" }, { status: 400 });
  }
  if (!referenceId?.trim()) {
    return NextResponse.json({ error: "referenceId is required" }, { status: 400 });
  }
  if (!description?.trim()) {
    return NextResponse.json({ error: "description is required" }, { status: 400 });
  }
  if (!originalName?.trim()) {
    return NextResponse.json({ error: "filename is required" }, { status: 400 });
  }

  const refusal = await checkAttachmentAccess(session, referenceType, referenceId, "upload");
  if (refusal) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  const strict = isStrictFileType(referenceType);
  const tooBig = { error: "The file is too large (20 MB at most)." };
  // Refuse an oversized file before reading it.
  if (strict && Number(request.headers.get("content-length") ?? 0) > STRICT_FILE_MAX_BYTES) {
    return NextResponse.json(tooBig, { status: 413 });
  }

  let mimeType = request.headers.get("content-type") ?? "application/octet-stream";

  let buffer: ArrayBuffer;
  try {
    buffer = await request.arrayBuffer();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[attachment POST] arrayBuffer() threw:", err);
    return NextResponse.json(
      { error: "Could not read request body", detail: message },
      { status: 400 },
    );
  }
  if (buffer.byteLength === 0) {
    return NextResponse.json({ error: "Empty file body" }, { status: 400 });
  }
  if (strict) {
    if (buffer.byteLength > STRICT_FILE_MAX_BYTES) return NextResponse.json(tooBig, { status: 413 });
    // The real type from the bytes, not the browser's say-so.
    const sniffed = sniffFileType(new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16)));
    if (!sniffed) {
      return NextResponse.json({ error: "Upload a PDF, PNG or JPEG file." }, { status: 415 });
    }
    if (isImageOnlyType(referenceType) && sniffed === "application/pdf") {
      return NextResponse.json({ error: "Upload a PNG or JPEG photo." }, { status: 415 });
    }
    mimeType = sniffed;
  }

  const sharepointFileName = buildSharePointFileName({
    referenceType,
    referenceId,
    originalName,
  });

  try {
    const result = await uploadFile(
      { buffer, mimeType },
      { name: sharepointFileName },
    );

    const data = {
      description,
      mimeType: mimeType || null,
      originalName,
      sharepointFileName,
      sharepointUrl: result.webUrl,
      createdById: session.user.id,
      reference_id: referenceId,
      reference_type: referenceType,
    };
    // A stage file moves its record's stage in the same transaction.
    const attachment = isStageFileType(referenceType)
      ? await prisma.$transaction(async (tx) => {
          const row = await tx.attachment.create({ data });
          await stageFileAdded(tx, referenceType, referenceId, session.user.id, description);
          return row;
        })
      : await prisma.attachment.create({ data });

    // After the upload, not part of it: an asset purchase's draft forms may
    // have been waiting for this approval.
    const assetForms =
      referenceType === BANDEYRI_GSR_FILE_TYPE ? await makeSetsIfReady(prisma, referenceId) : 0;

    return NextResponse.json({ attachment, assetForms }, { status: 201 });
  } catch (err) {
    if (err instanceof StageFileRefusal) {
      // The record changed after the first check; drop the uploaded file.
      await deleteFile(sharepointFileName).catch(() => undefined);
      return NextResponse.json({ error: err.refusal.error }, { status: err.refusal.status });
    }
    const message = err instanceof Error ? err.message : "Upload failed";
    return NextResponse.json(
      { error: "An error occurred uploading file", detail: message },
      { status: 500 },
    );
  }
}

export async function GET(request: NextRequest) {
  const session = await auth();
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const referenceType = searchParams.get("referenceType");
  const referenceId = searchParams.get("referenceId");

  if (!referenceType) {
    return NextResponse.json({ error: "Unsupported referenceType" }, { status: 400 });
  }
  // PO files are only ever listed per procurement (checked in the policy).
  const refusal = await checkAttachmentAccess(session, referenceType, referenceId, "read");
  // Through a PV's (or payment request's) reference documents (?pv=, …):
  // its price evaluation's quotations.
  const source = refusal ? docsSourceFromParams(searchParams) : null;
  const viaDocs =
    !!source &&
    (await sourceAllowsAttachment(prisma, session, source, { reference_type: referenceType, reference_id: referenceId }));
  if (refusal && !viaDocs) return NextResponse.json({ error: refusal.error }, { status: refusal.status });

  const attachments = await prisma.attachment.findMany({
    where: {
      reference_type: referenceType,
      ...(referenceId ? { reference_id: referenceId } : {}),
    },
    orderBy: { createdAt: "desc" },
    include: {
      createdBy: { select: { id: true, name: true, email: true } },
    },
  });

  return NextResponse.json({ attachments });
}
