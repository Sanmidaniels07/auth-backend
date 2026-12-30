import { Router } from "express";

import { authMiddleware } from "../../middleware/auth-middleware";
import { authorize } from "../../middleware/role.middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  updateUserRoleSchema,
  updateUserStatusSchema,
  listUsersAdminSchema,
  listSellersAdminSchema,
  updateSellerStatusSchema,
  setSellerVerifiedSchema,
  recheckSellerCacSchema,
  listProductsAdminSchema,
  productHistoryAdminSchema,
  setProductFeaturedSchema,
  adminOverviewSchema,
  adminFinanceOrdersSchema,
} from "./admin.validation";
import {
  updateUserRole,
  updateUserStatus,
  listUsersAdmin,
  listSellersAdmin,
  updateSellerStatus,
  setSellerVerified,
  recheckSellerCac,
  getSellerOpenOrders,
  listProductsAdmin,
  getProductHistoryAdmin,
  setProductFeatured,
  getAdminOverview,
  getAdminFinanceSummary,
  getAdminFinanceOrders,
} from "./admin.controller";

const router = Router();

router.use(authMiddleware, authorize("ADMIN"));

router.get(
  "/overview",
  validate(adminOverviewSchema),
  getAdminOverview
);

router.get(
  "/users",
  validate(listUsersAdminSchema),
  listUsersAdmin
);

router.patch(
  "/users/:id/role",
  validate(updateUserRoleSchema),
  updateUserRole
);

router.patch(
  "/users/:id/status",
  validate(updateUserStatusSchema),
  updateUserStatus
);

router.get(
  "/sellers",
  validate(listSellersAdminSchema),
  listSellersAdmin
);

router.patch(
  "/sellers/:id/status",
  validate(updateSellerStatusSchema),
  updateSellerStatus
);

router.patch(
  "/sellers/:id/verify",
  validate(setSellerVerifiedSchema),
  setSellerVerified
);

router.post(
  "/sellers/:id/cac-check",
  validate(recheckSellerCacSchema),
  recheckSellerCac
);

// Before rejecting: open orders, what fraud mode would refund, money held.
router.get(
  "/sellers/:id/open-orders",
  validate(recheckSellerCacSchema),
  getSellerOpenOrders
);

router.get(
  "/products",
  validate(listProductsAdminSchema),
  listProductsAdmin
);

router.get(
  "/products/:id/history",
  validate(productHistoryAdminSchema),
  getProductHistoryAdmin
);

router.patch(
  "/products/:id/featured",
  validate(setProductFeaturedSchema),
  setProductFeatured
);

// Money: what each order paid whom, and what Nestly's balance is made of.
router.get("/finance/summary", getAdminFinanceSummary);
router.get("/finance/orders", validate(adminFinanceOrdersSchema), getAdminFinanceOrders);

export default router;
