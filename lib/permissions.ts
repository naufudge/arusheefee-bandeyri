/**
 * RBAC permission catalog.
 *
 * Permissions are app-defined (here), assigned to user-defined Roles via
 * the Settings UI. The strings here are the only valid keys for a Role's
 * `permissions` array — code only enforces what's in this file.
 *
 * Naming convention: `category:action`.
 *
 * To add a permission:
 *   1. Add it to PERMISSIONS below
 *   2. Add it to the appropriate group in PERMISSION_GROUPS
 *   3. Add `requirePermission(session, "...")` calls at the gating points
 */

import { TRPCError } from "@trpc/server";
import type { Session } from "next-auth";

export const PERMISSIONS = {
  DASHBOARD_READ: "dashboard:read",

  PV_READ: "pv:read",
  PV_CREATE: "pv:create",
  PV_UPDATE: "pv:update",
  PV_DELETE: "pv:delete",
  PV_EXPORT: "pv:export",
  PV_IMPORT: "pv:import",
  // Post an APPROVED PV (POSTED state), or unpost a POSTED one back to
  // APPROVED. Holders can post any approved voucher; posting requires the
  // actor to have a signature on file (it's stamped onto the PDF).
  PV_POST: "pv:post",
  // Override: edit a PV after it has left DRAFT (sent for verification or
  // further along the workflow). Holders bypass the lock that normally
  // shuts down `pv.update` once `status !== DRAFT`. `pv:update` is still
  // required — this is additive, not a replacement.
  PV_EDIT_LOCKED: "pv:edit_locked",

  PETTYCASH_READ: "pettycash:read",
  PETTYCASH_CREATE: "pettycash:create",
  PETTYCASH_UPDATE: "pettycash:update",
  PETTYCASH_DELETE: "pettycash:delete",
  PETTYCASH_EXPORT: "pettycash:export",
  PETTYCASH_IMPORT: "pettycash:import",
  PETTYCASH_EDIT_PARKED_DATE: "pettycash:edit_parked_date",
  PETTYCASH_EDIT_POSTING_DATE: "pettycash:edit_posting_date",
  // Override: edit a Petty Cash after all five roles have approved.
  // Same semantics as PV_EDIT_LOCKED — `pettycash:update` is still
  // required as the base.
  PETTYCASH_EDIT_LOCKED: "pettycash:edit_locked",

  // ----- Assets -----
  // Plain CRUD registry (no approval workflow). Export/import are gated
  // separately so a viewer can browse without bulk-mutating the register.
  ASSET_READ: "asset:read",
  ASSET_CREATE: "asset:create",
  ASSET_UPDATE: "asset:update",
  ASSET_DELETE: "asset:delete",
  ASSET_EXPORT: "asset:export",
  ASSET_IMPORT: "asset:import",

  // ----- Neelan / disposal (MoF form NL01) -----
  // Check and both signatures are assignee-gated, not permission-gated.
  NEELAN_READ: "neelan:read",
  NEELAN_CREATE: "neelan:create",
  // Edit drafts, upload the FE-signed copy, set the lot number, add photos.
  NEELAN_UPDATE: "neelan:update",
  NEELAN_DELETE: "neelan:delete",
  // Mark a sent form completed: its assets leave the register.
  NEELAN_COMPLETE: "neelan:complete",

  // ----- GSR Forms (Goods / Service Requisition) -----
  // Full approval workflow (like PV). Approve/receive actions are
  // assignee-gated, not permission-gated.
  GSR_READ: "gsr:read",
  GSR_CREATE: "gsr:create",
  GSR_UPDATE: "gsr:update",
  GSR_DELETE: "gsr:delete",
  GSR_EXPORT: "gsr:export",
  // Override: edit a GSR form after it has left DRAFT. Same semantics as
  // PV_EDIT_LOCKED — `gsr:update` is still required as the base.
  GSR_EDIT_LOCKED: "gsr:edit_locked",

  // ----- Petty Cash Reconciliation Report -----
  // Weekly Dhivehi safe statement with a PV-style approval workflow.
  // Check/Authorize actions are assignee-gated, not permission-gated.
  PCRECON_READ: "pcrecon:read",
  PCRECON_CREATE: "pcrecon:create",
  PCRECON_UPDATE: "pcrecon:update",
  PCRECON_DELETE: "pcrecon:delete",
  PCRECON_EXPORT: "pcrecon:export",
  // Override: edit a report after it has left DRAFT. `pcrecon:update` is
  // still required as the base.
  PCRECON_EDIT_LOCKED: "pcrecon:edit_locked",

  // ----- Procurement -----
  // A parent record grouping one purchase's GSR, price evaluation, PVs and
  // assets. `procurement:update` also covers linking / unlinking documents.
  PROCUREMENT_READ: "procurement:read",
  PROCUREMENT_CREATE: "procurement:create",
  PROCUREMENT_UPDATE: "procurement:update",
  PROCUREMENT_DELETE: "procurement:delete",
  // The purchase order stage: its number and files, and receiving it (which
  // receives a stock purchase into stock and raises the payment request).
  PROCUREMENT_PURCHASE_ORDER: "procurement:purchase_order",
  PROCUREMENT_RECEIVE: "procurement:receive",
  // The Bandeyri GSR approval stage: the Finance Ministry's approval document.
  PROCUREMENT_BANDEYRI_GSR: "procurement:bandeyri_gsr",

  // ----- Recurring payments -----
  // A payment repeating monthly or yearly, with one payment per period.
  // `update` covers the agreement, invoice and internal memo files; the PO
  // stage has its own two, like a procurement's.
  RECURRING_READ: "recurringpayment:read",
  RECURRING_CREATE: "recurringpayment:create",
  RECURRING_UPDATE: "recurringpayment:update",
  RECURRING_DELETE: "recurringpayment:delete",
  RECURRING_PURCHASE_ORDER: "recurringpayment:purchase_order",
  RECURRING_RECEIVE: "recurringpayment:receive",

  // ----- Salary -----
  // One entry per month (date, LT number, an amount per GL code). No
  // approval workflow.
  SALARY_READ: "salary:read",
  SALARY_CREATE: "salary:create",
  SALARY_UPDATE: "salary:update",
  SALARY_DELETE: "salary:delete",

  // ----- Price Evaluation -----
  // Procurement quote comparison with a sequential sign-off. Send /
  // budget-check / check / approve are assignee-gated, not permission-gated.
  PRICEEVAL_READ: "priceeval:read",
  PRICEEVAL_CREATE: "priceeval:create",
  PRICEEVAL_UPDATE: "priceeval:update",
  PRICEEVAL_DELETE: "priceeval:delete",
  // Override: edit an evaluation after it has been sent. `priceeval:update`
  // is still required as the base.
  PRICEEVAL_EDIT_LOCKED: "priceeval:edit_locked",

  // ----- Asset Creation -----
  // SAP asset master data creation forms, signed in sequence. Send /
  // authorise / SAP update are assignee-gated, not permission-gated.
  ASSETCREATION_READ: "assetcreation:read",
  ASSETCREATION_CREATE: "assetcreation:create",
  ASSETCREATION_UPDATE: "assetcreation:update",
  ASSETCREATION_DELETE: "assetcreation:delete",
  // Override: edit a set after it has been sent. `assetcreation:update` is
  // still required as the base.
  ASSETCREATION_EDIT_LOCKED: "assetcreation:edit_locked",

  // ----- Capital Expenditure Authorization -----
  // Signing is creator-gated, not permission-gated.
  CEA_READ: "cea:read",
  CEA_CREATE: "cea:create",
  CEA_UPDATE: "cea:update",
  CEA_DELETE: "cea:delete",
  // Override: edit a signed CEA, or reopen one someone else created.
  CEA_EDIT_LOCKED: "cea:edit_locked",

  // ----- Fiyes returns (Ministry of Finance) -----
  // Send is Entered-by-gated and approve/reject Approved-by-gated, not
  // permission-gated. Downloads need read.
  FIYES_READ: "fiyes:read",
  FIYES_CREATE: "fiyes:create",
  FIYES_UPDATE: "fiyes:update",
  FIYES_DELETE: "fiyes:delete",
  // Override: edit a return after it has left DRAFT. `fiyes:update` is
  // still required as the base.
  FIYES_EDIT_LOCKED: "fiyes:edit_locked",

  // ----- Stock -----
  // Stock items and their ledger. Issues come from completed Issue from
  // stock GSRs (no permission of their own); deliveries come from receiving
  // a stock purchase's PO (`procurement:receive`).
  STOCK_READ: "stock:read",
  STOCK_CREATE: "stock:create",
  STOCK_UPDATE: "stock:update",
  STOCK_RETURN: "stock:return",
  STOCK_DELETE: "stock:delete",
  STOCK_IMPORT: "stock:import",
  STOCK_EXPORT: "stock:export",

  STAFF_READ: "staff:read",
  STAFF_CREATE: "staff:create",
  STAFF_UPDATE: "staff:update",
  STAFF_DELETE: "staff:delete",
  STAFF_SYNC: "staff:sync",

  ROLES_MANAGE: "roles:manage",

  // App-wide settings (Settings → General), e.g. the GST rate.
  SETTINGS_MANAGE: "settings:manage",

  // ----- GL accounts (chart of accounts) -----
  // Gate Settings → GL Accounts and its writes. The account list itself is
  // reference data that any signed-in user can read, so the PV / petty cash
  // GL pickers don't depend on these.
  GLACCOUNT_READ: "glaccount:read",
  GLACCOUNT_CREATE: "glaccount:create",
  GLACCOUNT_UPDATE: "glaccount:update",
  GLACCOUNT_DELETE: "glaccount:delete",

  // ----- Attachments -----
  // Generic CRUD permissions for reference documents (PV docs, petty
  // cash docs, anything else stored via the polymorphic Attachment
  // model). Replaces the older parent-resource gating: holding
  // `attachment:upload` lets you attach to any record regardless of
  // its PV / petty cash permissions.
  ATTACHMENT_READ: "attachment:read",
  ATTACHMENT_UPLOAD: "attachment:upload",
  ATTACHMENT_DELETE: "attachment:delete",
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

/** Every defined permission, useful for "grant all" (e.g. Administrator role seed). */
export const ALL_PERMISSIONS: readonly Permission[] = Object.values(PERMISSIONS);

/** Type guard — useful when validating user-supplied permission strings. */
export function isValidPermission(value: string): value is Permission {
  return ALL_PERMISSIONS.includes(value as Permission);
}

/**
 * UI grouping for the role-edit dialog. Each group renders as a section
 * with a header; permissions inside are checkboxes.
 */
export const PERMISSION_GROUPS: {
  label: string;
  permissions: { key: Permission; label: string; description: string }[];
}[] = [
  {
    label: "Dashboard",
    permissions: [
      {
        key: PERMISSIONS.DASHBOARD_READ,
        label: "View dashboard",
        description: "See the home page with KPIs and recent vouchers.",
      },
    ],
  },
  {
    label: "Payment Vouchers",
    permissions: [
      {
        key: PERMISSIONS.PV_READ,
        label: "View vouchers",
        description: "Browse the PV register and view individual vouchers.",
      },
      {
        key: PERMISSIONS.PV_CREATE,
        label: "Create voucher",
        description: "Add a new payment voucher.",
      },
      {
        key: PERMISSIONS.PV_UPDATE,
        label: "Edit voucher",
        description:
          "Modify a voucher's details and send it for verification. Once it's approved, enter its document numbers, parking and clearing details.",
      },
      {
        key: PERMISSIONS.PV_DELETE,
        label: "Delete voucher",
        description: "Remove a voucher permanently.",
      },
      {
        key: PERMISSIONS.PV_EXPORT,
        label: "Export Excel",
        description: "Download the PV register as a .xlsx file.",
      },
      {
        key: PERMISSIONS.PV_IMPORT,
        label: "Import Excel",
        description: "Bulk-load vouchers from a .xlsx file.",
      },
      {
        key: PERMISSIONS.PV_POST,
        label: "Post voucher",
        description:
          "Post an approved voucher once it's parked, stamping the poster's signature and posting date onto the PDF. Also unpost a posted voucher back to Approved, with an optional reason on its timeline.",
      },
      {
        key: PERMISSIONS.PV_EDIT_LOCKED,
        label: "Edit locked PV",
        description:
          "Override the workflow lock and edit a PV that has been sent for verification or further. Requires \"Edit voucher\" as well.",
      },
    ],
  },
  {
    label: "Petty Cash",
    permissions: [
      {
        key: PERMISSIONS.PETTYCASH_READ,
        label: "View petty cash",
        description: "Browse the petty cash register and view individual records.",
      },
      {
        key: PERMISSIONS.PETTYCASH_CREATE,
        label: "Create petty cash",
        description: "Add a new petty cash request.",
      },
      {
        key: PERMISSIONS.PETTYCASH_UPDATE,
        label: "Edit petty cash",
        description: "Modify an existing petty cash record (excluding parked / posting dates).",
      },
      {
        key: PERMISSIONS.PETTYCASH_DELETE,
        label: "Delete petty cash",
        description: "Remove a petty cash record permanently.",
      },
      {
        key: PERMISSIONS.PETTYCASH_EXPORT,
        label: "Export register",
        description: "Download the petty cash register as a .xlsx file.",
      },
      {
        key: PERMISSIONS.PETTYCASH_IMPORT,
        label: "Import register",
        description: "Bulk-load petty cash records from a .xlsx file.",
      },
      {
        key: PERMISSIONS.PETTYCASH_EDIT_PARKED_DATE,
        label: "Edit parked date",
        description: "Set or change the parked date on a petty cash record.",
      },
      {
        key: PERMISSIONS.PETTYCASH_EDIT_POSTING_DATE,
        label: "Edit posting date",
        description: "Set or change the posting date on a petty cash record.",
      },
      {
        key: PERMISSIONS.PETTYCASH_EDIT_LOCKED,
        label: "Edit locked petty cash",
        description:
          "Override the workflow lock and edit a petty cash record after all five roles have approved. Requires \"Edit petty cash\" as well.",
      },
    ],
  },
  {
    label: "Assets",
    permissions: [
      {
        key: PERMISSIONS.ASSET_READ,
        label: "View assets",
        description: "Browse the asset register and view individual assets.",
      },
      {
        key: PERMISSIONS.ASSET_CREATE,
        label: "Create asset",
        description: "Add a new asset to the register.",
      },
      {
        key: PERMISSIONS.ASSET_UPDATE,
        label: "Edit asset",
        description: "Modify an asset's details and change its location, one at a time or in bulk.",
      },
      {
        key: PERMISSIONS.ASSET_DELETE,
        label: "Delete asset",
        description: "Remove an asset permanently.",
      },
      {
        key: PERMISSIONS.ASSET_EXPORT,
        label: "Export Excel",
        description: "Download the asset register as a .xlsx file.",
      },
      {
        key: PERMISSIONS.ASSET_IMPORT,
        label: "Import Excel",
        description: "Bulk-load assets from a .xlsx file.",
      },
    ],
  },
  {
    label: "Neelan / Disposal",
    permissions: [
      {
        key: PERMISSIONS.NEELAN_READ,
        label: "View neelan forms",
        description: "Browse NL01 neelan and disposal forms, their asset photos, and download their PDFs.",
      },
      {
        key: PERMISSIONS.NEELAN_CREATE,
        label: "Create neelan form",
        description: "Start an NL01 form from assets in the register.",
      },
      {
        key: PERMISSIONS.NEELAN_UPDATE,
        label: "Edit neelan form",
        description:
          "Edit draft forms, add asset photos, upload the FE-signed copy and set the lot number.",
      },
      {
        key: PERMISSIONS.NEELAN_DELETE,
        label: "Delete neelan form",
        description: "Delete a draft form. Its assets become free for another form.",
      },
      {
        key: PERMISSIONS.NEELAN_COMPLETE,
        label: "Mark neelan form completed",
        description:
          "After the auction or disposal, mark a sent form completed. Its assets are removed from the asset register.",
      },
    ],
  },
  {
    label: "GSR Forms",
    permissions: [
      {
        key: PERMISSIONS.GSR_READ,
        label: "View GSR forms",
        description:
          "Browse the GSR register and view individual requisition forms.",
      },
      {
        key: PERMISSIONS.GSR_CREATE,
        label: "Create GSR form",
        description: "Add a new goods / service requisition form.",
      },
      {
        key: PERMISSIONS.GSR_UPDATE,
        label: "Edit GSR form",
        description: "Modify an existing GSR form's details.",
      },
      {
        key: PERMISSIONS.GSR_DELETE,
        label: "Delete GSR form",
        description: "Remove a GSR form permanently.",
      },
      {
        key: PERMISSIONS.GSR_EXPORT,
        label: "Export GSR PDF",
        description: "Download a GSR form as a PDF.",
      },
      {
        key: PERMISSIONS.GSR_EDIT_LOCKED,
        label: "Edit locked GSR form",
        description:
          "Override the workflow lock and edit a GSR form that has been sent for authorization or further. Requires \"Edit GSR form\" as well.",
      },
    ],
  },
  {
    label: "Petty Cash Reconciliation",
    permissions: [
      {
        key: PERMISSIONS.PCRECON_READ,
        label: "View reconciliation reports",
        description:
          "Browse the reconciliation register and view individual reports.",
      },
      {
        key: PERMISSIONS.PCRECON_CREATE,
        label: "Create reconciliation report",
        description: "Add a new weekly petty cash reconciliation report.",
      },
      {
        key: PERMISSIONS.PCRECON_UPDATE,
        label: "Edit reconciliation report",
        description: "Modify an existing reconciliation report's details.",
      },
      {
        key: PERMISSIONS.PCRECON_DELETE,
        label: "Delete reconciliation report",
        description: "Remove a reconciliation report permanently.",
      },
      {
        key: PERMISSIONS.PCRECON_EXPORT,
        label: "Export reconciliation PDF",
        description: "Download a reconciliation report as a PDF.",
      },
      {
        key: PERMISSIONS.PCRECON_EDIT_LOCKED,
        label: "Edit locked reconciliation report",
        description:
          "Override the workflow lock and edit a report that has been sent for approval or further. Requires \"Edit reconciliation report\" as well.",
      },
    ],
  },
  {
    label: "Procurement",
    permissions: [
      {
        key: PERMISSIONS.PROCUREMENT_READ,
        label: "View procurements",
        description:
          "Browse procurements and see each one's documents (GSR, price evaluation, asset creation forms, CEA, purchase order and invoices, assets, PVs) and progress.",
      },
      {
        key: PERMISSIONS.PROCUREMENT_CREATE,
        label: "Create procurement",
        description: "Start a new procurement.",
      },
      {
        key: PERMISSIONS.PROCUREMENT_UPDATE,
        label: "Edit procurement",
        description:
          "Rename a procurement and link or unlink its documents.",
      },
      {
        key: PERMISSIONS.PROCUREMENT_DELETE,
        label: "Delete procurement",
        description:
          "Remove a procurement. Its documents are kept, just no longer grouped.",
      },
      {
        key: PERMISSIONS.PROCUREMENT_PURCHASE_ORDER,
        label: "Manage purchase orders",
        description:
          "Set a procurement's PO number and upload or remove its PO and invoices (until it's received).",
      },
      {
        key: PERMISSIONS.PROCUREMENT_RECEIVE,
        label: "Receive purchase orders",
        description:
          "Mark a purchase order received with its receiving document number, receiving a stock purchase into stock. This raises the payment request for Budget staff.",
      },
      {
        key: PERMISSIONS.PROCUREMENT_BANDEYRI_GSR,
        label: "Manage Bandeyri GSR approvals",
        description:
          "Upload or remove a procurement's GSR approval from the Finance Ministry's Bandeyri portal, which completes that stage.",
      },
    ],
  },
  {
    label: "Recurring Payments",
    permissions: [
      {
        key: PERMISSIONS.RECURRING_READ,
        label: "View recurring payments",
        description:
          "Browse recurring payments, their payments for each period and documents, and see missing and upcoming payments on the dashboard.",
      },
      {
        key: PERMISSIONS.RECURRING_CREATE,
        label: "Create recurring payments",
        description: "Set up a recurring payment and create its payment for a month or year.",
      },
      {
        key: PERMISSIONS.RECURRING_UPDATE,
        label: "Edit recurring payments",
        description:
          "Edit a recurring payment, and upload or remove its agreement and its payments' invoices and internal memos. Uploading the last required document of a payment without a PO raises its payment request.",
      },
      {
        key: PERMISSIONS.RECURRING_DELETE,
        label: "Delete recurring payments",
        description: "Remove a recurring payment with no payments, or a payment that isn't received or paid.",
      },
      {
        key: PERMISSIONS.RECURRING_PURCHASE_ORDER,
        label: "Manage recurring payment POs",
        description: "Set a payment's PO number and upload or remove its PO (until it's received).",
      },
      {
        key: PERMISSIONS.RECURRING_RECEIVE,
        label: "Receive recurring payment POs",
        description:
          "Mark a payment's PO received with its receiving document number, which raises the payment request for Budget staff, or undo it.",
      },
    ],
  },
  {
    label: "Salary",
    permissions: [
      {
        key: PERMISSIONS.SALARY_READ,
        label: "View salary",
        description: "Browse each month's salary entry: its date, LT number and amount per GL code.",
      },
      {
        key: PERMISSIONS.SALARY_CREATE,
        label: "Record salary",
        description: "Record a month's salary. It's listed in the PV register export and counted in Analytics.",
      },
      {
        key: PERMISSIONS.SALARY_UPDATE,
        label: "Edit salary",
        description: "Change a month's salary date (within its month), LT number and GL amounts.",
      },
      {
        key: PERMISSIONS.SALARY_DELETE,
        label: "Delete salary",
        description: "Remove a month's salary entry permanently.",
      },
    ],
  },
  {
    label: "Price Evaluation",
    permissions: [
      {
        key: PERMISSIONS.PRICEEVAL_READ,
        label: "View price evaluations",
        description:
          "Browse the price evaluation register, view evaluations and download their PDFs.",
      },
      {
        key: PERMISSIONS.PRICEEVAL_CREATE,
        label: "Create price evaluation",
        description: "Start a new price evaluation comparing vendor quotes.",
      },
      {
        key: PERMISSIONS.PRICEEVAL_UPDATE,
        label: "Edit price evaluation",
        description:
          "Modify a draft price evaluation, and call back one that has been sent.",
      },
      {
        key: PERMISSIONS.PRICEEVAL_DELETE,
        label: "Delete price evaluation",
        description: "Remove a price evaluation permanently.",
      },
      {
        key: PERMISSIONS.PRICEEVAL_EDIT_LOCKED,
        label: "Edit locked price evaluation",
        description:
          "Override the workflow lock and edit an evaluation that has been sent for signing or further. Requires \"Edit price evaluation\" as well.",
      },
    ],
  },
  {
    label: "Capital Expenditure Authorization",
    permissions: [
      {
        key: PERMISSIONS.CEA_READ,
        label: "View CEA forms",
        description: "Browse capital expenditure authorization forms and download their PDFs.",
      },
      {
        key: PERMISSIONS.CEA_CREATE,
        label: "Create CEA form",
        description: "Start a new capital expenditure authorization form.",
      },
      {
        key: PERMISSIONS.CEA_UPDATE,
        label: "Edit CEA form",
        description: "Modify a CEA form that hasn't been signed yet.",
      },
      {
        key: PERMISSIONS.CEA_DELETE,
        label: "Delete CEA form",
        description: "Remove a CEA form permanently.",
      },
      {
        key: PERMISSIONS.CEA_EDIT_LOCKED,
        label: "Edit locked CEA form",
        description:
          "Edit a signed CEA form, or reopen one someone else created. Requires \"Edit CEA form\" to edit.",
      },
    ],
  },
  {
    label: "Fiyes Returns",
    permissions: [
      {
        key: PERMISSIONS.FIYES_READ,
        label: "View Fiyes returns",
        description: "Browse the Fiyes filing calendar and download the Excel forms and approval PDFs.",
      },
      {
        key: PERMISSIONS.FIYES_CREATE,
        label: "Create Fiyes return",
        description: "Start a monthly or yearly return for the Ministry of Finance.",
      },
      {
        key: PERMISSIONS.FIYES_UPDATE,
        label: "Edit Fiyes return",
        description: "Change a draft return's figures, payables and signatories, or call one back.",
      },
      {
        key: PERMISSIONS.FIYES_DELETE,
        label: "Delete Fiyes return",
        description: "Remove a Fiyes return permanently.",
      },
      {
        key: PERMISSIONS.FIYES_EDIT_LOCKED,
        label: "Edit locked Fiyes return",
        description:
          "Override the workflow lock and edit a return that has been sent for approval or approved. Requires \"Edit Fiyes return\" as well.",
      },
    ],
  },
  {
    label: "Stock",
    permissions: [
      {
        key: PERMISSIONS.STOCK_READ,
        label: "View stock",
        description: "Browse the stock register and each item's movements.",
      },
      {
        key: PERMISSIONS.STOCK_CREATE,
        label: "Add stock item",
        description: "Add a new item to the stock register, with its opening quantity.",
      },
      {
        key: PERMISSIONS.STOCK_UPDATE,
        label: "Edit and adjust stock",
        description: "Rename items, set reorder levels and adjust quantities with a reason.",
      },
      {
        key: PERMISSIONS.STOCK_RETURN,
        label: "Return to stock",
        description: "Put items handed back, such as unused ones from an Issue from stock GSR, back into stock.",
      },
      {
        key: PERMISSIONS.STOCK_DELETE,
        label: "Delete stock item",
        description: "Remove an item that has no movements or GSR lines.",
      },
      {
        key: PERMISSIONS.STOCK_IMPORT,
        label: "Import stock count",
        description: "Load a stock count from a .xlsx sheet and record the differences.",
      },
      {
        key: PERMISSIONS.STOCK_EXPORT,
        label: "Export stock",
        description: "Download the stock register as a .xlsx count sheet.",
      },
    ],
  },
  {
    label: "Asset Creation",
    permissions: [
      {
        key: PERMISSIONS.ASSETCREATION_READ,
        label: "View asset creation forms",
        description:
          "Browse asset creation forms, view them and download their PDFs.",
      },
      {
        key: PERMISSIONS.ASSETCREATION_CREATE,
        label: "Create asset creation form",
        description:
          "Start a new set of SAP asset master data creation forms.",
      },
      {
        key: PERMISSIONS.ASSETCREATION_UPDATE,
        label: "Edit asset creation form",
        description:
          "Modify a draft set of asset creation forms, and call back one that has been sent.",
      },
      {
        key: PERMISSIONS.ASSETCREATION_DELETE,
        label: "Delete asset creation form",
        description:
          "Remove a set of asset creation forms permanently. Register entries made from it are kept.",
      },
      {
        key: PERMISSIONS.ASSETCREATION_EDIT_LOCKED,
        label: "Edit locked asset creation form",
        description:
          "Override the workflow lock and edit a set that has been sent for signing or further. Requires \"Edit asset creation form\" as well.",
      },
    ],
  },
  {
    label: "Staff",
    permissions: [
      {
        key: PERMISSIONS.STAFF_READ,
        label: "View staff",
        description: "See the staff list in Settings.",
      },
      {
        key: PERMISSIONS.STAFF_CREATE,
        label: "Add staff",
        description: "Add a new staff member manually.",
      },
      {
        key: PERMISSIONS.STAFF_UPDATE,
        label: "Edit staff",
        description: "Change a staff member's name, designation, or roles.",
      },
      {
        key: PERMISSIONS.STAFF_DELETE,
        label: "Delete staff",
        description: "Remove a staff member from the register.",
      },
      {
        key: PERMISSIONS.STAFF_SYNC,
        label: "Sync from tenant",
        description: "Pull staff from the Microsoft tenant directory.",
      },
    ],
  },
  {
    label: "Roles & Permissions",
    permissions: [
      {
        key: PERMISSIONS.ROLES_MANAGE,
        label: "Manage roles",
        description:
          "Create, edit, and delete roles, and assign them to staff.",
      },
    ],
  },
  {
    label: "General Settings",
    permissions: [
      {
        key: PERMISSIONS.SETTINGS_MANAGE,
        label: "Manage general settings",
        description:
          "Open Settings → General and change app-wide values such as the GST rate.",
      },
    ],
  },
  {
    label: "GL Accounts",
    permissions: [
      {
        key: PERMISSIONS.GLACCOUNT_READ,
        label: "View GL accounts",
        description:
          "Open Settings → GL Accounts and see each account's usage. (Picking a GL code on a form needs no permission.)",
      },
      {
        key: PERMISSIONS.GLACCOUNT_CREATE,
        label: "Add GL accounts",
        description: "Add a new account to the chart of accounts.",
      },
      {
        key: PERMISSIONS.GLACCOUNT_UPDATE,
        label: "Edit GL accounts",
        description:
          "Change an account's English / Dhivehi names and whether petty cash may use it.",
      },
      {
        key: PERMISSIONS.GLACCOUNT_DELETE,
        label: "Delete GL accounts",
        description:
          "Remove an account that no PV or petty cash record uses.",
      },
    ],
  },
  {
    label: "Attachments",
    permissions: [
      {
        key: PERMISSIONS.ATTACHMENT_READ,
        label: "View attachments",
        description:
          "List and download reference documents attached to any record (PVs, petty cash, etc.).",
      },
      {
        key: PERMISSIONS.ATTACHMENT_UPLOAD,
        label: "Upload attachments",
        description:
          "Attach a reference document to any record. Replaces the prior PV/petty cash-tied gating.",
      },
      {
        key: PERMISSIONS.ATTACHMENT_DELETE,
        label: "Delete attachments",
        description:
          "Remove an attachment from any record. Workflow lock no longer applies — anyone with this can delete from locked records too.",
      },
    ],
  },
];

// ---------- Helpers ----------

/** True if the session has the given permission. False for unauthenticated. */
export function hasPermission(
  session: Session | null | undefined,
  permission: Permission,
): boolean {
  return session?.permissions?.includes(permission) ?? false;
}

/** True if the session has any of the given permissions. */
export function hasAnyPermission(
  session: Session | null | undefined,
  permissions: readonly Permission[],
): boolean {
  if (!session?.permissions) return false;
  return permissions.some((p) => session.permissions?.includes(p));
}

/**
 * Throws TRPCError(FORBIDDEN) if the session lacks the permission.
 * Use inside tRPC procedures (and any server-side handler that catches
 * TRPCError → HTTP). For raw API routes prefer `assertPermission` which
 * throws a regular Error.
 */
export function requirePermission(
  session: Session | null | undefined,
  permission: Permission,
): void {
  if (!session?.user) {
    throw new TRPCError({ code: "UNAUTHORIZED" });
  }
  if (!hasPermission(session, permission)) {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: `Missing permission: ${permission}`,
    });
  }
}
