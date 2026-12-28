# Arusheefee Bandeyri

Budget and corporate portal for the National Archives of Maldives: payment vouchers, petty cash, GSR forms, reconciliation reports, procurement (price evaluations, asset creation forms), the asset register and settings. New modules will keep being added and existing ones improved.

## Rules

- **Keep it simple, but foolproof.** If a simpler design does the job, use it instead of complex logic. Simple must still be reliable and complete:
  - validate on the server;
  - handle edge cases;
  - wrap multi-step writes in a transaction.
- **Stay consistent.** New features, functions and modules must be consistent with the system's existing logic, architecture and features. Before building, look at how comparable modules already do it and follow them: reuse shared helpers and components, and mirror their behaviour. For example, signatories are staff selects that default to the logged-in user.
- **Refuse stale saves.** An edit form or dialog left open must never overwrite changes saved after it opened:
  - The form sends `loadedAt`: the record's `updatedAt` from when its fields were loaded. Forms that keep their own state freeze it at mount (`useState(() => record.updatedAt)`) or when a dialog opens. Forms whose fields re-sync to the record send the record's current value.
  - The update schema takes `loadedAt: loadedAtSchema`. The procedure calls `assertUnchangedSince` (`server/lib/edit-guard.ts`) first inside its transaction; a bulk save sends each record's version and calls `assertAllUnchangedSince`. It refuses with CONFLICT, saying when the record changed.
  - A write that only needs a row lock and isn't an edit (file hooks, creating child rows) locks with `SELECT … FOR UPDATE`, not by bumping `updatedAt`, so forms open on that record stay valid.
- **Short comments.** One or two lines on *why*. No essays, and don't restate the code.
- **Security first.** This is a government budget portal:
  - Every tRPC procedure is `permissionProcedure("module:action")`, or a `protectedProcedure` with an explicit check. That check is either:
    - an assignee check; or
    - for reads that span modules (global search), each module's read permission, checked before that module is queried;
    - for a picker list another module's forms need (e.g. `stock.options` for GSR lines), each permission that may use it.
    - for a PV's reference documents (its procurement's or recurring payment's forms and files), the source's permission plus the document being in its list (`sourceScope` in `server/lib/procurement.ts`): `pv:read` for a saved PV (all of them), `pv:create` for a raised payment request whose PV is being created (its invoice and PO only).

    Never use `publicProcedure` for data.
  - API routes (`app/api/**`) check `auth()` and `hasPermission` before doing anything.
  - Validate all input with zod on the server. Client-side validation is only a convenience.
  - Workflow actions check the status, the assigned signatory and a signature on file (`server/lib/approval.ts`).
  - Keep secrets (`MMA_TOKEN`, database URL, Azure credentials, `TEAMS_BOT_CLIENT_SECRET`) server-side only. Never use `NEXT_PUBLIC_` for them, and never log them.
  - Don't send user or record data to third-party services.
  - Record workflow steps and identity changes (renumbering, signatory changes) as `ApprovalEvent` rows.
  - Use Prisma queries. Raw SQL only as tagged templates.
  - Filter on user-typed text with `containsCi` / `exactly` from `server/lib/search.ts`. Prisma passes `%` and `_` to ILIKE unescaped, both in `contains` and in `equals` with `mode: "insensitive"`.

## Stack

- **Framework:** Next.js 16 (App Router, Turbopack).
- **Data and API:** tRPC + React Query, Prisma 7 on PostgreSQL.
- **Auth:** NextAuth v5 with Azure Entra ID.
- **UI:** react-hook-form + zod, shadcn/Radix + Tailwind.
- **Documents:** `@react-pdf/renderer` for PDFs, `exceljs` for spreadsheets.
- **Environment:**
  - Development is on Windows.
  - `npm install` needs `--legacy-peer-deps`.
  - `package.json` pins one `@radix-ui/react-focus-scope` (`overrides`). With two copies, a dialog steals focus from a popover inside it and searchable selects in dialogs can't be typed in.

## Layout

