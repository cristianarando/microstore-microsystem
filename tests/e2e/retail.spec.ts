import { registerMultiBranch } from "./multi-branch";
import { registerReleaseChecks } from "./release-checks";
import { registerLastUnit } from "./last-unit";
import { registerCheckoutDisconnect } from "./checkout-disconnect";
import { registerBagInteractions } from "./bag-interactions";
import { registerMobileShift } from "./mobile-shift";
import { registerMobileOrderLifecycle } from "./mobile-order-lifecycle";
import { registerBranchContact } from "./branch-contact";
import { registerConfigurableProducts } from "./configurable-products";
import { test } from "@playwright/test";
import { journey, errors } from "./fixtures";
import { registerMerchantJourney } from "./merchant-journey";
import { registerOrdersAndOperations } from "./orders-and-operations";
import { registerAccountsAndCatalog } from "./accounts-and-catalog";
import { registerResilience } from "./resilience";
import { registerMobileAndRegressions } from "./mobile-and-regressions";
import { registerStorefrontLayout } from "./storefront-layout";

test.describe.configure({ mode: "serial" });
test.beforeEach(async ({ context, page }) => {
  if (journey.ownerCookies.length) await context.addCookies(journey.ownerCookies);
  page.on("pageerror", (error) => errors.push(error.message));
});

registerMerchantJourney();
registerOrdersAndOperations();
registerAccountsAndCatalog();
registerResilience();
registerMobileAndRegressions();
registerStorefrontLayout();

registerReleaseChecks();
registerBagInteractions();
registerConfigurableProducts();
registerMobileShift();
registerMobileOrderLifecycle();
registerBranchContact();
registerLastUnit();
registerCheckoutDisconnect();

registerMultiBranch();
