import type { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { toMvrRounded } from "@/utils/currency";
import { salaryPeriodLabel } from "@/lib/salary";

// Column configuration
const COLUMN_CONFIG: Partial<ExcelJS.Column>[] = [
  { key: "date", header: "Date", width: 12 },
  { key: "pvNum", header: "Voucher No", width: 20 },
  { key: "documentNum", header: "Document No", width: 15 },
  { key: "poNum", header: "Po No", width: 12 },
  { key: "invoiceNumber", header: "Invoice / Ref No", width: 18 },
  { key: "vendor", header: "Vendor", width: 30 },
  { key: "details", header: "Details", width: 40 },
  { key: "code", header: "GL Code", width: 12 },
  { key: "total", header: "Total", width: 12 },
  { key: "parkedDate", header: "Parked Date", width: 12 },
  { key: "postingDate", header: "Posting Date", width: 12 },
  { key: "paymentMethod", header: "Payment Method C/FT/LT", width: 22 },
  { key: "clearingDocDate", header: "Clearing Document Date", width: 20 },
  { key: "clearingDocNum", header: "Clearing Document No", width: 20 },
  { key: "transferNum", header: "Local Transfer No / Cheque No", width: 28 },
];

function formatDate(date: Date | null | undefined): string {
  if (!date) return "";
  const d = new Date(date);
  return `${d.getDate().toString().padStart(2, "0")}.${(d.getMonth() + 1).toString().padStart(2, "0")}.${d.getFullYear()}`;
}

/**
 * The PV register workbook for a year: PV GL lines, petty cash records and
 * salary lines, in date order. The route at app/api/pv/export/[year] does
 * the auth and serves it.
 */
export async function buildPvRegisterWorkbook(
  db: Pick<PrismaClient, "pV" | "pettyCash" | "salaryEntry">,
  year: string,
): Promise<ExcelJS.Workbook> {
  // Fetch PVs and Petty Cash records for the year in parallel.
  // Year is matched against the document number (substring) which is the
  // same convention the original PV export used; petty cash mirrors it
  // since pettyCashNum carries the year (e.g. PC/01/2025).
  const [pvs, pcs, salaries] = await Promise.all([
    db.pV.findMany({
      where: { pvNum: { contains: year } },
      include: {
        invoices: {
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
          include: {
            glDetails: { include: { glAccount: { select: { code: true } } } },
          },
        },
      },
    }),
    db.pettyCash.findMany({
      where: { pettyCashNum: { contains: year } },
      include: { items: true, glAccount: { select: { code: true } } },
    }),
    // A month's salary, keyed "YYYY-MM" by its date.
    db.salaryEntry.findMany({
      where: { period: { startsWith: `${year}-` } },
      include: {
        lines: {
          orderBy: { position: "asc" },
          include: { glAccount: { select: { code: true } } },
        },
      },
    }),
  ]);

  // Combine into a single date-sorted list. PVs and salary entries explode
  // into one row per GL line (multi-row records stay grouped because they
  // share a parent date). PCs contribute exactly one row each.
  type Entry =
    | { kind: "pv"; date: Date; record: (typeof pvs)[number] }
    | { kind: "pc"; date: Date; record: (typeof pcs)[number] }
    | { kind: "salary"; date: Date; record: (typeof salaries)[number] };

  const entries: Entry[] = [
    ...pvs.map((pv): Entry => ({ kind: "pv", date: pv.date, record: pv })),
    ...pcs.map((pc): Entry => ({ kind: "pc", date: pc.date, record: pc })),
    ...salaries.map((s): Entry => ({ kind: "salary", date: s.date, record: s })),
  ].sort((a, b) => a.date.getTime() - b.date.getTime());

  // Create workbook
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Archiva";
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet("PV Register");
  worksheet.columns = COLUMN_CONFIG;

  // Style header row
  worksheet.getRow(1).font = { bold: true };
  worksheet.getRow(1).fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE0E0E0" },
  };

  for (const entry of entries) {
    if (entry.kind === "pv") {
      const pv = entry.record;
      for (const invoice of pv.invoices) {
        for (const gl of invoice.glDetails) {
          worksheet.addRow({
            date: formatDate(pv.date),
            pvNum: `1506/${pv.pvNum.replace(/-/g, "/")}`,
            documentNum: invoice.documentNum || "",
            poNum: pv.poNum || "",
            invoiceNumber: invoice.invoiceNumber || "",
            vendor: pv.vendor,
            details: invoice.comments,
            code: gl.glAccount.code,
            // GL amounts are held in the PV's document currency; the
            // register reports MVR. Rounded per line because the sheet
            // stores the raw float, not a formatted string.
            total: toMvrRounded(gl.amount, pv.exchangeRate),
            parkedDate: formatDate(pv.parkedDate),
            postingDate: formatDate(pv.postingDate),
            paymentMethod: pv.paymentMethod,
            clearingDocDate: formatDate(pv.clearingDocDate),
            clearingDocNum: pv.clearingDocNum || "",
            transferNum: pv.transferNum || "",
          });
        }
      }
    } else if (entry.kind === "salary") {
      // One row per GL line, all under the month's date. Voucher No stays
      // blank: the PV import skips rows without one, so re-importing this
      // file never turns salary into PVs.
      const salary = entry.record;
      for (const line of salary.lines) {
        worksheet.addRow({
          date: formatDate(salary.date),
          pvNum: "",
          documentNum: "",
          poNum: "",
          invoiceNumber: "",
          vendor: "",
          details: `Salary - ${salaryPeriodLabel(salary.period)}`,
          code: line.glAccount.code,
          total: line.amount,
          parkedDate: "",
          postingDate: "",
          paymentMethod: "LT",
          clearingDocDate: "",
          clearingDocNum: "",
          transferNum: salary.ltNumber,
        });
      }
    } else {
      // PC row: items rendered "Name (qty), Name (qty), …". Columns
      // that don't apply to petty cash (vendor, PO, payment method,
      // clearing doc, transfer) are left blank.
      const pc = entry.record;
      const details = pc.items
        .map((it) => `${it.name} (${it.qty})`)
        .join(", ");
      worksheet.addRow({
        date: formatDate(pc.date),
        // Legacy records were stored with dashes (PC-08-2025); the
        // canonical export shape uses slashes (PC/08/2025).
        pvNum: pc.pettyCashNum.replace(/-/g, "/"),
        documentNum: "",
        poNum: "",
        invoiceNumber: "",
        vendor: "",
        details,
        code: pc.glAccount.code,
        total: pc.totalRequiredAmount,
        parkedDate: formatDate(pc.parkedDate),
        postingDate: formatDate(pc.postingDate),
        paymentMethod: "",
        clearingDocDate: "",
        clearingDocNum: "",
        transferNum: "",
      });
    }
  }

  return workbook;
}