| Path | What's there |
|---|---|
| `app/(home)/<module>-register`, `<module>/[num]`, `<module>/create`, `<module>/edit/[num]` | Pages |
| `server/routers/<module>.ts` | tRPC routers, registered in `server/routers/_app.ts` |
| `server/schemas/` | zod input schemas |
| `server/lib/` | Server-only helpers |
| `lib/` | Logic shared by client and server |
| `lib/permissions.ts` | Permission catalogue |
| `components/<module>/` | Module components |
| `components/approval/` | Action bars, `StatusPill`, `event-display.ts` |
| `components/layout/` | `AppSidebar`, `TopNav` (sticky bar with the global search), `nav.ts` (pages shared by the sidebar and search) |
| `components/search/`, `server/routers/search.ts`, `lib/search.ts` | Global search: UI, per-module searchers, module list and permissions |
| `templates/fiyes/` | Official Ministry of Finance (Fiyes) Excel templates, filled per return; `lib/fiyes.ts` catalogues each form's lines or columns and their cells. A month's openings are last month's closings (`carry` in the catalogue, `applyCarry`), set by the server on save and send |
| `server/lib/stock.ts` | Stock: every quantity change goes through `applyMovement` (ledger row + quantity, never below zero) inside the caller's transaction; GSR issues and reversals; receipts when a stock purchase's PO is received. Return to stock (`returnToStock`, `stock:return`) adds items back as `RETURN` movements, optionally against a completed Issue from stock GSR, capped at what that GSR still has out (`gsrOutstanding`); deleting the GSR reverses only what's still out |
| `server/lib/asset-creation-sets.ts`, `app/(home)/asset-creation/procurement/[id]` | Once an asset purchase's price evaluation is approved **and** its Bandeyri GSR approval is uploaded (whichever comes last triggers it, `makeSetsIfReady`), its items become one draft asset creation set each (a form per piece), only when the procurement has none; the procurement's forms page edits their shared fields together and signs them together (`bulkUpdate`, `sendMany`, `authorizeMany`, `sapUpdateMany`: all or none, each set keeps its own timeline). `sendProblem` / `registerPrefix` in `lib/asset-creation.ts` are shared by server and pages |
| `lib/recurring-payment.ts`, `server/lib/recurring-payment.ts` | Recurring payments: periods, stages, missing/upcoming periods; a period's files move its payment request (`stageFileAdded` / `stageFileRemoved`). The agreement (section, stage, PV document, end warnings) exists only while `includesAgreement` is on; switching it off hides the files without deleting them. PO numbers are unique across procurements and periods (`server/lib/po-number.ts`); PVs link to either through `resolvePvLink` |
| `server/routers/analytics.ts`, `server/lib/analytics.ts`, `components/analytics/` | Analytics: budget consumed per GL account and month. Counts approved/posted PVs, excluding petty cash top-ups (counted from the petty cash records instead), fully approved petty cash, and salary; `consumptionWhere` keeps the totals and drill-down lists in step |
| `lib/neelan.ts`, `server/routers/neelan.ts`, `components/neelan/` | Neelan / disposal (MoF form NL01): Prepared by → Checked by → FE (signs the printout; uploading `neelan_fe_signed` moves it on) → Sent for neelan by (office stamp) → Mark completed (`neelan:complete`), which sets the assets' `isDeleted`. An asset is on one form at a time (`NeelanItem.assetId` unique). Printed values are copied from the asset and settings (parent ministry) while a draft, frozen once sent. Every asset needs a photo before the last signature. `NeelanPdf` is a react-pdf replica of the template |
| `lib/assets.ts`, `server/lib/asset-photos.ts`, `components/asset/AssetPhotos.tsx` | Disposed assets (`isDeleted`) are hidden with `ACTIVE_ASSET` in every register, export, search and picker query, but not in numbering or uniqueness checks. Asset photos are `asset_photo` attachments (JPEG/PNG, re-encoded in the browser by `toUploadJpeg`); their add/remove re-checks the asset's neelan form under a lock |
| `asset.move`, `components/asset/MoveAssetsDialog.tsx`, `LocationHistory.tsx` | After registration an asset's location changes only through `asset.move` (Update location on one asset, or a bulk move of up to `MOVE_ASSETS_MAX` ticked in the register, all or none): each one's present becomes its previous and an `AssetLocationChange` row is logged; assets already there are left alone. The edit form shows the locations read-only and `update` drops them. Import "Replace" (delete + create) copies the history to the new row and logs its own change |
| `lib/pv-tracking.ts`, `pv.updateTracking`, `components/pv/ParkingDialog.tsx` | Parking & clearing: each invoice's document number, the parking date, the clearing document and the transfer number. Entered only here, once a PV is approved or posted (`pv:update`, no override needed), never in the PV form; `pv.create` and `pv.update` don't take them. A PV can be parked once every invoice has a number, and posted only once parked. `pv.update` rewrites the invoices, so it carries each one's number over by id, and an added invoice unparks an approved PV. The Excel import sets them itself (`importPvSchema`) |
| `lib/salary.ts`, `server/routers/salary.ts`, `components/salary/` | Salary: one entry per month (`period` from its date), with an LT number and an amount per GL code; no approval workflow. New months start with the salary GL codes setting (`getSalaryGlCodes`, `settings:manage`). Listed in the PV register export (`server/lib/pv-register-export.ts`, blank Voucher No so the PV import skips them) and in Analytics |
| `server/lib/pending.ts`, `server/lib/teams-notify.ts`, `server/lib/teams-bot.ts`, `teams-app/` | What's waiting for whom, and the Teams messages about it. `pending.ts` holds the rules the Pending Approvals page, its badge and the bot share. `instrumentation.ts` starts a check that runs every minute and messages people about anything new; `TeamsNotification` rows stop repeats. Approvals never wait on Teams. Off until the `TEAMS_BOT_*` values, a public https `NEXTAUTH_URL` and the switch in Settings → General are set. Messages carry no amounts or vendors. `docs/teams-bot-setup.md` is the admin's setup guide |
| `proxy.ts` | Gates every page behind sign-in |

