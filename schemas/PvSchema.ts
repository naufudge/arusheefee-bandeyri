import { z } from 'zod'

const userSchema = z.object({
  name: z.string().optional(),
  designation: z.string().optional(),
  // Optional `data:image/...;base64,...` URL embedded by the server when
  // generating a PDF payload, only set for signatories whose approval
  // stage has been completed. Not produced by the create/edit form.
  signature: z.string().optional().nullable(),
})

export const PvSchema = z.object({
  pvNum: z.string().min(6),
  businessArea: z.coerce.number().default(1506),
  agency: z.string().default("National Archives of Maldives"),
  vendor: z.string().min(1),
  date: z.date(),
  notes: z.string().min(1),
  currency: z.string().default("MVR"),
  exchangeRate: z.coerce.number().default(1),

  // numOfInvoice: z.coerce.number().default(1), // Number of invoices for which the user is making the PV for

  invoiceDetails: z.array(
    z.object({
      // The saved invoice's id, so an edit keeps its document number. Not
      // `id`: useFieldArray uses that name for its own keys.
      invoiceId: z.string().optional(),
      comments: z.string().min(1),
      // PDF-only: entered in Parking & clearing once the PV is approved.
      documentNumber: z.string().optional(),
      invoiceNumber: z.string().optional(),
      invoiceDate: z.date().nullable().optional(),
      invoiceTotal: z.coerce.number().gt(0).multipleOf(0.01),
      glDetails: z.array(z.object({
        code: z.coerce.number().gt(100000, "Select a GL code"),
        fund: z.string().default("C-GOM"),
        amount: z.coerce.number().gt(0).multipleOf(0.01)
      })),
    })
  ),

  preparedBy: userSchema,
  verifiedBy: userSchema,
  authorisedByOne: userSchema,
  authorisedByTwo: userSchema,

  poNum: z.coerce.string().optional(),
  paymentMethod: z.string(),
  postingDate: z.date().optional().nullable(),
  isPettyCashReimbursement: z.boolean().optional(),

  // PDF-only: populated by the server's pdfPayload when a PV has been
  // posted. The create/edit form never sets these.
  postedOn: z.date().optional().nullable(),
  postedBy: userSchema.optional(),
})

export type PvValues = z.infer<typeof PvSchema>