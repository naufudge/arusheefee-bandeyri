import { NextRequest, NextResponse } from "next/server";
import ExcelJS from "exceljs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { commitCount, previewCount, readCountSheet } from "@/server/lib/stock-count";

// A stock count sheet: a preview first, then a commit recording each
// difference as at the count date. Logic in server/lib/stock-count.ts.
const countDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the count date");

export async function POST(request: NextRequest) {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(session, PERMISSIONS.STOCK_IMPORT)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Invalid request: expected multipart/form-data" }, { status: 400 });
  }
  const file = formData.get("file");
  const mode = formData.get("mode") === "commit" ? "commit" : "preview";
  const requestedSheet = typeof formData.get("sheet") === "string" ? (formData.get("sheet") as string) : "";
  if (!(file instanceof File)) return NextResponse.json({ error: "No file uploaded" }, { status: 400 });

  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(Buffer.from(await file.arrayBuffer()) as unknown as Buffer);
  } catch {
    return NextResponse.json({ error: "Could not read the file. Is it a valid .xlsx?" }, { status: 400 });
  }

  // Hidden helper sheets (e.g. SAP's) aren't offered.
  const visible = workbook.worksheets.filter((w) => w.state === "visible");
  if (visible.length === 0) return NextResponse.json({ error: "Workbook has no worksheets" }, { status: 400 });
  let worksheet: ExcelJS.Worksheet | undefined;
  if (requestedSheet) {
    worksheet = visible.find((w) => w.name === requestedSheet);
    if (!worksheet) return NextResponse.json({ error: `Sheet "${requestedSheet}" not found in the workbook.` }, { status: 400 });
  } else if (visible.length === 1) {
    worksheet = visible[0];
  } else {
    return NextResponse.json({ needsSheet: true, sheets: visible.map((w) => w.name) });
  }

  const read = readCountSheet(worksheet);
  if (!read.ok) return NextResponse.json({ error: read.error }, { status: 400 });

  if (mode === "preview") {
    const preview = await previewCount(prisma, read.rows);
    return NextResponse.json({ summary: { totalRows: read.rows.length, invalid: read.invalid, ...preview } });
  }

  const date = countDateSchema.safeParse(formData.get("date"));
  if (!date.success) return NextResponse.json({ error: "Pick the count date" }, { status: 400 });
  const [y, m, d] = date.data.split("-").map(Number);
  const countDate = new Date(Date.UTC(y, m - 1, d));
  if (Number.isNaN(countDate.getTime()) || countDate.getUTCDate() !== d) {
    return NextResponse.json({ error: "That count date isn't valid" }, { status: 400 });
  }
  const result = await commitCount(prisma, read.rows, countDate, session.user.id);
  return NextResponse.json({ result });
}
