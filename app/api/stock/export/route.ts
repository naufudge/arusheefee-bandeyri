import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { auth } from "@/lib/auth";
import { hasPermission, PERMISSIONS } from "@/lib/permissions";
import { buildStockWorkbook } from "@/server/lib/stock-count";

// GET /api/stock/export — the register as a count sheet (Item Name |
// Quantity | Reorder level), which imports back as a stock count.
export async function GET() {
  const session = await auth();
  if (!session?.user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!hasPermission(session, PERMISSIONS.STOCK_EXPORT)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  try {
    const workbook = await buildStockWorkbook(prisma);
    const buffer = await workbook.xlsx.writeBuffer();
    const today = new Date().toISOString().slice(0, 10);
    return new NextResponse(buffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename=stock_${today}.xlsx`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    console.error("Stock export error:", error);
    return NextResponse.json({ error: "Failed to generate the Excel file" }, { status: 500 });
  }
}
