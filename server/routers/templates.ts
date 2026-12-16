import { router, permissionProcedure, protectedProcedure } from "../trpc";
import { TRPCError } from "@trpc/server";
import { hasAnyPermission } from "@/lib/permissions";
import {
  createTemplateSchema,
  updateTemplateSchema,
  getTemplateSchema,
  deleteTemplateSchema,
  templateValuesSchema,
  type TemplateValues,
} from "../schemas/template.schema";

const templateInclude = {
  createdBy: { select: { id: true, name: true } },
} as const;

// Stored values as the schema reads them, so fields a template no longer
// keeps (dates, invoice numbers, saved before they were left out) never
// reach a form.
function withStoredValues<T extends { id: string; values: unknown }>(tpl: T): Omit<T, "values"> & { values: TemplateValues } {
  const parsed = templateValuesSchema.safeParse(tpl.values);
  if (!parsed.success) console.error(`[templates] stored values of ${tpl.id} don't parse`);
  return { ...tpl, values: parsed.success ? parsed.data : {} };
}

export const templatesRouter = router({
  // GET /templates — list all templates. Shared across everyone with
  // pv:create (decision: one library for the team).
  list: permissionProcedure("pv:create").query(async ({ ctx }) => {
    const templates = await ctx.prisma.pvTemplate.findMany({
      orderBy: { updatedAt: "desc" },
      include: templateInclude,
    });
    return templates.map(withStoredValues);
  }),

  // Names only, for the recurring payment form's PV template picker: open to
  // whoever may create PVs or create / edit recurring payments.
  options: protectedProcedure.query(async ({ ctx }) => {
    if (!hasAnyPermission(ctx.session, ["pv:create", "recurringpayment:create", "recurringpayment:update"])) {
      throw new TRPCError({ code: "FORBIDDEN", message: "You can't list PV templates." });
    }
    return ctx.prisma.pvTemplate.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
  }),

  // GET /templates/{id} — used by the apply flow on the create form.
  getById: permissionProcedure("pv:create")
    .input(getTemplateSchema)
    .query(async ({ ctx, input }) => {
      const tpl = await ctx.prisma.pvTemplate.findUnique({
        where: { id: input.id },
        include: templateInclude,
      });
      if (!tpl) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Template ${input.id} not found`,
        });
      }
      return withStoredValues(tpl);
    }),

  // POST /templates — save the current form state as a template.
  create: permissionProcedure("pv:create")
    .input(createTemplateSchema)
    .mutation(async ({ ctx, input }) => {
      const clash = await ctx.prisma.pvTemplate.findUnique({
        where: { name: input.name },
      });
      if (clash) {
        throw new TRPCError({
          code: "CONFLICT",
          message: `A template named "${input.name}" already exists.`,
        });
      }
      return ctx.prisma.pvTemplate.create({
        data: {
          name: input.name,
          description: input.description ?? null,
          values: input.values,
          createdById: ctx.session.user.id,
        },
        include: templateInclude,
      });
    }),

  // PATCH /templates/{id} — rename / re-describe / replace values.
  update: permissionProcedure("pv:create")
    .input(updateTemplateSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.pvTemplate.findUnique({
        where: { id: input.id },
      });
      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Template ${input.id} not found`,
        });
      }
      // Conflict only fires on a *different* row with the same name —
      // re-saving with the same name is fine.
      if (input.name !== existing.name) {
        const clash = await ctx.prisma.pvTemplate.findUnique({
          where: { name: input.name },
        });
        if (clash) {
          throw new TRPCError({
            code: "CONFLICT",
            message: `A template named "${input.name}" already exists.`,
          });
        }
      }
      return ctx.prisma.pvTemplate.update({
        where: { id: input.id },
        data: {
          name: input.name,
          description: input.description ?? null,
          // Omit `values` from the patch if the caller didn't include
          // it — the Settings page rename flow doesn't ship values.
          ...(input.values !== undefined ? { values: input.values } : {}),
        },
        include: templateInclude,
      });
    }),

  // DELETE /templates/{id}
  delete: permissionProcedure("pv:create")
    .input(deleteTemplateSchema)
    .mutation(async ({ ctx, input }) => {
      const existing = await ctx.prisma.pvTemplate.findUnique({
        where: { id: input.id },
      });
      if (!existing) {
        throw new TRPCError({
          code: "NOT_FOUND",
          message: `Template ${input.id} not found`,
        });
      }
      await ctx.prisma.pvTemplate.delete({ where: { id: input.id } });
      return { success: true };
    }),
});
