import { Router } from "express";

import { authMiddleware } from "../../middleware/auth-middleware";
import { authorize } from "../../middleware/role.middleware";
import { optionalAuthMiddleware } from "../../middleware/optional-auth-middleware";
import { validate } from "../../middleware/validate.middleware";
import {
  createStoreSchema,
  updateStoreSchema,
  listStoresSchema,
  storeProductsSchema,
  storeReviewsSchema,
  storeSlugSchema,
  createShippingOptionSchema,
  setFlatDeliverySchema,
  bulkCreateShippingOptionsSchema,
  updateShippingOptionSchema,
  deleteShippingOptionSchema,
  adminVerifyStoreSchema,
  setupPayoutAccountSchema,
} from "./store.validation";
import {
  createStore,
  updateStore,
  getPublicStore,
  getSellerStore,
  listStores,
  getStoreProducts,
  getStoreReviews,
  followStore,
  unfollowStore,
  getStoreFollowStatus,
  createShippingOption,
  setFlatDelivery,
  bulkCreateShippingOptions,
  updateShippingOption,
  deleteShippingOption,
  setStoreVerified,
  setupPayoutAccount,
  getStoreTrust,
  resolveStoreLink,
} from "./store.controller";

const router = Router();

router.post(
  "/",
  authMiddleware,
  validate(createStoreSchema),
  createStore
);

router.get("/", validate(listStoresSchema), listStores);

router.get("/me", authMiddleware, getSellerStore);

router.patch(
  "/:id/verify",
  authMiddleware,
  authorize("ADMIN"),
  validate(adminVerifyStoreSchema),
  setStoreVerified
);

router.get(
  "/:slug/products",
  optionalAuthMiddleware,
  validate(storeProductsSchema),
  getStoreProducts
);

router.get(
  "/:slug/reviews",
  validate(storeReviewsSchema),
  getStoreReviews
);

router.post(
  "/:slug/follow",
  authMiddleware,
  validate(storeSlugSchema),
  followStore
);

router.delete(
  "/:slug/follow",
  authMiddleware,
  validate(storeSlugSchema),
  unfollowStore
);

router.get(
  "/:slug/follow/status",
  authMiddleware,
  validate(storeSlugSchema),
  getStoreFollowStatus
);

// One delivery price for every zone (null turns it off).
router.patch(
  "/:slug/flat-delivery",
  authMiddleware,
  validate(setFlatDeliverySchema),
  setFlatDelivery
);

router.post(
  "/:slug/shipping-options",
  authMiddleware,
  validate(createShippingOptionSchema),
  createShippingOption
);

// Several zones in one request, e.g. pricing a state's suggested zones.
router.post(
  "/:slug/shipping-options/bulk",
  authMiddleware,
  validate(bulkCreateShippingOptionsSchema),
  bulkCreateShippingOptions
);

router.patch(
  "/:slug/shipping-options/:optionId",
  authMiddleware,
  validate(updateShippingOptionSchema),
  updateShippingOption
);

router.delete(
  "/:slug/shipping-options/:optionId",
  authMiddleware,
  validate(deleteShippingOptionSchema),
  deleteShippingOption
);

router.post(
  "/:slug/payout-account",
  authMiddleware,
  validate(setupPayoutAccountSchema),
  setupPayoutAccount
);

// Short link (nestlyapp.site/{slug}): current slug + referral code.
router.get("/:slug/link", validate(storeSlugSchema), resolveStoreLink);

// Public trust record (store page, payment links, the /s/{slug} badge page).
router.get("/:slug/trust", validate(storeSlugSchema), getStoreTrust);

router.get(
  "/:slug",
  optionalAuthMiddleware,
  getPublicStore
);

router.patch(
  "/:id",
  authMiddleware,
  validate(updateStoreSchema),
  updateStore
);

export default router;
