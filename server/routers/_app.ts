import { router } from "../trpc";
import { staffRouter } from "./staff";
import { pvRouter } from "./pv";
import { pettyCashRouter } from "./pettycash";
import { exchangeRatesRouter } from "./exchangeRates";
import { roleRouter } from "./role";
import { approvalsRouter } from "./approvals";
import { templatesRouter } from "./templates";
import { assetRouter } from "./asset";
import { gsrRouter } from "./gsr";
import { pcReconRouter } from "./pcRecon";
import { glAccountsRouter } from "./glAccounts";
import { priceEvalRouter } from "./priceEval";
import { settingsRouter } from "./settings";
import { procurementRouter } from "./procurement";
import { assetCreationRouter } from "./assetCreation";
import { ceaRouter } from "./cea";
import { searchRouter } from "./search";
import { fiyesRouter } from "./fiyes";
import { stockRouter } from "./stock";
import { recurringPaymentRouter } from "./recurring-payment";
import { analyticsRouter } from "./analytics";
import { salaryRouter } from "./salary";
import { neelanRouter } from "./neelan";

export const appRouter = router({
  staff: staffRouter,
  pv: pvRouter,
  pettycash: pettyCashRouter,
  exchangeRates: exchangeRatesRouter,
  role: roleRouter,
  approvals: approvalsRouter,
  templates: templatesRouter,
  asset: assetRouter,
  gsr: gsrRouter,
  pcRecon: pcReconRouter,
  glAccounts: glAccountsRouter,
  priceEval: priceEvalRouter,
  settings: settingsRouter,
  procurement: procurementRouter,
  assetCreation: assetCreationRouter,
  cea: ceaRouter,
  search: searchRouter,
  fiyes: fiyesRouter,
  stock: stockRouter,
  recurringPayment: recurringPaymentRouter,
  analytics: analyticsRouter,
  salary: salaryRouter,
  neelan: neelanRouter,
});

// Export type router type signature,
// NOT the router itself.
export type AppRouter = typeof appRouter;