## Adding a module

1. Add the Prisma model and a new migration. The migration also grants new permissions to the Administrator role; users get them after signing out and back in.
2. Add permissions to `PERMISSIONS` and `PERMISSION_GROUPS` in `lib/permissions.ts`.
3. Write the router and zod schemas, and register the router in `server/routers/_app.ts`. The update procedure refuses stale saves (`loadedAt` + `assertUnchangedSince`, see Rules).
4. If the module is signed, add:
   - a status enum;
   - `ApprovalEventKind` values, with entries in all three tables in `event-display.ts`;
   - a `StatusPill` and an action bar;
   - its pending items: a `pending…Where` function and an entry in `listPending` in `server/lib/pending.ts` (which also sends the Teams messages), used by `server/routers/approvals.ts` (`pendingCount`, `pending`, `history`) and the Pending Approvals page.
5. If it belongs to a purchase, add a `procurementId` FK and a stage in `lib/procurement.ts`, and cover it in the switches in `server/routers/procurement.ts`. A stage recorded on the procurement rather than linked (the purchase order, the Bandeyri GSR approval) stays out of `PROCUREMENT_DOC_TYPES`. Its section on the procurement page is a `StageSection`, open by default only while the stage is ongoing (`ongoingStages`).
6. Add a sidebar entry in `components/layout/nav.ts`, for the register only. Create buttons live in the register. The global search's "Go to" list picks it up automatically.
7. Make the records searchable:
   - add the module to `SEARCH_MODULES`, `SEARCH_MODULE_PERMISSION` and `SEARCH_MODULE_LABEL` in `lib/search.ts`;
   - add a searcher to `SEARCHERS` in `server/routers/search.ts`: one exact-number lookup plus a newest-first substring query, with a narrow `select` and an encoded `href`;
   - add its icon to `MODULE_ICON`, and its status pill to `HitPill`, in `components/search/result-row.tsx`.
8. Render PDFs with `renderPdfBlob` from `lib/pdf-render.ts`.

## Conventions

- **React Compiler lint:**
  - use `useWatch`, not `watch()`;
  - don't read refs during render;
  - pass `onSuccess` to each `mutate` call when it uses refs.
- **Dhivehi text:** Faruma font with `dir="rtl"`.
- **Page styling:** Poppins, `rounded-md border bg-card` sections, uppercase eyebrow labels.
- **Money:** MVR with 2 decimals. Foreign currency converts at the MMA rate.
- **Official templates** (files uploaded as-is, such as Fiyes returns):
  - fill them with `server/lib/xlsx-template.ts`, which edits only the given cells' XML;
  - never re-save them through exceljs, which drops logos, printer settings and sensitivity labels;
  - their PDFs come from the filled sheet's own layout (`server/lib/xlsx-layout.ts`);
  - when one is re-issued, replace the file and update its catalogue entry; filling checks the template's labels and headers and fails loudly if they moved.

## Database and migrations

The dev database is either remote or local, whichever `DATABASE_URL` in `.env` points to. Check which before running migrations or tests.

To set up an empty local database:
1. Run `npx prisma migrate deploy`, `npx prisma generate` and `npx prisma db seed`.
2. Add a staff row with the `SEED_ADMIN` email and connect the Administrator role to it. The seed can't do this on a fresh database, because its sample staff have no emails.

To add a migration:
1. Generate the SQL:
   `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script`
2. Put it in a new `prisma/migrations/<timestamp>_<name>/migration.sql`.
3. Run `npx prisma migrate deploy`, then `npx prisma generate`.

Rules for existing migrations:
- Never edit a committed migration.
- An uncommitted migration may be edited. When you do, apply the difference to dev yourself and update `_prisma_migrations.checksum` (the sha256 of the file with LF line endings).

## Before handing work over

- `npx tsc --noEmit -p .` and `npm run lint` must both be clean.
- Test server logic headlessly with `appRouter.createCaller`, on throwaway records that are cleaned up afterwards:
  `NODE_PATH="$PWD/node_modules" TS_NODE_BASEURL=. TS_NODE_COMPILER_OPTIONS='{"module":"commonjs","moduleResolution":"node","jsx":"react","esModuleInterop":true,"target":"es2020"}' node -r dotenv/config -r ts-node/register/transpile-only -r tsconfig-paths/register <script.ts>`
- Run `npx next build` for larger changes.
- Don't commit unless asked.
